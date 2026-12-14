'use strict';

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');
const path = require('path');

let mainWindow = null;
let serverProc = null;
let isQuitting = false;

const singleLock = app.requestSingleInstanceLock();
if (!singleLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function isDirWritable(dirPath) {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probe = path.join(dirPath, `.write_test_${process.pid}`);
    fs.writeFileSync(probe, 'ok', 'utf8');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

function resolveDataDir() {
  const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
  if (portableDir) {
    const candidate = path.join(portableDir, 'PH-Talk-Data');
    if (isDirWritable(candidate)) {
      return candidate;
    }
  }
  const userDataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(userDataDir, { recursive: true });
  return userDataDir;
}

function loadOptionalEnvFile(filePath, targetEnv) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const rawLine of raw.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let val = line.slice(eqIdx + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && !targetEnv[key]) {
        targetEnv[key] = val;
      }
    }
  } catch {
    // ignore invalid optional .env
  }
}

function resolveBundledBinary(kind) {
  try {
    let resolved = '';
    if (kind === 'ffmpeg') {
      const staticPath = require('ffmpeg-static');
      if (typeof staticPath === 'string') resolved = staticPath;
    } else {
      const mod = require('ffprobe-static');
      if (mod && typeof mod.path === 'string') resolved = mod.path;
    }
    if (!resolved) return '';
    const unpacked = resolved.replace(/app\.asar([\\/])/g, 'app.asar.unpacked$1');
    if (fs.existsSync(unpacked)) {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(unpacked, 0o755);
        } catch {
          // ignore chmod failures on read-only mounts
        }
      }
      return unpacked;
    }
  } catch {
    // fallback to system PATH
  }
  return '';
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3000;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function waitForServer(port, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (serverProc && serverProc.exitCode !== null) {
        reject(new Error(`Local server exited early with code ${serverProc.exitCode}`));
        return;
      }
      const req = http.get(
        { host: '127.0.0.1', port, path: '/api/health', timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve();
          } else if (Date.now() - start >= timeoutMs) {
            reject(new Error(`Server health check returned HTTP ${res.statusCode}`));
          } else {
            setTimeout(check, 150);
          }
        }
      );
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) {
          reject(new Error('Timed out waiting for local editing engine to start.'));
        } else {
          setTimeout(check, 150);
        }
      });
      req.on('timeout', () => {
        req.destroy();
      });
    };
    check();
  });
}

function setupAppMenu() {
  if (process.platform === 'darwin') {
    const template = [
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' },
        ],
      },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { type: 'separator' },
          { role: 'togglefullscreen' },
        ],
      },
      {
        label: 'Window',
        submenu: [{ role: 'minimize' }, { role: 'close' }],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  } else {
    Menu.setApplicationMenu(null);
  }
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    backgroundColor: '#0B0D12',
    title: 'PH Talk AI Studio',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${port}`)) {
      return { action: 'allow' };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function stopBackend() {
  if (!serverProc || serverProc.killed) return;
  try {
    serverProc.kill('SIGTERM');
  } catch {
    // ignore
  }
}

async function boot() {
  setupAppMenu();

  const dataDir = resolveDataDir();
  const appPath = app.getAppPath();
  const unpackedBase = appPath.includes('app.asar')
    ? appPath.replace(/app\.asar$/, 'app.asar.unpacked')
    : appPath;

  const serverScript = path.join(unpackedBase, 'dist-server', 'server.cjs');
  const distDir = path.join(unpackedBase, 'dist');

  if (!fs.existsSync(serverScript)) {
    throw new Error(`Bundled server not found at ${serverScript}`);
  }

  const port = await findFreePort();
  const childEnv = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    PORT: String(port),
    HOST: '127.0.0.1',
    PHTALK_DATA_DIR: dataDir,
    PHTALK_DIST_DIR: distDir,
  };

  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    loadOptionalEnvFile(path.join(process.env.PORTABLE_EXECUTABLE_DIR, '.env'), childEnv);
  }
  loadOptionalEnvFile(path.join(dataDir, '.env'), childEnv);

  const ffmpegBin = resolveBundledBinary('ffmpeg');
  const ffprobeBin = resolveBundledBinary('ffprobe');
  if (ffmpegBin) childEnv.FFMPEG_PATH = ffmpegBin;
  if (ffprobeBin) childEnv.FFPROBE_PATH = ffprobeBin;

  const logFile = path.join(dataDir, 'desktop-server.log');
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });
  logStream.write(`\n[${new Date().toISOString()}] Starting backend on 127.0.0.1:${port}\n`);

  serverProc = spawn(process.execPath, [serverScript], {
    cwd: dataDir,
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProc.stdout.on('data', (chunk) => logStream.write(chunk));
  serverProc.stderr.on('data', (chunk) => logStream.write(chunk));
  serverProc.on('exit', () => logStream.end());

  await waitForServer(port);
  createWindow(port);
}

app.whenReady().then(() => {
  boot().catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('PH Talk AI Studio 启动失败', message);
    stopBackend();
    app.quit();
  });
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && !isQuitting) {
    // Re-open if backend is still running
    app.quit();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  stopBackend();
});

app.on('window-all-closed', () => {
  stopBackend();
  app.quit();
});
