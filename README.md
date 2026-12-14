# PH TALK AI STUDIO

面向菲律宾语（Tagalog / Taglish / Philippine English）与真人口播创作者的本地优先 AI 智能剪辑桌面工作站。

## 自动打包 Windows & macOS 桌面版（GitHub Actions）

已内置 `.github/workflows/build-desktop.yml`。将代码推送到 GitHub 的 `main` / `master` 分支（或在仓库 **Actions** 页面点击 **Run workflow**）后，GitHub Actions 会自动并行打包并生成以下产物（内置 FFmpeg / FFprobe，用户电脑无需额外安装）：

- **Windows 64 位**
  - **安装版**：`PH-Talk-AI-Studio-Windows-Setup-<version>.exe`（NSIS 安装向导，可自定义安装路径）
  - **免安装版**：`PH-Talk-AI-Studio-Windows-Portable-<version>.exe`（单文件绿色版，双击直接运行，数据自动保存在同级 `PH-Talk-Data` 目录）
- **macOS（支持 Apple Silicon M 芯片 `arm64` 与 Intel `x64`）**
  - **安装版**：`PH-Talk-AI-Studio-macOS-Installer-<version>-<arch>.dmg`（打开拖入 Applications 即可）
  - **免安装版**：`PH-Talk-AI-Studio-macOS-Portable-<version>-<arch>.zip`（解压后直接双击 `.app` 运行）

> 下载位置：GitHub 仓库 **Actions** -> 最新一次 **Build Desktop Installers** 运行记录 -> 底部 **Artifacts**。  
> 如推送版本标签（例如 `git tag v1.0.0 && git push origin v1.0.0`），还会自动发布到仓库 **Releases** 页面。  
> 说明：macOS 未购买 Apple 开发者签名时，首次双击 `.app` 若提示无法验证开发者，可在系统 **隐私与安全性** 中点击“仍要打开”（或终端执行 `xattr -cr "/Applications/PH Talk AI Studio.app"`）。

## 本地网页版运行（不上传视频到云端）

### 环境要求
- Node.js 20+
- FFmpeg & FFprobe（需加入系统 PATH）
- 可选：`GEMINI_API_KEY`（用于语音识别、AI 素材打标与爆款文案生成；桌面版可将含 `GEMINI_API_KEY=...` 的 `.env` 文件放在数据目录或绿色版 `.exe` 同级目录）

### 启动步骤
```bash
npm install
cp .env.example .env
npm run build
npm start
```
启动后在浏览器访问 `http://localhost:3000` 即可，所有视频、音效、工程文件与导出 MP4 均保存在本机数据目录。

## 推送到 GitHub
```bash
git init
git branch -M main
git add .
git commit -m "feat: PH TALK AI STUDIO with desktop packaging CI"
git remote add origin https://github.com/<你的用户名>/<你的仓库名>.git
git push -u origin main
```
