import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import type {
  ExportJobStatus,
  ExportSettings,
  MediaAsset,
  MediaKind,
  ProjectData,
  SmartSilenceSettings,
  SoundLibraryAsset,
  TimelineClip,
  TransitionLibraryAsset,
} from './src/types/editor.ts';
import {
  classifySoundAssetWithGemini,
  classifyTransitionAssetWithGemini,
  generateAIRecommendations,
  generateSocialCopyWithGemini,
  naturalLanguageAssetSearch,
  transcribeAndAnalyzeFilipinoSpeech,
} from './server/geminiService.ts';
import {
  analyzeSmartSilenceAndBreaths,
  cancelExportJob,
  extractAudioEnvelope,
  extractAudioForGemini,
  extractThumbnail,
  probeMedia,
  renderProjectToMp4,
  synthesizeStarterSounds,
} from './server/mediaProcessor.ts';
import {
  EXPORTS_DIR,
  SOUNDS_DIR,
  TEMP_DIR,
  TRANSITIONS_DIR,
  UPLOADS_DIR,
  computeFileHash,
  deleteProject,
  ensureStorageDirs,
  getProject,
  listProjects,
  listSounds,
  listTransitions,
  resolveSafeFile,
  saveProject,
  saveSounds,
  saveTransitions,
} from './server/storage.ts';

ensureStorageDirs();

const app = express();
app.use(express.json({ limit: '25mb' }));

const exportJobs = new Map<string, ExportJobStatus>();

function makeDefaultSilenceSettings(): SmartSilenceSettings {
  return {
    mode: 'standard',
    minSilenceMs: 380,
    preRollMs: 90,
    postRollMs: 90,
    noiseThresholdDb: -38,
    noiseSensitivity: 65,
    syncSubtitleGaps: true,
    breathPreservation: true,
    sentenceEndProtection: true,
    fillerWordDetection: true,
    repeatedSpeechDetection: true,
  };
}

function makeStorageMulter(destDir: string, maxMb = 500) {
  return multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => cb(null, destDir),
      filename: (_req, file, cb) => {
        const ext = path.extname(file.originalname).replace(/[^a-zA-Z0-9.]/g, '') || '.bin';
        const safeStem = path
          .basename(file.originalname, path.extname(file.originalname))
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 40);
        cb(null, `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${safeStem}${ext}`);
      },
    }),
    limits: { fileSize: maxMb * 1024 * 1024 },
  });
}

const uploadMedia = makeStorageMulter(UPLOADS_DIR, 600);
const uploadSound = makeStorageMulter(SOUNDS_DIR, 100);
const uploadTransition = makeStorageMulter(TRANSITIONS_DIR, 200);

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    ),
  });
});

// ========================
// PROJECTS CRUD
// ========================
app.get('/api/projects', (_req: Request, res: Response) => {
  res.json({ projects: listProjects() });
});

app.post('/api/projects', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { name?: string; aspectRatio?: ProjectData['aspectRatio'] };
  const now = new Date().toISOString();
  const project: ProjectData = {
    id: `proj_${crypto.randomBytes(5).toString('hex')}`,
    name: (body.name ?? 'Untitled Taglish Video').trim() || 'Untitled Taglish Video',
    createdAt: now,
    updatedAt: now,
    aspectRatio: body.aspectRatio ?? '9:16',
    assets: [],
    clips: [],
    originalClipsBackup: [],
    overlayItems: [],
    textOverlays: [],
    soundItems: [],
    transitionItems: [],
    bgmTrack: null,
    subtitles: [],
    subtitleStyle: {
      position: 'bottom',
      fontSize: 28,
      color: '#FFFFFF',
      highlightColor: '#FACC15',
      bgOpacity: 0.72,
      enabled: true,
      preset: 'karaoke',
      outlineWidth: 2.5,
      shadow: 1,
      wordHighlight: true,
    },
    colorGrade: {
      preset: 'none',
      brightness: 0,
      contrast: 1,
      saturation: 1,
      warmth: 0,
      skinSmooth: 0,
      sharpen: 0,
      reframeX: 0,
    },
    audioEnhance: {
      denoiseEnabled: false,
      denoiseStrength: 0.55,
      voiceClarity: false,
    },
    socialCopy: null,
    silenceSettings: makeDefaultSilenceSettings(),
    detectedCuts: [],
    speechAnalysis: null,
    soundRecommendations: [],
    transitionRecommendations: [],
    recommendMode: 'suggest_only',
    exports: [],
  };
  saveProject(project);
  res.status(201).json({ project });
});

app.get('/api/projects/:id', (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });
  res.json({ project });
});

app.put('/api/projects/:id', (req: Request, res: Response) => {
  const existing = getProject(String(req.params.id));
  if (!existing) return res.status(404).json({ error: 'Project not found' });
  const incoming = req.body as Partial<ProjectData>;
  const updated: ProjectData = {
    ...existing,
    ...incoming,
    id: existing.id,
    createdAt: existing.createdAt,
  };
  const saved = saveProject(updated);
  res.json({ project: saved });
});

app.post('/api/projects/:id/duplicate', (req: Request, res: Response) => {
  const existing = getProject(String(req.params.id));
  if (!existing) return res.status(404).json({ error: 'Project not found' });
  const now = new Date().toISOString();
  const copy: ProjectData = {
    ...JSON.parse(JSON.stringify(existing)),
    id: `proj_${crypto.randomBytes(5).toString('hex')}`,
    name: `${existing.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
  saveProject(copy);
  res.status(201).json({ project: copy });
});

app.delete('/api/projects/:id', (req: Request, res: Response) => {
  const deleted = deleteProject(String(req.params.id));
  if (!deleted) return res.status(404).json({ error: 'Project not found' });
  res.json({ ok: true });
});

// ========================
// MEDIA UPLOAD & STREAMING
// ========================
app.post(
  '/api/projects/:id/media',
  uploadMedia.single('file'),
  async (req: Request, res: Response) => {
    const project = getProject(String(req.params.id));
    if (!project) {
      if (req.file && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
      return res.status(404).json({ error: 'Project not found' });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'No media file provided.' });
    }

    const filePath = req.file.path;
    const mime = req.file.mimetype || 'application/octet-stream';
    const role = (req.body?.role as string) || 'auto'; // 'main' | 'overlay' | 'auto'

    try {
      const mediaType: MediaKind = mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('audio/')
          ? 'audio'
          : 'video';

      const probe = await probeMedia(filePath);
      const hash = computeFileHash(filePath);

      let waveformPeaks: number[] = [];
      if (probe.hasAudio && probe.duration > 0) {
        try {
          const env = await extractAudioEnvelope(filePath, probe.duration);
          waveformPeaks = env.waveformPeaks;
        } catch {
          waveformPeaks = [];
        }
      }

      let thumbnailUrl: string | undefined;
      if (mediaType === 'video' && probe.duration > 0) {
        const thumbName = `thumb_${path.basename(req.file.filename, path.extname(req.file.filename))}.jpg`;
        const thumbPath = path.join(UPLOADS_DIR, thumbName);
        try {
          await extractThumbnail(filePath, thumbPath, Math.min(1, probe.duration * 0.2));
          thumbnailUrl = `/api/media/stream/${thumbName}`;
        } catch {
          thumbnailUrl = undefined;
        }
      } else if (mediaType === 'image') {
        thumbnailUrl = `/api/media/stream/${req.file.filename}`;
      }

      const asset: MediaAsset = {
        id: `asset_${crypto.randomBytes(5).toString('hex')}`,
        mediaType,
        originalName: req.file.originalname,
        storedFilename: req.file.filename,
        mimeType: mime,
        sizeBytes: req.file.size,
        duration: mediaType === 'image' ? 4 : Math.max(0.1, probe.duration),
        width: probe.width,
        height: probe.height,
        fps: probe.fps,
        hasAudio: probe.hasAudio,
        audioSampleRate: probe.audioSampleRate,
        url: `/api/media/stream/${req.file.filename}`,
        thumbnailUrl,
        waveformPeaks,
        contentHash: hash,
        createdAt: new Date().toISOString(),
      };

      const nextAssets = [...project.assets, asset];
      let nextClips = [...project.clips];
      let nextBackup = [...project.originalClipsBackup];

      // Auto-add to main timeline if video & requested as main (or first video in project)
      if (mediaType === 'video' && (role === 'main' || (role === 'auto' && project.clips.length === 0))) {
        const endCursor = nextClips.reduce(
          (max, c) => Math.max(max, c.timelineStart + (c.sourceEnd - c.sourceStart)),
          0
        );
        const clip: TimelineClip = {
          id: `clip_${crypto.randomBytes(4).toString('hex')}`,
          assetId: asset.id,
          trackId: 'video-main',
          label: asset.originalName,
          sourceStart: 0,
          sourceEnd: asset.duration,
          timelineStart: endCursor,
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          muted: false,
          zoomKeyframes: [],
        };
        nextClips = [...nextClips, clip];
        if (nextBackup.length === 0) {
          nextBackup = [JSON.parse(JSON.stringify(clip))];
        }
      }

      const updated = saveProject({
        ...project,
        assets: nextAssets,
        clips: nextClips,
        originalClipsBackup: nextBackup,
      });

      res.status(201).json({ asset, project: updated });
    } catch (err) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      const msg = err instanceof Error ? err.message : 'Failed to inspect uploaded media file.';
      res.status(400).json({ error: msg });
    }
  }
);

app.get('/api/media/stream/:filename', (req: Request, res: Response) => {
  const safePath = resolveSafeFile(UPLOADS_DIR, String(req.params.filename));
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Media file not found' });
  }
  res.sendFile(safePath);
});

// ========================
// FILIPINO SPEECH & SMART SILENCE
// ========================
app.post('/api/projects/:id/analyze-speech', async (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const body = (req.body ?? {}) as { assetId?: string };
  const targetAsset =
    project.assets.find((a) => a.id === body.assetId) ??
    project.assets.find((a) => a.mediaType === 'video' && a.hasAudio) ??
    project.assets.find((a) => a.hasAudio);

  if (!targetAsset) {
    return res.status(400).json({ error: 'No video/audio track with audio found in this project.' });
  }

  const safePath = resolveSafeFile(UPLOADS_DIR, targetAsset.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Source media file missing on server.' });
  }

  const tempMp3 = path.join(TEMP_DIR, `asr_${crypto.randomBytes(5).toString('hex')}.mp3`);
  try {
    await extractAudioForGemini(safePath, tempMp3);
    const speechAnalysis = await transcribeAndAnalyzeFilipinoSpeech(tempMp3, targetAsset.duration);

    // Map subtitle segments onto current timeline clips if clips exist
    const mappedSubtitles = speechAnalysis.segments.map((seg) => ({
      ...seg,
      start: seg.sourceStart,
      end: seg.sourceEnd,
    }));

    const updated = saveProject({
      ...project,
      speechAnalysis,
      subtitles: mappedSubtitles,
    });

    res.json({ speechAnalysis, subtitles: mappedSubtitles, project: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Speech recognition failed.';
    res.status(500).json({ error: msg });
  } finally {
    if (fs.existsSync(tempMp3)) fs.unlinkSync(tempMp3);
  }
});

app.post('/api/projects/:id/detect-silence', async (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const body = (req.body ?? {}) as {
    assetId?: string;
    settings?: SmartSilenceSettings;
  };
  const settings = body.settings ?? project.silenceSettings;

  const targetAsset =
    project.assets.find((a) => a.id === body.assetId) ??
    project.assets.find((a) => a.mediaType === 'video' && a.hasAudio);

  if (!targetAsset) {
    return res.status(400).json({ error: 'No video with audio found for silence detection.' });
  }

  const safePath = resolveSafeFile(UPLOADS_DIR, targetAsset.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Source media file missing on server.' });
  }

  try {
    const envelope = await extractAudioEnvelope(safePath, targetAsset.duration);
    const detectedCuts = analyzeSmartSilenceAndBreaths(
      envelope.energyFrames,
      targetAsset.duration,
      settings,
      project.speechAnalysis
    );

    const updated = saveProject({
      ...project,
      silenceSettings: settings,
      detectedCuts,
    });

    res.json({
      detectedCuts,
      loudnessDb: envelope.loudnessDb,
      peakDb: envelope.peakDb,
      project: updated,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Silence analysis failed.';
    res.status(500).json({ error: msg });
  }
});

// ========================
// MY SOUND LIBRARY
// ========================
app.get('/api/sounds', (_req: Request, res: Response) => {
  res.json({ sounds: listSounds() });
});

app.post(
  '/api/sounds',
  uploadSound.array('files', 20),
  async (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Please select at least one audio file.' });
    }

    const existing = listSounds();
    const added: SoundLibraryAsset[] = [];
    const duplicates: string[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const hash = computeFileHash(file.path);
        const dup = existing.find((s) => s.contentHash === hash) || added.find((s) => s.contentHash === hash);
        if (dup) {
          duplicates.push(`${file.originalname} (matches "${dup.name}")`);
          if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
          continue;
        }

        const probe = await probeMedia(file.path);
        const env = await extractAudioEnvelope(file.path, Math.max(0.2, probe.duration));

        let aiMeta = {
          category: 'Transition Sound',
          mood: 'Energetic',
          energy: 'medium' as 'low' | 'medium' | 'high',
          tempo: probe.duration < 1.5 ? 'One-shot' : 'Steady',
          useCase: 'Talking-head highlight or cut accent',
          characteristics: `Uploaded audio (${probe.duration.toFixed(1)}s, ${env.loudnessDb} dB)`,
          tags: ['Audio', 'Custom'],
        };

        try {
          aiMeta = await classifySoundAssetWithGemini(
            file.path,
            file.mimetype,
            file.originalname,
            probe.duration,
            env.loudnessDb
          );
        } catch (aiErr) {
          const msg = aiErr instanceof Error ? aiErr.message : 'AI classification unavailable';
          errors.push(`${file.originalname}: ${msg}`);
        }

        const item: SoundLibraryAsset = {
          id: `snd_${crypto.randomBytes(5).toString('hex')}`,
          name: path.basename(file.originalname, path.extname(file.originalname)),
          originalName: file.originalname,
          storedFilename: file.filename,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          duration: Math.max(0.1, probe.duration),
          loudnessDb: env.loudnessDb,
          peakDb: env.peakDb,
          category: aiMeta.category,
          mood: aiMeta.mood,
          energy: aiMeta.energy,
          tempo: aiMeta.tempo,
          useCase: aiMeta.useCase,
          characteristics: aiMeta.characteristics,
          tags: aiMeta.tags,
          favorite: false,
          contentHash: hash,
          url: `/api/sounds/file/${file.filename}`,
          waveformPeaks: env.waveformPeaks,
          createdAt: new Date().toISOString(),
        };
        added.push(item);
      } catch (err) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        errors.push(`${file.originalname}: ${err instanceof Error ? err.message : 'Upload failed'}`);
      }
    }

    const updated = [...added, ...existing];
    saveSounds(updated);
    res.status(201).json({ added, duplicates, warnings: errors, sounds: updated });
  }
);

app.patch('/api/sounds/:id', (req: Request, res: Response) => {
  const sounds = listSounds();
  const idx = sounds.findIndex((s) => s.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Sound not found' });
  const body = req.body as Partial<SoundLibraryAsset>;
  sounds[idx] = {
    ...sounds[idx],
    name: body.name !== undefined ? String(body.name).trim() || sounds[idx].name : sounds[idx].name,
    favorite: body.favorite !== undefined ? Boolean(body.favorite) : sounds[idx].favorite,
    category: body.category !== undefined ? String(body.category) : sounds[idx].category,
    tags: Array.isArray(body.tags) ? body.tags.map(String) : sounds[idx].tags,
  };
  saveSounds(sounds);
  res.json({ sound: sounds[idx], sounds });
});

app.delete('/api/sounds/:id', (req: Request, res: Response) => {
  const sounds = listSounds();
  const target = sounds.find((s) => s.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Sound not found' });
  const safePath = resolveSafeFile(SOUNDS_DIR, target.storedFilename);
  if (safePath && fs.existsSync(safePath)) fs.unlinkSync(safePath);
  const next = sounds.filter((s) => s.id !== req.params.id);
  saveSounds(next);
  res.json({ sounds: next });
});

app.post('/api/sounds/batch-delete', (req: Request, res: Response) => {
  const ids = new Set<string>(Array.isArray(req.body?.ids) ? req.body.ids : []);
  const sounds = listSounds();
  for (const s of sounds) {
    if (ids.has(s.id)) {
      const safePath = resolveSafeFile(SOUNDS_DIR, s.storedFilename);
      if (safePath && fs.existsSync(safePath)) fs.unlinkSync(safePath);
    }
  }
  const next = sounds.filter((s) => !ids.has(s.id));
  saveSounds(next);
  res.json({ sounds: next });
});

app.get('/api/sounds/file/:filename', (req: Request, res: Response) => {
  const safePath = resolveSafeFile(SOUNDS_DIR, String(req.params.filename));
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Sound file not found' });
  }
  res.sendFile(safePath);
});

// ========================
// MY TRANSITION LIBRARY
// ========================
app.get('/api/transitions', (_req: Request, res: Response) => {
  res.json({ transitions: listTransitions() });
});

app.post(
  '/api/transitions',
  uploadTransition.array('files', 10),
  async (req: Request, res: Response) => {
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length === 0) {
      return res.status(400).json({ error: 'Please select a transition video file.' });
    }

    const existing = listTransitions();
    const added: TransitionLibraryAsset[] = [];
    const warnings: string[] = [];

    for (const file of files) {
      try {
        const hash = computeFileHash(file.path);
        const probe = await probeMedia(file.path);
        const dur = Math.max(0.2, Math.min(3, probe.duration || 0.6));
        const thumbName = `trthumb_${path.basename(file.filename, path.extname(file.filename))}.jpg`;
        const thumbPath = path.join(TRANSITIONS_DIR, thumbName);
        await extractThumbnail(file.path, thumbPath, Math.min(dur * 0.45, dur));

        let aiMeta = {
          transitionType: 'Cinematic',
          motionDirection: 'Dynamic',
          visualStyle: 'Uploaded transition overlay',
          bestUsage: 'Scene cuts and energetic transitions',
          tags: ['Custom', 'Transition'],
        };

        try {
          aiMeta = await classifyTransitionAssetWithGemini(
            thumbPath,
            file.originalname,
            dur
          );
        } catch (aiErr) {
          warnings.push(
            `${file.originalname}: ${aiErr instanceof Error ? aiErr.message : 'AI analysis skipped'}`
          );
        }

        const item: TransitionLibraryAsset = {
          id: `trn_${crypto.randomBytes(5).toString('hex')}`,
          name: path.basename(file.originalname, path.extname(file.originalname)),
          kind: 'video_asset',
          originalName: file.originalname,
          storedFilename: file.filename,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          duration: Math.round(dur * 100) / 100,
          transitionType: aiMeta.transitionType,
          motionDirection: aiMeta.motionDirection,
          visualStyle: aiMeta.visualStyle,
          bestUsage: aiMeta.bestUsage,
          tags: aiMeta.tags,
          favorite: false,
          contentHash: hash,
          url: `/api/transitions/file/${file.filename}`,
          previewImageUrl: `/api/transitions/file/${thumbName}`,
          createdAt: new Date().toISOString(),
        };
        added.push(item);
      } catch (err) {
        if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
        warnings.push(`${file.originalname}: ${err instanceof Error ? err.message : 'Failed'}`);
      }
    }

    const updated = [...added, ...existing];
    saveTransitions(updated);
    res.status(201).json({ added, warnings, transitions: updated });
  }
);

app.patch('/api/transitions/:id', (req: Request, res: Response) => {
  const transitions = listTransitions();
  const idx = transitions.findIndex((t) => t.id === req.params.id);
  if (idx < 0) return res.status(404).json({ error: 'Transition not found' });
  const body = req.body as Partial<TransitionLibraryAsset>;
  transitions[idx] = {
    ...transitions[idx],
    name: body.name !== undefined ? String(body.name).trim() || transitions[idx].name : transitions[idx].name,
    favorite: body.favorite !== undefined ? Boolean(body.favorite) : transitions[idx].favorite,
    duration: body.duration !== undefined ? Math.max(0.15, Math.min(2.5, Number(body.duration) || 0.4)) : transitions[idx].duration,
    tags: Array.isArray(body.tags) ? body.tags.map(String) : transitions[idx].tags,
  };
  saveTransitions(transitions);
  res.json({ transition: transitions[idx], transitions });
});

app.delete('/api/transitions/:id', (req: Request, res: Response) => {
  const transitions = listTransitions();
  const target = transitions.find((t) => t.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Transition not found' });
  if (target.kind === 'native') {
    return res.status(400).json({ error: 'Built-in native transition presets cannot be deleted.' });
  }
  if (target.storedFilename) {
    const safePath = resolveSafeFile(TRANSITIONS_DIR, target.storedFilename);
    if (safePath && fs.existsSync(safePath)) fs.unlinkSync(safePath);
  }
  if (target.previewImageUrl) {
    const safeThumb = resolveSafeFile(TRANSITIONS_DIR, path.basename(target.previewImageUrl));
    if (safeThumb && fs.existsSync(safeThumb)) fs.unlinkSync(safeThumb);
  }
  const next = transitions.filter((t) => t.id !== req.params.id);
  saveTransitions(next);
  res.json({ transitions: next });
});

app.post('/api/transitions/batch-delete', (req: Request, res: Response) => {
  const ids = new Set<string>(Array.isArray(req.body?.ids) ? req.body.ids : []);
  const transitions = listTransitions();
  for (const t of transitions) {
    if (ids.has(t.id) && t.kind !== 'native' && t.storedFilename) {
      const safePath = resolveSafeFile(TRANSITIONS_DIR, t.storedFilename);
      if (safePath && fs.existsSync(safePath)) fs.unlinkSync(safePath);
    }
  }
  const next = transitions.filter((t) => t.kind === 'native' || !ids.has(t.id));
  saveTransitions(next);
  res.json({ transitions: next });
});

app.get('/api/transitions/file/:filename', (req: Request, res: Response) => {
  const safePath = resolveSafeFile(TRANSITIONS_DIR, String(req.params.filename));
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Transition asset not found' });
  }
  res.sendFile(safePath);
});

// ========================
// AI ASSET RECOMMENDATIONS & SEARCH
// ========================
app.post('/api/projects/:id/recommend-assets', async (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const sounds = listSounds();
  const transitions = listTransitions();
  const sortedClips = [...project.clips].sort((a, b) => a.timelineStart - b.timelineStart);
  const clipBoundaries = sortedClips.slice(1).map((c) => Math.round(c.timelineStart * 100) / 100);

  if (project.subtitles.length === 0 && clipBoundaries.length === 0) {
    return res.status(400).json({
      error: 'Analyze speech or create timeline cuts first so AI can match sound effects and transitions.',
    });
  }

  try {
    const recs = await generateAIRecommendations({
      subtitles: project.subtitles,
      clipBoundaries,
      sounds,
      transitions,
    });

    const updated = saveProject({
      ...project,
      soundRecommendations: recs.soundRecommendations,
      transitionRecommendations: recs.transitionRecommendations,
    });

    res.json({
      soundRecommendations: recs.soundRecommendations,
      transitionRecommendations: recs.transitionRecommendations,
      project: updated,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI asset recommendation failed.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/assets/search', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as { query?: string; projectId?: string };
  const query = (body.query ?? '').trim();
  if (!query) return res.status(400).json({ error: 'Search query is required.' });

  const project = body.projectId ? getProject(body.projectId) : null;
  try {
    const result = await naturalLanguageAssetSearch({
      query,
      sounds: listSounds(),
      transitions: listTransitions(),
      mediaAssets: project?.assets ?? [],
    });
    res.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Natural-language search failed.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/projects/:id/generate-social-copy', async (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });

  try {
    const socialCopy = await generateSocialCopyWithGemini({
      subtitles: project.subtitles,
      projectName: project.name,
    });
    const updated = saveProject({ ...project, socialCopy });
    res.json({ socialCopy, project: updated });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to generate hooks and titles.';
    res.status(500).json({ error: msg });
  }
});

// ========================
// FFMPEG EXPORT JOBS
// ========================
app.post('/api/projects/:id/export', (req: Request, res: Response) => {
  const project = getProject(String(req.params.id));
  if (!project) return res.status(404).json({ error: 'Project not found' });

  const settings = req.body as ExportSettings;
  const jobId = `job_${crypto.randomBytes(5).toString('hex')}`;

  const initialJob: ExportJobStatus = {
    jobId,
    projectId: project.id,
    status: 'queued',
    progress: 1,
    stage: 'Preparing FFmpeg render pipeline',
  };
  exportJobs.set(jobId, initialJob);

  void (async () => {
    try {
      const record = await renderProjectToMp4(jobId, project, settings, (patch) => {
        const cur = exportJobs.get(jobId);
        if (cur && cur.status !== 'cancelled') {
          exportJobs.set(jobId, { ...cur, ...patch });
        }
      });

      const latestProject = getProject(project.id) ?? project;
      if (record) {
        saveProject({
          ...latestProject,
          exports: [record, ...(latestProject.exports ?? [])].slice(0, 10),
        });
      }

      exportJobs.set(jobId, {
        jobId,
        projectId: project.id,
        status: 'completed',
        progress: 100,
        stage: 'MP4 render complete',
        exportRecord: record,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed';
      if (msg === 'EXPORT_CANCELLED') {
        exportJobs.set(jobId, {
          jobId,
          projectId: project.id,
          status: 'cancelled',
          progress: 0,
          stage: 'Export cancelled',
        });
      } else {
        exportJobs.set(jobId, {
          jobId,
          projectId: project.id,
          status: 'failed',
          progress: 0,
          stage: 'Render error',
          error: msg,
        });
      }
    }
  })();

  res.status(202).json({ job: initialJob });
});

app.get('/api/exports/jobs/:jobId', (req: Request, res: Response) => {
  const job = exportJobs.get(String(req.params.jobId));
  if (!job) return res.status(404).json({ error: 'Export job not found' });
  res.json({ job });
});

app.post('/api/exports/jobs/:jobId/cancel', (req: Request, res: Response) => {
  const jobId = String(req.params.jobId);
  const cancelled = cancelExportJob(jobId);
  const cur = exportJobs.get(jobId);
  if (cur) {
    exportJobs.set(jobId, { ...cur, status: 'cancelled', stage: 'Export cancelled by user' });
  }
  res.json({ cancelled });
});

app.get('/api/exports/file/:filename', (req: Request, res: Response) => {
  const safePath = resolveSafeFile(EXPORTS_DIR, String(req.params.filename));
  if (!safePath || !fs.existsSync(safePath)) {
    return res.status(404).json({ error: 'Exported MP4 file not found' });
  }
  if (req.query.download === '1') {
    return res.download(safePath, String(req.params.filename));
  }
  res.sendFile(safePath);
});

async function seedStarterSoundsOnce() {
  const flagPath = path.join(SOUNDS_DIR, '.starter_seeded');
  if (fs.existsSync(flagPath)) return;
  try {
    const existing = listSounds();
    const specs = await synthesizeStarterSounds(SOUNDS_DIR);
    const existingIds = new Set(existing.map((s) => s.id));
    const added: SoundLibraryAsset[] = [];
    for (const sp of specs) {
      if (existingIds.has(sp.id)) continue;
      const fullPath = path.join(SOUNDS_DIR, sp.filename);
      const stat = fs.statSync(fullPath);
      const probe = await probeMedia(fullPath);
      const env = await extractAudioEnvelope(fullPath, probe.duration);
      added.push({
        id: sp.id,
        name: sp.name,
        originalName: sp.filename,
        storedFilename: sp.filename,
        mimeType: 'audio/wav',
        sizeBytes: stat.size,
        duration: probe.duration,
        loudnessDb: env.loudnessDb,
        peakDb: env.peakDb,
        category: sp.category,
        mood: sp.mood,
        energy: sp.energy,
        tempo: sp.tempo,
        useCase: sp.useCase,
        characteristics: sp.characteristics,
        tags: sp.tags,
        favorite: true,
        contentHash: computeFileHash(fullPath),
        url: `/api/sounds/file/${sp.filename}`,
        waveformPeaks: env.waveformPeaks,
        createdAt: new Date().toISOString(),
      });
    }
    if (added.length > 0) {
      saveSounds([...existing, ...added]);
    }
    fs.writeFileSync(flagPath, new Date().toISOString(), 'utf8');
  } catch (err) {
    console.warn('Starter SFX synthesis skipped:', err);
  }
}

async function startServer() {
  await seedStarterSoundsOnce();
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = process.env.PHTALK_DIST_DIR
      ? path.resolve(process.env.PHTALK_DIST_DIR)
      : path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  const HOST = process.env.HOST || '0.0.0.0';
  app.listen(PORT, HOST, () => {
    console.log(`PH TALK AI STUDIO running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
