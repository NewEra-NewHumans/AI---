import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  ProjectData,
  SoundLibraryAsset,
  TransitionLibraryAsset,
} from '../src/types/editor.ts';

const ROOT_DATA_DIR = process.env.PHTALK_DATA_DIR
  ? path.resolve(process.env.PHTALK_DATA_DIR)
  : path.resolve(process.cwd(), '.data');
export const UPLOADS_DIR = path.join(ROOT_DATA_DIR, 'uploads');
export const SOUNDS_DIR = path.join(ROOT_DATA_DIR, 'sounds');
export const TRANSITIONS_DIR = path.join(ROOT_DATA_DIR, 'transitions');
export const EXPORTS_DIR = path.join(ROOT_DATA_DIR, 'exports');
export const TEMP_DIR = path.join(ROOT_DATA_DIR, 'temp');

const PROJECTS_FILE = path.join(ROOT_DATA_DIR, 'projects.json');
const SOUNDS_FILE = path.join(ROOT_DATA_DIR, 'sounds.json');
const TRANSITIONS_FILE = path.join(ROOT_DATA_DIR, 'transitions.json');

const NATIVE_TRANSITIONS: TransitionLibraryAsset[] = [
  {
    id: 'native-fade',
    name: 'Smooth Cross Dissolve',
    kind: 'native',
    xfadeName: 'fade',
    duration: 0.4,
    transitionType: 'Fade',
    motionDirection: 'In-Place',
    visualStyle: 'Clean soft dissolve between talking segments',
    bestUsage: 'Natural topic shifts and calm Tagalog storytelling',
    tags: ['Fade', 'Clean', 'Smooth', 'Natural'],
    favorite: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-flash',
    name: 'White Flash Cut',
    kind: 'native',
    xfadeName: 'fadewhite',
    duration: 0.25,
    transitionType: 'Flash',
    motionDirection: 'Pulse',
    visualStyle: 'Crisp high-energy white flash transition',
    bestUsage: 'Punchlines, surprise reveals, and fast Taglish hooks',
    tags: ['Flash', 'Surprise', 'TikTok', 'Fast'],
    favorite: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-zoom',
    name: 'Dynamic Iris Zoom',
    kind: 'native',
    xfadeName: 'circleopen',
    duration: 0.35,
    transitionType: 'Zoom',
    motionDirection: 'Zoom In',
    visualStyle: 'Forward circular iris zoom reveal between clips',
    bestUsage: 'Emphasis points, product close-ups, and key takeaways',
    tags: ['Zoom', 'Dynamic', 'Emphasis', 'Reels'],
    favorite: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-push-left',
    name: 'Push Left Slide',
    kind: 'native',
    xfadeName: 'slideleft',
    duration: 0.35,
    transitionType: 'Push',
    motionDirection: 'Left',
    visualStyle: 'Clean lateral frame push across screen',
    bestUsage: 'Step-by-step tutorials and listicle points (#1, #2, #3)',
    tags: ['Push', 'Slide', 'Tutorial', 'Educational'],
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-wipe-right',
    name: 'Directional Wipe Right',
    kind: 'native',
    xfadeName: 'wiperight',
    duration: 0.35,
    transitionType: 'Wipe',
    motionDirection: 'Right',
    visualStyle: 'Sharp horizontal wipe reveal',
    bestUsage: 'Before/after product reviews and scene resets',
    tags: ['Wipe', 'Review', 'Clean', 'Reveal'],
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-radial-blur',
    name: 'Radial Cinema Sweep',
    kind: 'native',
    xfadeName: 'radial',
    duration: 0.45,
    transitionType: 'Spin',
    motionDirection: 'Radial',
    visualStyle: 'Circular clock-style transition sweep',
    bestUsage: 'Time jumps and energetic vlog segment transitions',
    tags: ['Spin', 'Cinematic', 'Vlog', 'Energetic'],
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-pixelize',
    name: 'Digital Glitch Block',
    kind: 'native',
    xfadeName: 'pixelize',
    duration: 0.3,
    transitionType: 'Glitch',
    motionDirection: 'In-Place',
    visualStyle: 'Brief digital pixel glitch transition',
    bestUsage: 'Comedy bloopers, tech reviews, and plot twists',
    tags: ['Glitch', 'Comedy', 'Tech', 'Fast'],
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'native-fadeblack',
    name: 'Cinematic Dip to Black',
    kind: 'native',
    xfadeName: 'fadeblack',
    duration: 0.55,
    transitionType: 'Cinematic',
    motionDirection: 'In-Place',
    visualStyle: 'Dramatic dip to black between chapters',
    bestUsage: 'Emotional moments, dramatic pauses, and video endings',
    tags: ['Cinematic', 'Dramatic', 'Emotional', 'Fade'],
    favorite: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

export function ensureStorageDirs(): void {
  for (const dir of [
    ROOT_DATA_DIR,
    UPLOADS_DIR,
    SOUNDS_DIR,
    TRANSITIONS_DIR,
    EXPORTS_DIR,
    TEMP_DIR,
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  if (!fs.existsSync(PROJECTS_FILE)) {
    atomicWriteJson(PROJECTS_FILE, []);
  }
  if (!fs.existsSync(SOUNDS_FILE)) {
    atomicWriteJson(SOUNDS_FILE, []);
  }
  if (!fs.existsSync(TRANSITIONS_FILE)) {
    atomicWriteJson(TRANSITIONS_FILE, NATIVE_TRANSITIONS);
  }
}

export function resolveSafeFile(baseDir: string, filename: string): string | null {
  const sanitized = path.basename(filename);
  const resolved = path.resolve(baseDir, sanitized);
  if (!resolved.startsWith(path.resolve(baseDir) + path.sep)) {
    return null;
  }
  return resolved;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function computeFileHash(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

export function listProjects(): ProjectData[] {
  ensureStorageDirs();
  const projects = readJsonFile<ProjectData[]>(PROJECTS_FILE, []);
  return projects.sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export function getProject(id: string): ProjectData | null {
  const projects = listProjects();
  return projects.find((p) => p.id === id) ?? null;
}

export function saveProject(project: ProjectData): ProjectData {
  ensureStorageDirs();
  const projects = readJsonFile<ProjectData[]>(PROJECTS_FILE, []);
  const updated: ProjectData = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  const idx = projects.findIndex((p) => p.id === project.id);
  if (idx >= 0) {
    projects[idx] = updated;
  } else {
    projects.unshift(updated);
  }
  atomicWriteJson(PROJECTS_FILE, projects);
  return updated;
}

export function deleteProject(id: string): boolean {
  ensureStorageDirs();
  const projects = readJsonFile<ProjectData[]>(PROJECTS_FILE, []);
  const filtered = projects.filter((p) => p.id !== id);
  if (filtered.length === projects.length) return false;
  atomicWriteJson(PROJECTS_FILE, filtered);
  return true;
}

export function listSounds(): SoundLibraryAsset[] {
  ensureStorageDirs();
  return readJsonFile<SoundLibraryAsset[]>(SOUNDS_FILE, []);
}

export function saveSounds(sounds: SoundLibraryAsset[]): void {
  ensureStorageDirs();
  atomicWriteJson(SOUNDS_FILE, sounds);
}

export function listTransitions(): TransitionLibraryAsset[] {
  ensureStorageDirs();
  const stored = readJsonFile<TransitionLibraryAsset[]>(TRANSITIONS_FILE, []);
  // Ensure all native presets remain available
  const existingIds = new Set(stored.map((t) => t.id));
  const merged = [...stored];
  for (const nt of NATIVE_TRANSITIONS) {
    if (!existingIds.has(nt.id)) {
      merged.push(nt);
    }
  }
  if (merged.length !== stored.length) {
    atomicWriteJson(TRANSITIONS_FILE, merged);
  }
  return merged;
}

export function saveTransitions(transitions: TransitionLibraryAsset[]): void {
  ensureStorageDirs();
  atomicWriteJson(TRANSITIONS_FILE, transitions);
}
