# PH TALK AI STUDIO

面向菲律宾语（Tagalog / Taglish / Philippine English）口播短视频创作者的 AI 智能剪辑工作室。

## 本地运行（不上传视频到云端）

### 环境要求
- Node.js 20+
- FFmpeg & FFprobe（需加入系统 PATH）
- 可选：`GEMINI_API_KEY`（用于语音识别、AI 素材打标与文案生成）

### 启动步骤
```bash
npm install
cp .env.example .env
npm run build
npm start
```
启动后在浏览器访问 `http://localhost:3000` 即可，所有视频、音效、工程文件与导出 MP4 均保存在本机 `.data/` 目录。

## 推送到 GitHub
```bash
git init
git branch -M main
git add .
git commit -m "Initial commit: PH TALK AI STUDIO"
git remote add origin https://github.com/<你的用户名>/<你的仓库名>.git
git push -u origin main
```
