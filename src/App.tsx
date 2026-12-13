import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  Copy,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Mic,
  Music,
  Palette,
  Plus,
  Redo2,
  Save,
  Scissors,
  Sparkles,
  Subtitles,
  Trash2,
  Type,
  Undo2,
  Upload,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AISoundRecommendation,
  AITransitionRecommendation,
  AssetRecommendMode,
  AudioEnhanceSettings,
  BgmTrackItem,
  ColorFilterPreset,
  ColorGradeSettings,
  DetectedCutSegment,
  MediaAsset,
  OverlayTimelineItem,
  ProjectData,
  SmartSilenceSettings,
  SoundLibraryAsset,
  SoundTimelineItem,
  SubtitleSegment,
  TextOverlayItem,
  TimelineClip,
  TransitionLibraryAsset,
  TransitionTimelineItem,
} from './types/editor';
import {
  api,
  exportSubtitlesToSrt,
  formatBytes,
  formatTimecode,
  parseSrtToSubtitles,
} from './lib/api';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  deleteCloudProject,
  deleteCloudSound,
  deleteCloudTransition,
  ensureUserProfile,
  listCloudProjects,
  signInWithGoogle,
  signOutCreator,
  syncProjectToCloud,
  syncSoundToCloud,
  syncTransitionToCloud,
} from './lib/firebase';
import { VideoPreview } from './components/VideoPreview';
import { TimelinePanel, type TimelineSelection } from './components/TimelinePanel';
import { SmartSilencePanel } from './components/SmartSilencePanel';
import { PropertiesPanel } from './components/PropertiesPanel';
import { SoundLibraryView } from './components/SoundLibraryView';
import { TransitionLibraryView } from './components/TransitionLibraryView';
import { ExportModal } from './components/ExportModal';
import { TeleprompterModal } from './components/TeleprompterModal';
import { BreathCutModal } from './components/BreathCutModal';
import {
  BatchEditView,
  type BatchEditConfig,
  type BatchQueueItem,
} from './components/BatchEditView';
import {
  QUICK_EDIT_PRESETS,
  applyAllRecommendations,
  applyCutsToProject,
  remapSubtitlesToClips,
} from './lib/editEngine';
import { useI18n } from './lib/i18n';

type AppView = 'editor' | 'projects' | 'batch' | 'sounds' | 'transitions';
type EditorMode = 'quick' | 'pro';
type LeftTab = 'media' | 'silence' | 'quick' | 'subtitles' | 'look' | 'ai_assets';

const COLOR_PRESET_VALUES: Record<ColorFilterPreset, ColorGradeSettings> = {
  none: { preset: 'none', brightness: 0, contrast: 1, saturation: 1, warmth: 0, skinSmooth: 0, sharpen: 0, reframeX: 0 },
  bright: { preset: 'bright', brightness: 0.08, contrast: 1.06, saturation: 1.12, warmth: 0.04, skinSmooth: 0.25, sharpen: 0.2, reframeX: 0 },
  warm: { preset: 'warm', brightness: 0.04, contrast: 1.05, saturation: 1.18, warmth: 0.16, skinSmooth: 0.2, sharpen: 0.15, reframeX: 0 },
  cool: { preset: 'cool', brightness: 0.02, contrast: 1.1, saturation: 0.95, warmth: -0.14, skinSmooth: 0.15, sharpen: 0.25, reframeX: 0 },
  cinematic: { preset: 'cinematic', brightness: -0.04, contrast: 1.22, saturation: 0.88, warmth: 0.06, skinSmooth: 0.1, sharpen: 0.3, reframeX: 0 },
  beauty: { preset: 'beauty', brightness: 0.09, contrast: 0.98, saturation: 1.08, warmth: 0.07, skinSmooth: 0.65, sharpen: 0.15, reframeX: 0 },
};



export default function App() {
  const { lang, setLang, t } = useI18n();
  const [view, setView] = useState<AppView>('projects');
  const [editorMode, setEditorMode] = useState<EditorMode>('pro');
  const [leftTab, setLeftTab] = useState<LeftTab>('media');

  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [sounds, setSounds] = useState<SoundLibraryAsset[]>([]);
  const [transitions, setTransitions] = useState<TransitionLibraryAsset[]>([]);
  const [geminiReady, setGeminiReady] = useState<boolean>(true);

  const [undoStack, setUndoStack] = useState<ProjectData[]>([]);
  const [redoStack, setRedoStack] = useState<ProjectData[]>([]);

  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selection, setSelection] = useState<TimelineSelection>(null);
  const [previewCutRange, setPreviewCutRange] = useState<{
    start: number;
    end: number;
    label: string;
  } | null>(null);

  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectRatio, setNewProjectRatio] = useState<ProjectData['aspectRatio']>('9:16');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isDetectingSilence, setIsDetectingSilence] = useState(false);
  const [isQuickEditing, setIsQuickEditing] = useState(false);
  const [quickEditPresetId, setQuickEditPresetId] = useState<string>('taglish_social');
  const [quickAutoApprove, setQuickAutoApprove] = useState<boolean>(false);
  const [isRecommendingAssets, setIsRecommendingAssets] = useState(false);
  const [isGeneratingSocialCopy, setIsGeneratingSocialCopy] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showTeleprompterModal, setShowTeleprompterModal] = useState(false);
  const [showBreathCutModal, setShowBreathCutModal] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<string | null>(null);

  // Batch Talking-Head Video Queue State
  const [batchItems, setBatchItems] = useState<BatchQueueItem[]>([]);
  const [batchConfig, setBatchConfig] = useState<BatchEditConfig>({
    presetId: 'taglish_social',
    outputMode: 'edit_and_render',
    enableSpeechSubtitles: true,
    enableSilenceCuts: true,
    enableEmphasisZooms: true,
    enableAiAssets: true,
    aspectRatio: '9:16',
    resolution: '1080p',
    fps: 30,
    burnSubtitles: true,
    normalizeAudio: true,
  });
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isBatchStopping, setIsBatchStopping] = useState(false);
  const batchAbortRef = useRef(false);
  const activeBatchExportJobIdRef = useRef<string | null>(null);
  const batchItemsRef = useRef<BatchQueueItem[]>([]);
  batchItemsRef.current = batchItems;

  const mainFileInputRef = useRef<HTMLInputElement | null>(null);
  const overlayFileInputRef = useRef<HTMLInputElement | null>(null);
  const bgmFileInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);

  // Firebase Auth listener + cloud project merge on sign-in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (user) {
        try {
          await ensureUserProfile(user);
          const cloudProjects = await listCloudProjects();
          if (cloudProjects.length > 0) {
            setProjects((localList) => {
              const map = new Map(localList.map((p) => [p.id, p]));
              for (const cp of cloudProjects) {
                if (!map.has(cp.id)) map.set(cp.id, cp);
              }
              return [...map.values()];
            });
          }
          setCloudSyncStatus(`Synced with ${user.email}`);
        } catch (err) {
          setErrorBanner(err instanceof Error ? err.message : 'Cloud sync error.');
        }
      } else {
        setCloudSyncStatus(null);
      }
    });
    return unsubscribe;
  }, []);

  // Initial load of projects, sound library, transition library, and health
  useEffect(() => {
    void (async () => {
      try {
        const [health, projList, soundList, transList] = await Promise.all([
          api.health(),
          api.listProjects(),
          api.listSounds(),
          api.listTransitions(),
        ]);
        setGeminiReady(health.geminiConfigured);
        setProjects(projList);
        setSounds(soundList);
        setTransitions(transList);
        if (projList.length > 0) {
          setProject(projList[0]);
          setView('editor');
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Failed to initialize studio.');
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  // Commit project mutation with optional Undo history
  const mutateProject = useCallback(
    (updater: (prev: ProjectData) => ProjectData, commitHistory = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        if (commitHistory) {
          setUndoStack((u) => [...u.slice(-29), JSON.parse(JSON.stringify(prev))]);
          setRedoStack([]);
        }
        const next = updater(prev);
        return next;
      });
    },
    []
  );

  // Debounced autosave (local backend + Firestore cloud sync when signed in)
  useEffect(() => {
    if (!project) return;
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = window.setTimeout(async () => {
      try {
        setIsSaving(true);
        const saved = await api.saveProject(project);
        if (authReady && cloudUser) {
          await syncProjectToCloud(saved);
          setCloudSyncStatus(`Cloud synced ${new Date().toLocaleTimeString()}`);
        }
        setLastSavedAt(new Date(saved.updatedAt).toLocaleTimeString());
        setProjects((list) => list.map((p) => (p.id === saved.id ? saved : p)));
      } catch {
        // Silent retry on next mutation
      } finally {
        setIsSaving(false);
      }
    }, 2200);
    return () => {
      if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    };
  }, [project, authReady, cloudUser]);

  const handleManualSave = async () => {
    if (!project) return;
    setIsSaving(true);
    try {
      const saved = await api.saveProject(project);
      if (authReady && cloudUser) {
        await syncProjectToCloud(saved);
        setCloudSyncStatus(`Cloud synced ${new Date().toLocaleTimeString()}`);
      }
      setProject(saved);
      setProjects((list) => list.map((p) => (p.id === saved.id ? saved : p)));
      setLastSavedAt(new Date(saved.updatedAt).toLocaleTimeString());
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save project.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0 || !project) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, JSON.parse(JSON.stringify(project))]);
    setProject(previous);
  }, [undoStack, project]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0 || !project) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, JSON.parse(JSON.stringify(project))]);
    setProject(next);
  }, [redoStack, project]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!project) return;
    const target = project.clips.find((c) => {
      const spd = Math.max(0.25, c.speed ?? 1);
      const dur = (c.sourceEnd - c.sourceStart) / spd;
      return playhead > c.timelineStart + 0.12 && playhead < c.timelineStart + dur - 0.12;
    });
    if (!target) return;

    const spd = Math.max(0.25, target.speed ?? 1);
    const timelineOffset = playhead - target.timelineStart;
    const sourceOffset = timelineOffset * spd;
    const splitSource = Math.round((target.sourceStart + sourceOffset) * 1000) / 1000;

    const leftClip: TimelineClip = {
      ...target,
      sourceEnd: splitSource,
      zoomKeyframes: (target.zoomKeyframes ?? []).filter((k) => k.time <= timelineOffset),
    };
    const rightClip: TimelineClip = {
      ...target,
      id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      sourceStart: splitSource,
      timelineStart: Math.round(playhead * 1000) / 1000,
      zoomKeyframes: (target.zoomKeyframes ?? [])
        .filter((k) => k.time > timelineOffset)
        .map((k) => ({ ...k, time: Math.round((k.time - timelineOffset) * 1000) / 1000 })),
    };

    mutateProject((prev) => ({
      ...prev,
      clips: prev.clips
        .flatMap((c) => (c.id === target.id ? [leftClip, rightClip] : [c]))
        .sort((a, b) => a.timelineStart - b.timelineStart),
    }));
    setSelection({ kind: 'clip', id: rightClip.id });
  }, [project, playhead, mutateProject]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection || !project) return;
    if (selection.kind === 'clip') {
      mutateProject((prev) => ({
        ...prev,
        clips: prev.clips.filter((c) => c.id !== selection.id),
      }));
    } else if (selection.kind === 'overlay') {
      mutateProject((prev) => ({
        ...prev,
        overlayItems: (prev.overlayItems ?? []).filter((o) => o.id !== selection.id),
      }));
    } else if (selection.kind === 'text') {
      mutateProject((prev) => ({
        ...prev,
        textOverlays: (prev.textOverlays ?? []).filter((x) => x.id !== selection.id),
      }));
    } else if (selection.kind === 'sound') {
      mutateProject((prev) => ({
        ...prev,
        soundItems: (prev.soundItems ?? []).filter((s) => s.id !== selection.id),
      }));
    } else if (selection.kind === 'transition') {
      mutateProject((prev) => ({
        ...prev,
        transitionItems: (prev.transitionItems ?? []).filter((t) => t.id !== selection.id),
      }));
    } else if (selection.kind === 'subtitle') {
      mutateProject((prev) => ({
        ...prev,
        subtitles: prev.subtitles.filter((s) => s.id !== selection.id),
      }));
    }
    setSelection(null);
  }, [selection, project, mutateProject]);

  // Global keyboard shortcuts inside Editor
  useEffect(() => {
    if (view !== 'editor') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selection && selection.kind !== 'cut') {
          e.preventDefault();
          handleDeleteSelected();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteSelected, selection]);

  const handleCreateProject = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setErrorBanner(null);
    try {
      const created = await api.createProject(
        newProjectName.trim() || (lang === 'zh' ? '新建菲律宾语口播视频' : 'New Filipino Talking Video'),
        newProjectRatio
      );
      setProjects((list) => [created, ...list]);
      setProject(created);
      setUndoStack([]);
      setRedoStack([]);
      setPlayhead(0);
      setSelection(null);
      setNewProjectName('');
      setView('editor');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to create project.');
    }
  };

  const handleOpenEditor = async () => {
    if (project) {
      setView('editor');
      return;
    }
    if (projects.length > 0) {
      try {
        const loaded = await api.getProject(projects[0].id);
        setProject(loaded);
        setUndoStack([]);
        setRedoStack([]);
        setPlayhead(0);
        setSelection(null);
        setView('editor');
        return;
      } catch {
        // Fall through to creating a new project
      }
    }
    await handleCreateProject();
  };

  const handleUploadMedia = async (files: FileList | null, role: 'main' | 'overlay') => {
    if (!files || files.length === 0 || !project) return;
    setErrorBanner(null);
    for (const file of Array.from(files)) {
      setUploadProgress(5);
      try {
        const res = await api.uploadMedia(project.id, file, role, (pct) => setUploadProgress(pct));
        setProject(res.project);
        setProjects((list) => list.map((p) => (p.id === res.project.id ? res.project : p)));

        // If uploaded specifically as overlay, also place it onto the overlay track at playhead
        if (role === 'overlay' && (res.asset.mediaType === 'image' || res.asset.mediaType === 'video')) {
          addOverlayAssetToTimeline(res.asset, res.project);
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : 'Media upload failed.');
      } finally {
        setUploadProgress(null);
      }
    }
  };

  const addVideoAssetToTimeline = (asset: MediaAsset) => {
    if (asset.mediaType !== 'video') return;
    mutateProject((prev) => {
      const endCursor = prev.clips.reduce(
        (m, c) => Math.max(m, c.timelineStart + (c.sourceEnd - c.sourceStart)),
        0
      );
      const newClip: TimelineClip = {
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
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
      return {
        ...prev,
        clips: [...prev.clips, newClip],
        originalClipsBackup:
          prev.originalClipsBackup.length === 0 ? [newClip] : prev.originalClipsBackup,
      };
    });
  };

  const addOverlayAssetToTimeline = (asset: MediaAsset, baseProj?: ProjectData) => {
    if (asset.mediaType !== 'image' && asset.mediaType !== 'video') return;
    const item: OverlayTimelineItem = {
      id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      assetId: asset.id,
      mediaType: asset.mediaType,
      name: asset.originalName,
      url: asset.url,
      timelineStart: Math.round(playhead * 100) / 100,
      duration: Math.min(4, Math.max(1.5, asset.duration)),
      sourceStart: 0,
      x: 50,
      y: 25,
      scale: 0.42,
      opacity: 1,
    };
    if (baseProj) {
      setProject({
        ...baseProj,
        overlayItems: [...(baseProj.overlayItems ?? []), item],
      });
    } else {
      mutateProject((prev) => ({
        ...prev,
        overlayItems: [...(prev.overlayItems ?? []), item],
      }));
    }
    setSelection({ kind: 'overlay', id: item.id });
  };

  const handleAnalyzeSpeech = async () => {
    if (!project) return;
    setErrorBanner(null);
    setIsTranscribing(true);
    try {
      const res = await api.analyzeSpeech(project.id);
      setProject((prev) => {
        if (!prev) return res.project;
        const mapped = remapSubtitlesToClips(res.subtitles, prev.clips);
        return {
          ...res.project,
          clips: prev.clips,
          overlayItems: prev.overlayItems,
          soundItems: prev.soundItems,
          transitionItems: prev.transitionItems,
          subtitles: mapped.length > 0 ? mapped : res.subtitles,
        };
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Speech recognition failed.');
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleDetectSilence = async (settings: SmartSilenceSettings) => {
    if (!project) return;
    setErrorBanner(null);
    setIsDetectingSilence(true);
    try {
      const res = await api.detectSilence(project.id, settings);
      setProject((prev) =>
        prev
          ? {
              ...prev,
              silenceSettings: settings,
              detectedCuts: res.detectedCuts,
            }
          : res.project
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Silence analysis failed.');
    } finally {
      setIsDetectingSilence(false);
    }
  };

  const handleOneClickBreathCut = async (settings: SmartSilenceSettings) => {
    if (!project) return;
    setErrorBanner(null);
    setIsDetectingSilence(true);
    try {
      const res = await api.detectSilence(project.id, settings);
      mutateProject((prev) => {
        const withCuts: ProjectData = {
          ...prev,
          silenceSettings: settings,
          detectedCuts: res.detectedCuts,
        };
        return applyCutsToProject(withCuts, res.detectedCuts, false);
      }, true);
      setPlayhead(0);
      setShowBreathCutModal(false);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Breath & pause cut failed.');
    } finally {
      setIsDetectingSilence(false);
    }
  };

  const handleDeleteSentenceAndCutVideo = (sub: SubtitleSegment) => {
    if (!project) return;
    const cutSeg: DetectedCutSegment = {
      id: `txtcut_${Date.now()}`,
      sourceStart: sub.sourceStart,
      sourceEnd: sub.sourceEnd,
      cutStart: sub.sourceStart,
      cutEnd: sub.sourceEnd,
      duration: Math.max(0.1, sub.sourceEnd - sub.sourceStart),
      avgDb: -25,
      peakDb: -12,
      classification: 'dead_silence',
      reason: `Text-based cut: "${sub.text.slice(0, 32)}"`,
      transcriptContext: sub.text,
      approved: true,
      applied: false,
    };
    mutateProject((prev) => {
      const cutResult = applyCutsToProject(
        { ...prev, subtitles: prev.subtitles.filter((s) => s.id !== sub.id) },
        [cutSeg],
        false
      );
      return cutResult;
    }, true);
    setSelection(null);
  };

  const applyColorPreset = (preset: ColorFilterPreset) => {
    const base = COLOR_PRESET_VALUES[preset];
    mutateProject(
      (prev) => ({
        ...prev,
        colorGrade: {
          ...base,
          reframeX: prev.colorGrade?.reframeX ?? 0,
        },
      }),
      true
    );
  };

  const updateColorGrade = (patch: Partial<ColorGradeSettings>) => {
    mutateProject(
      (prev) => ({
        ...prev,
        colorGrade: {
          ...(prev.colorGrade ?? COLOR_PRESET_VALUES.none),
          ...patch,
        },
      }),
      false
    );
  };

  const updateAudioEnhance = (patch: Partial<AudioEnhanceSettings>) => {
    mutateProject(
      (prev) => ({
        ...prev,
        audioEnhance: {
          ...(prev.audioEnhance ?? {
            denoiseEnabled: false,
            denoiseStrength: 0.55,
            voiceClarity: false,
          }),
          ...patch,
        },
      }),
      true
    );
  };

  const addTextOverlayItem = (presetText?: string) => {
    const item: TextOverlayItem = {
      id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: presetText || (lang === 'zh' ? '重点口播标题' : 'MUST WATCH!'),
      timelineStart: Math.round(playhead * 100) / 100,
      duration: 3.0,
      x: 50,
      y: 20,
      fontSize: 34,
      color: '#FFFFFF',
      bgColor: '#2563EB',
      bgOpacity: 0.85,
      outline: true,
      animation: 'pop',
    };
    mutateProject((prev) => ({
      ...prev,
      textOverlays: [...(prev.textOverlays ?? []), item],
    }));
    setSelection({ kind: 'text', id: item.id });
  };

  const handleUploadBgm = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !project) return;
    setErrorBanner(null);
    setUploadProgress(10);
    try {
      const res = await api.uploadMedia(project.id, file, 'auto', (pct) => setUploadProgress(pct));
      const bgm: BgmTrackItem = {
        assetId: res.asset.id,
        name: res.asset.originalName,
        url: res.asset.url,
        volume: 0.35,
        loop: true,
        fadeIn: 0.8,
        fadeOut: 1.2,
        duckingEnabled: true,
        duckingAmount: 0.65,
      };
      setProject({ ...res.project, bgmTrack: bgm });
      setProjects((list) => list.map((p) => (p.id === res.project.id ? res.project : p)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'BGM upload failed.');
    } finally {
      setUploadProgress(null);
    }
  };

  const handleGenerateSocialCopy = async () => {
    if (!project) return;
    setErrorBanner(null);
    setIsGeneratingSocialCopy(true);
    try {
      await api.saveProject(project);
      const res = await api.generateSocialCopy(project.id);
      setProject((prev) => (prev ? { ...prev, socialCopy: res.socialCopy } : res.project));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Social copy generation failed.');
    } finally {
      setIsGeneratingSocialCopy(false);
    }
  };

  const handleApplyApprovedCuts = () => {
    mutateProject((prev) => applyCutsToProject(prev, prev.detectedCuts, false));
    setPlayhead(0);
  };

  const handleRestoreOriginal = () => {
    mutateProject((prev) => {
      const restored = JSON.parse(JSON.stringify(prev.originalClipsBackup)) as TimelineClip[];
      return {
        ...prev,
        clips: restored,
        detectedCuts: prev.detectedCuts.map((c) => ({ ...c, applied: false })),
        subtitles: remapSubtitlesToClips(prev.subtitles, restored),
      };
    });
    setPlayhead(0);
  };

  const handlePreviewCut = (cut: DetectedCutSegment) => {
    const matchingClip = project?.clips.find(
      (c) => cut.cutEnd > c.sourceStart && cut.cutStart < c.sourceEnd
    );
    if (!matchingClip) return;
    const spd = Math.max(0.25, matchingClip.speed ?? 1);
    const tStart =
      matchingClip.timelineStart + Math.max(0, cut.cutStart - matchingClip.sourceStart) / spd;
    const tEnd =
      matchingClip.timelineStart + Math.max(0, cut.cutEnd - matchingClip.sourceStart) / spd;
    setPreviewCutRange({ start: tStart, end: tEnd, label: cut.reason });
    setPlayhead(Math.max(0, tStart - 1.2));
    setIsPlaying(true);
  };

  const handleRunQuickEdit = async () => {
    if (!project) return;
    const preset = QUICK_EDIT_PRESETS.find((p) => p.id === quickEditPresetId) ?? QUICK_EDIT_PRESETS[0];
    setErrorBanner(null);
    setIsQuickEditing(true);
    try {
      let working = { ...project, silenceSettings: preset.silence };

      // 1. Speech Analysis if not yet run
      if (!working.speechAnalysis) {
        const sp = await api.analyzeSpeech(working.id);
        working = {
          ...working,
          speechAnalysis: sp.speechAnalysis,
          subtitles: sp.subtitles,
        };
      }

      // 2. Smart Silence & Breath Detection
      const sil = await api.detectSilence(working.id, preset.silence);
      working = {
        ...working,
        silenceSettings: preset.silence,
        detectedCuts: sil.detectedCuts,
      };

      // 3. Apply cuts automatically if approved or requested
      if (quickAutoApprove) {
        working = applyCutsToProject(working, working.detectedCuts, preset.addEmphasisZooms);
      }

      // 4. Recommend AI sound effects & transitions from user's libraries
      const savedPre = await api.saveProject(working);
      try {
        const recs = await api.recommendAssets(savedPre.id);
        working = {
          ...savedPre,
          soundRecommendations: recs.soundRecommendations,
          transitionRecommendations: recs.transitionRecommendations,
        };
        if (quickAutoApprove && working.recommendMode === 'auto_add') {
          working = applyAllRecommendations(working);
        }
      } catch {
        working = savedPre;
      }

      mutateProject(() => working, true);
      if (!quickAutoApprove) {
        setLeftTab('silence');
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI Quick Edit failed.');
    } finally {
      setIsQuickEditing(false);
    }
  };

  const handleRecommendAssets = async () => {
    if (!project) return;
    setErrorBanner(null);
    setIsRecommendingAssets(true);
    try {
      await api.saveProject(project);
      const res = await api.recommendAssets(project.id);
      mutateProject((prev) => {
        let next: ProjectData = {
          ...prev,
          soundRecommendations: res.soundRecommendations,
          transitionRecommendations: res.transitionRecommendations,
        };
        if (prev.recommendMode === 'auto_add') {
          next = applyAllRecommendations(next);
        }
        return next;
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'AI asset recommendation failed.');
    } finally {
      setIsRecommendingAssets(false);
    }
  };

  const handleAcceptSoundRec = (rec: AISoundRecommendation) => {
    mutateProject((prev) => ({
      ...prev,
      soundItems: [
        ...(prev.soundItems ?? []),
        {
          id: `sitem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          soundAssetId: rec.soundAssetId,
          name: rec.soundName,
          url: rec.soundUrl,
          timelineStart: rec.timelineTime,
          duration: rec.duration,
          volume: rec.volume,
          reason: rec.reason,
          source: 'ai_suggested',
        },
      ],
      soundRecommendations: prev.soundRecommendations.map((r) =>
        r.id === rec.id ? { ...r, status: 'accepted' } : r
      ),
    }));
  };

  const handleAcceptTransitionRec = (rec: AITransitionRecommendation) => {
    const asset = transitions.find((t) => t.id === rec.transitionId);
    mutateProject((prev) => ({
      ...prev,
      transitionItems: [
        ...(prev.transitionItems ?? []),
        {
          id: `titem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          transitionId: rec.transitionId,
          name: rec.transitionName,
          kind: rec.kind,
          xfadeName: rec.xfadeName,
          assetUrl: asset?.url,
          timelineTime: rec.timelineTime,
          duration: rec.duration,
          reason: rec.reason,
          source: 'ai_suggested',
        },
      ],
      transitionRecommendations: prev.transitionRecommendations.map((r) =>
        r.id === rec.id ? { ...r, status: 'accepted' } : r
      ),
    }));
  };

  const insertSoundAtPlayhead = (sound: SoundLibraryAsset) => {
    if (!project) return;
    const item: SoundTimelineItem = {
      id: `sitem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      soundAssetId: sound.id,
      name: sound.name,
      url: sound.url,
      timelineStart: Math.round(playhead * 100) / 100,
      duration: sound.duration,
      volume: 0.85,
      source: 'manual',
    };
    mutateProject((prev) => ({
      ...prev,
      soundItems: [...(prev.soundItems ?? []), item],
    }));
    setSelection({ kind: 'sound', id: item.id });
    setView('editor');
  };

  const applyTransitionAtPlayhead = (tr: TransitionLibraryAsset) => {
    if (!project) return;
    const sorted = [...project.clips].sort((a, b) => a.timelineStart - b.timelineStart);
    // Snap to nearest cut boundary within 1.5s, otherwise playhead
    const boundaries = sorted.slice(1).map((c) => c.timelineStart);
    const nearest = boundaries.find((b) => Math.abs(b - playhead) <= 1.5) ?? playhead;

    const item: TransitionTimelineItem = {
      id: `titem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      transitionId: tr.id,
      name: tr.name,
      kind: tr.kind,
      xfadeName: tr.xfadeName,
      assetUrl: tr.url,
      timelineTime: Math.round(nearest * 100) / 100,
      duration: tr.duration,
      source: 'manual',
    };
    mutateProject((prev) => ({
      ...prev,
      transitionItems: [...(prev.transitionItems ?? []), item],
    }));
    setSelection({ kind: 'transition', id: item.id });
    setView('editor');
  };

  const applyTransitionToAllCuts = (tr: {
    id: string;
    name: string;
    kind: 'native' | 'video_asset';
    xfadeName?: string;
    url?: string;
    assetUrl?: string;
    duration: number;
  }) => {
    if (!project) return;
    const sorted = [...project.clips].sort((a, b) => a.timelineStart - b.timelineStart);
    const boundaries = sorted.slice(1).map((c) => c.timelineStart);
    if (boundaries.length === 0) return;
    const items: TransitionTimelineItem[] = boundaries.map((b, idx) => ({
      id: `titem_${Date.now()}_${idx}`,
      transitionId: tr.id,
      name: tr.name,
      kind: tr.kind,
      xfadeName: tr.xfadeName,
      assetUrl: tr.url || tr.assetUrl,
      timelineTime: Math.round(b * 100) / 100,
      duration: tr.duration,
      source: 'manual',
    }));
    mutateProject((prev) => ({
      ...prev,
      transitionItems: items,
    }));
    setView('editor');
  };

  const handleDownloadSrt = () => {
    if (!project || project.subtitles.length === 0) return;
    const srt = exportSubtitlesToSrt(project.subtitles);
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.name.replace(/[^a-z0-9_-]/gi, '_')}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSrt = (files: FileList | null) => {
    const file = files?.[0];
    if (!file || !project) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseSrtToSubtitles(String(reader.result ?? ''));
      if (parsed.length > 0) {
        mutateProject((prev) => ({ ...prev, subtitles: parsed }));
      }
    };
    reader.readAsText(file);
  };

  const patchBatchItem = useCallback((id: string, patch: Partial<BatchQueueItem>) => {
    setBatchItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }, []);

  const handleAddBatchFiles = useCallback((files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => f.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(f.name));
    if (incoming.length === 0) return;
    const newItems: BatchQueueItem[] = incoming.map((file) => ({
      id: `batch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      file,
      status: 'queued',
      progress: 0,
    }));
    setBatchItems((prev) => [...prev, ...newItems]);
  }, []);

  const processSingleBatchItem = useCallback(
    async (item: BatchQueueItem, cfg: BatchEditConfig, forceRenderOnly = false) => {
      const preset = QUICK_EDIT_PRESETS.find((p) => p.id === cfg.presetId) ?? QUICK_EDIT_PRESETS[0];
      let working = item.project;

      try {
        if (!working || !forceRenderOnly) {
          const baseName = item.file.name.replace(/\.[^/.]+$/, '') || 'Talking Video';
          patchBatchItem(item.id, { status: 'creating', progress: 5, error: undefined, warning: undefined });
          const created = await api.createProject(baseName, cfg.aspectRatio);
          if (batchAbortRef.current) {
            patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
            return;
          }

          patchBatchItem(item.id, { status: 'uploading', progress: 10, projectId: created.id });
          const uploaded = await api.uploadMedia(created.id, item.file, 'main', (pct) => {
            patchBatchItem(item.id, { progress: Math.max(10, Math.round(10 + pct * 0.25)) });
          });

          working = {
            ...uploaded.project,
            silenceSettings: preset.silence,
          };
          const rawDuration = uploaded.asset.duration;
          patchBatchItem(item.id, {
            project: working,
            thumbnailUrl: uploaded.asset.thumbnailUrl,
            rawDuration,
            editedDuration: rawDuration,
            progress: 35,
          });

          let nonFatalWarning: string | undefined;

          if (batchAbortRef.current) {
            patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
            return;
          }

          if (cfg.enableSpeechSubtitles) {
            patchBatchItem(item.id, { status: 'speech', progress: 45 });
            try {
              const sp = await api.analyzeSpeech(working.id);
              working = {
                ...working,
                speechAnalysis: sp.speechAnalysis,
                subtitles: sp.subtitles,
              };
              patchBatchItem(item.id, {
                detectedLanguage: sp.speechAnalysis.detectedLanguage,
                subtitlesCount: sp.subtitles.length,
              });
            } catch (err) {
              nonFatalWarning = err instanceof Error ? err.message : 'Speech analysis skipped.';
            }
          }

          if (batchAbortRef.current) {
            patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
            return;
          }

          if (cfg.enableSilenceCuts) {
            patchBatchItem(item.id, { status: 'silence', progress: 62 });
            const sil = await api.detectSilence(working.id, preset.silence);
            working = {
              ...working,
              silenceSettings: preset.silence,
              detectedCuts: sil.detectedCuts,
            };
            working = applyCutsToProject(working, working.detectedCuts, cfg.enableEmphasisZooms);
          } else if (cfg.enableEmphasisZooms) {
            working = applyCutsToProject(working, [], true);
          }

          if (batchAbortRef.current) {
            patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
            return;
          }

          if (cfg.enableAiAssets) {
            patchBatchItem(item.id, { status: 'assets', progress: 74 });
            const savedPre = await api.saveProject(working);
            try {
              const recs = await api.recommendAssets(savedPre.id);
              working = applyAllRecommendations({
                ...savedPre,
                soundRecommendations: recs.soundRecommendations,
                transitionRecommendations: recs.transitionRecommendations,
              });
            } catch {
              working = savedPre;
            }
          }

          patchBatchItem(item.id, { status: 'saving', progress: 82 });
          const savedProject = await api.saveProject(working);
          if (authReady && cloudUser) {
            void syncProjectToCloud(savedProject).catch(() => undefined);
          }
          working = savedProject;

          const editedDuration = savedProject.clips.reduce(
            (m, c) => Math.max(m, c.timelineStart + (c.sourceEnd - c.sourceStart)),
            0
          );
          const appliedCutsCount = savedProject.detectedCuts.filter((c) => c.applied).length;

          setProjects((list) => [savedProject, ...list.filter((p) => p.id !== savedProject.id)]);
          patchBatchItem(item.id, {
            project: savedProject,
            editedDuration,
            cutsCount: appliedCutsCount,
            subtitlesCount: savedProject.subtitles.length,
            warning: nonFatalWarning,
          });
        }

        if (batchAbortRef.current) {
          patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
          return;
        }

        if (cfg.outputMode === 'edit_and_render' || forceRenderOnly) {
          patchBatchItem(item.id, { status: 'rendering', progress: 5 });
          const startedJob = await api.startExport(working.id, {
            aspectRatio: cfg.aspectRatio,
            resolution: cfg.resolution,
            fps: cfg.fps,
            preset: cfg.aspectRatio === '9:16' ? 'tiktok' : 'custom',
            burnSubtitles: cfg.burnSubtitles,
            normalizeAudio: cfg.normalizeAudio,
          });
          activeBatchExportJobIdRef.current = startedJob.jobId;
          patchBatchItem(item.id, { exportJobId: startedJob.jobId });

          while (true) {
            if (batchAbortRef.current) {
              await api.cancelExport(startedJob.jobId).catch(() => undefined);
              activeBatchExportJobIdRef.current = null;
              patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
              return;
            }
            await new Promise((r) => window.setTimeout(r, 700));
            const status = await api.getExportStatus(startedJob.jobId);
            patchBatchItem(item.id, { progress: Math.max(5, status.progress) });

            if (status.status === 'completed' && status.exportRecord) {
              activeBatchExportJobIdRef.current = null;
              const refreshed = await api.getProject(working.id).catch(() => working!);
              setProjects((list) => list.map((p) => (p.id === refreshed.id ? refreshed : p)));
              patchBatchItem(item.id, {
                status: 'completed',
                progress: 100,
                project: refreshed,
                exportRecord: status.exportRecord,
              });
              return;
            }
            if (status.status === 'failed') {
              activeBatchExportJobIdRef.current = null;
              throw new Error(status.error || 'FFmpeg MP4 render failed.');
            }
            if (status.status === 'cancelled') {
              activeBatchExportJobIdRef.current = null;
              patchBatchItem(item.id, { status: 'cancelled', progress: 0 });
              return;
            }
          }
        } else {
          patchBatchItem(item.id, { status: 'completed', progress: 100 });
        }
      } catch (err) {
        activeBatchExportJobIdRef.current = null;
        patchBatchItem(item.id, {
          status: 'failed',
          progress: 0,
          error: err instanceof Error ? err.message : 'Batch item processing failed.',
        });
      }
    },
    [authReady, cloudUser, patchBatchItem]
  );

  const handleStartBatch = useCallback(async () => {
    if (isBatchRunning) return;
    batchAbortRef.current = false;
    setIsBatchRunning(true);
    setIsBatchStopping(false);

    const cfgSnapshot = { ...batchConfig };
    const queueIds = batchItemsRef.current
      .filter((i) => i.status === 'queued')
      .map((i) => i.id);

    for (const itemId of queueIds) {
      if (batchAbortRef.current) break;
      const latestItem = batchItemsRef.current.find((i) => i.id === itemId);
      if (!latestItem || latestItem.status !== 'queued') continue;
      await processSingleBatchItem(latestItem, cfgSnapshot, false);
    }

    setIsBatchRunning(false);
    setIsBatchStopping(false);
  }, [isBatchRunning, batchConfig, processSingleBatchItem]);

  const handleStopBatch = useCallback(async () => {
    batchAbortRef.current = true;
    setIsBatchStopping(true);
    if (activeBatchExportJobIdRef.current) {
      await api.cancelExport(activeBatchExportJobIdRef.current).catch(() => undefined);
    }
  }, []);

  const handleRetryBatchItem = useCallback(
    async (itemId: string) => {
      if (isBatchRunning) return;
      const target = batchItemsRef.current.find((i) => i.id === itemId);
      if (!target) return;
      batchAbortRef.current = false;
      setIsBatchRunning(true);
      await processSingleBatchItem(
        { ...target, status: 'queued', progress: 0, error: undefined },
        batchConfig,
        false
      );
      setIsBatchRunning(false);
    },
    [isBatchRunning, batchConfig, processSingleBatchItem]
  );

  const handleRenderSingleBatchItem = useCallback(
    async (itemId: string) => {
      if (isBatchRunning) return;
      const target = batchItemsRef.current.find((i) => i.id === itemId);
      if (!target || !target.project) return;
      batchAbortRef.current = false;
      setIsBatchRunning(true);
      await processSingleBatchItem(target, batchConfig, true);
      setIsBatchRunning(false);
    },
    [isBatchRunning, batchConfig, processSingleBatchItem]
  );

  const totalProjectDuration = useMemo(() => {
    if (!project) return 0;
    return project.clips.reduce(
      (m, c) =>
        Math.max(m, c.timelineStart + (c.sourceEnd - c.sourceStart) / Math.max(0.25, c.speed ?? 1)),
      0
    );
  }, [project]);

  if (isLoading) {
    return (
      <div className="h-screen bg-[#0B0D12] flex items-center justify-center text-slate-300 gap-2 text-sm">
        <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
        <span>{t.loadingStudio}</span>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0B0D12] text-slate-100 overflow-hidden">
      {/* Global 3-Zone Top Bar */}
      <header className="h-12 px-4 border-b border-slate-800/90 bg-[#0F1219] flex items-center justify-between gap-8 shrink-0">
        <button
          type="button"
          onClick={() => setView('projects')}
          className="font-semibold tracking-tight text-sm text-white whitespace-nowrap shrink-0"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {t.brandName}
        </button>

        <nav className="flex items-center gap-6 text-xs font-medium text-slate-400 overflow-x-auto">
          <button
            type="button"
            onClick={() => void handleOpenEditor()}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'editor'
                ? 'text-white border-b-2 border-blue-500 py-3.5'
                : 'hover:text-slate-200 py-3.5'
            }`}
          >
            {t.navEditor}
          </button>
          <button
            type="button"
            onClick={() => setView('projects')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'projects'
                ? 'text-white border-b-2 border-blue-500 py-3.5'
                : 'hover:text-slate-200 py-3.5'
            }`}
          >
            {t.navProjects}
          </button>
          <button
            type="button"
            onClick={() => setView('batch')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'batch'
                ? 'text-white border-b-2 border-blue-500 py-3.5'
                : 'hover:text-slate-200 py-3.5'
            }`}
          >
            {t.navBatch}
          </button>
          <button
            type="button"
            onClick={() => setView('sounds')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'sounds'
                ? 'text-white border-b-2 border-blue-500 py-3.5'
                : 'hover:text-slate-200 py-3.5'
            }`}
          >
            {t.navSoundLib}
          </button>
          <button
            type="button"
            onClick={() => setView('transitions')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              view === 'transitions'
                ? 'text-white border-b-2 border-blue-500 py-3.5'
                : 'hover:text-slate-200 py-3.5'
            }`}
          >
            {t.navTransitionLib}
          </button>
        </nav>

        <div className="shrink-0">
          {view === 'editor' && project ? (
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              disabled={project.clips.length === 0}
              className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white whitespace-nowrap transition-colors"
            >
              {t.btnExportMp4}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleCreateProject()}
              className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white whitespace-nowrap transition-colors cursor-pointer"
            >
              {t.btnNewProject}
            </button>
          )}
        </div>
      </header>

      {/* Error / Configuration Notice */}
      {(errorBanner || !geminiReady) && (
        <div className="px-4 py-2 bg-rose-950/60 border-b border-rose-500/30 text-xs text-rose-200 flex items-center justify-between gap-4 shrink-0">
          <span>
            {errorBanner || t.geminiMissingBanner}
          </span>
          {errorBanner && (
            <button type="button" onClick={() => setErrorBanner(null)} className="text-rose-300 hover:text-white">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* VIEW: PROJECTS HUB */}
      {view === 'projects' && (
        <main className="flex-1 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Cloud Account & Language Switch Bar */}
            <div className="border border-slate-800/90 rounded-xl bg-[#11151E] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
                <div className="text-xs">
                  {cloudUser ? (
                    <span className="text-slate-200">
                      {t.cloudSignedInAs}<strong className="font-semibold text-white">{cloudUser.displayName || cloudUser.email}</strong>
                      {cloudSyncStatus ? ` · ${cloudSyncStatus}` : ''}
                    </span>
                  ) : (
                    <span className="text-slate-400">
                      {t.cloudLocalNotice}
                    </span>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center p-0.5 rounded-md bg-[#0B0D12] border border-slate-800 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setLang('zh')}
                    className={`px-2 py-1 rounded font-medium transition-colors ${
                      lang === 'zh' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    中文
                  </button>
                  <button
                    type="button"
                    onClick={() => setLang('en')}
                    className={`px-2 py-1 rounded font-medium transition-colors ${
                      lang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    EN
                  </button>
                </div>

                {cloudUser ? (
                  <button
                    type="button"
                    onClick={() => signOutCreator()}
                    className="px-3 py-1.5 rounded-md bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{t.signOut}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await signInWithGoogle();
                      } catch (err) {
                        setErrorBanner(err instanceof Error ? err.message : 'Google Sign-In failed.');
                      }
                    }}
                    className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>{t.signInGoogle}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="border border-slate-800/90 rounded-xl bg-[#11151E] p-6 space-y-4">
              <div>
                <h1 className="text-xl font-semibold text-white">{t.createProjectTitle}</h1>
                <p className="text-xs text-slate-400 mt-1">
                  {t.createProjectSub}
                </p>
              </div>
              <form onSubmit={handleCreateProject} className="flex flex-wrap items-end gap-3">
                <label className="flex-1 min-w-[240px] space-y-1">
                  <span className="text-xs text-slate-300">{t.projectNameLabel}</span>
                  <input
                    type="text"
                    value={newProjectName}
                    onChange={(e) => setNewProjectName(e.target.value)}
                    placeholder={t.projectNamePlaceholder}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0D12] border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs text-slate-300">{t.formatLabel}</span>
                  <select
                    value={newProjectRatio}
                    onChange={(e) => setNewProjectRatio(e.target.value as ProjectData['aspectRatio'])}
                    className="px-3 py-2 rounded-lg bg-[#0B0D12] border border-slate-700 text-sm text-white"
                  >
                    <option value="9:16">{t.ratio916}</option>
                    <option value="16:9">{t.ratio169}</option>
                    <option value="1:1">{t.ratio11}</option>
                  </select>
                </label>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-sm font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{t.createProjectBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView('batch')}
                  className="px-4 py-2 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-sm font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Video className="w-4 h-4 text-blue-400" />
                  <span>{t.batchOpenFromProjects}</span>
                </button>
              </form>
            </div>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-200">
                {t.savedProjects} ({projects.length})
              </h2>
              {projects.length === 0 ? (
                <div className="border border-slate-800/80 rounded-xl bg-[#11151E] py-12 text-center text-xs text-slate-500">
                  {t.noProjectsYet}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-xl bg-[#11151E] overflow-hidden">
                  {projects.map((p) => {
                    const dur = p.clips.reduce(
                      (m, c) => Math.max(m, c.timelineStart + (c.sourceEnd - c.sourceStart)),
                      0
                    );
                    return (
                      <div
                        key={p.id}
                        className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-[#151A26]"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white truncate">{p.name}</div>
                          <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                            <span className="font-mono tabular-nums">{p.aspectRatio}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatTimecode(dur)}</span>
                            <span aria-hidden="true">·</span>
                            <span>{p.clips.length} {t.clipsUnit}</span>
                            <span aria-hidden="true">·</span>
                            <span>{t.updatedLabel} {new Date(p.updatedAt).toLocaleDateString()}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const loaded = await api.getProject(p.id);
                              setProject(loaded);
                              setUndoStack([]);
                              setRedoStack([]);
                              setPlayhead(0);
                              setSelection(null);
                              setView('editor');
                            }}
                            className="px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1.5"
                          >
                            <FolderOpen className="w-3.5 h-3.5" />
                            <span>{t.openBtn}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const copy = await api.duplicateProject(p.id);
                              setProjects((list) => [copy, ...list]);
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
                            title={t.duplicateTitle}
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteProject(p.id);
                              if (cloudUser) {
                                await deleteCloudProject(p.id).catch(() => undefined);
                              }
                              setProjects((list) => list.filter((x) => x.id !== p.id));
                              if (project?.id === p.id) setProject(null);
                            }}
                            className="p-1.5 rounded-md text-slate-400 hover:text-rose-400 hover:bg-slate-800"
                            title={t.deleteTitle}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* VIEW: BATCH EDIT WORKSPACE */}
      {view === 'batch' && (
        <BatchEditView
          items={batchItems}
          config={batchConfig}
          isRunning={isBatchRunning}
          isStopping={isBatchStopping}
          onConfigChange={(patch) => setBatchConfig((prev) => ({ ...prev, ...patch }))}
          onAddFiles={handleAddBatchFiles}
          onStartBatch={() => void handleStartBatch()}
          onStopBatch={() => void handleStopBatch()}
          onRetryItem={(itemId) => void handleRetryBatchItem(itemId)}
          onRenderSingleItem={(itemId) => void handleRenderSingleBatchItem(itemId)}
          onRemoveItem={(itemId) =>
            setBatchItems((prev) => prev.filter((item) => item.id !== itemId))
          }
          onClearCompleted={() =>
            setBatchItems((prev) =>
              prev.filter((item) => item.status !== 'completed' && item.status !== 'cancelled')
            )
          }
          onOpenProjectInEditor={async (proj) => {
            const loaded = await api.getProject(proj.id).catch(() => proj);
            setProject(loaded);
            setUndoStack([]);
            setRedoStack([]);
            setPlayhead(0);
            setSelection(null);
            setView('editor');
          }}
        />
      )}

      {/* VIEW: MY SOUND LIBRARY */}
      {view === 'sounds' && (
        <main className="flex-1 overflow-y-auto">
          <SoundLibraryView
            sounds={sounds}
            hasActiveProject={Boolean(project)}
            onSoundsChange={(nextSounds) => {
              if (cloudUser) {
                const nextIds = new Set(nextSounds.map((s) => s.id));
                for (const old of sounds) {
                  if (!nextIds.has(old.id)) void deleteCloudSound(old.id).catch(() => undefined);
                }
                for (const s of nextSounds) {
                  void syncSoundToCloud(s).catch(() => undefined);
                }
              }
              setSounds(nextSounds);
            }}
            onInsertSound={insertSoundAtPlayhead}
          />
        </main>
      )}

      {/* VIEW: MY TRANSITION LIBRARY */}
      {view === 'transitions' && (
        <main className="flex-1 overflow-y-auto">
          <TransitionLibraryView
            transitions={transitions}
            hasActiveProject={Boolean(project)}
            onTransitionsChange={(nextTransitions) => {
              if (cloudUser) {
                const nextIds = new Set(nextTransitions.map((t) => t.id));
                for (const old of transitions) {
                  if (!nextIds.has(old.id) && old.kind === 'video_asset') {
                    void deleteCloudTransition(old.id).catch(() => undefined);
                  }
                }
                for (const t of nextTransitions) {
                  void syncTransitionToCloud(t).catch(() => undefined);
                }
              }
              setTransitions(nextTransitions);
            }}
            onApplyAtPlayhead={applyTransitionAtPlayhead}
            onApplyToAllCuts={applyTransitionToAllCuts}
          />
        </main>
      )}

      {/* VIEW: MAIN VIDEO EDITOR WORKSPACE */}
      {view === 'editor' && project && (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Secondary Editor Toolbar */}
          <div className="h-11 px-4 border-b border-slate-800/80 bg-[#131722] flex items-center justify-between gap-4 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <input
                type="text"
                value={project.name}
                onChange={(e) => mutateProject((p) => ({ ...p, name: e.target.value }), false)}
                onBlur={handleManualSave}
                className="bg-transparent border border-transparent hover:border-slate-700 focus:border-blue-500 focus:bg-[#0B0D12] rounded px-2 py-1 text-xs font-semibold text-white truncate max-w-[220px] focus:outline-none"
              />

              {/* AI Quick Edit vs Pro Edit Mode Switch (shares exact same ProjectData) */}
              <div className="flex items-center p-0.5 rounded-md bg-[#0B0D12] border border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setEditorMode('quick');
                    setLeftTab('quick');
                  }}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    editorMode === 'quick'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.modeQuickEdit}
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode('pro')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                    editorMode === 'pro'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.modeProEdit}
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center p-0.5 rounded-md bg-[#0B0D12] border border-slate-800 text-[11px]">
                <button
                  type="button"
                  onClick={() => setLang('zh')}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    lang === 'zh' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  中文
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2 py-0.5 rounded font-medium transition-colors ${
                    lang === 'en' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  EN
                </button>
              </div>

              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30"
                title={t.undoTitle}
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 disabled:opacity-30"
                title={t.redoTitle}
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleManualSave}
                disabled={isSaving}
                className="px-3 py-1 rounded-md bg-[#1B2130] hover:bg-[#242C40] border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5 text-blue-400" />
                <span>{isSaving ? t.savingBtn : t.saveBtn}</span>
              </button>

              {lastSavedAt && (
                <span className="hidden lg:inline text-[11px] font-mono tabular-nums text-slate-500">
                  {t.savedAtPrefix} {lastSavedAt}
                </span>
              )}
            </div>
          </div>

          {/* 3-Column Upper Workspace */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-[260px_1fr_240px] lg:grid-cols-[310px_1fr_290px] min-h-0 max-md:overflow-y-auto md:overflow-hidden">
            {/* Left Tool Sidebar */}
            <aside className="flex flex-col bg-[#11151E] border-r border-slate-800/90 min-h-0 overflow-hidden">
              <div className="grid grid-cols-6 border-b border-slate-800/80 bg-[#0E1118] text-[10px]">
                {[
                  { id: 'media', label: t.tabMedia, icon: Video },
                  { id: 'silence', label: t.tabSilence, icon: Scissors },
                  { id: 'quick', label: t.tabQuick, icon: Wand2 },
                  { id: 'subtitles', label: t.tabSubs, icon: Subtitles },
                  { id: 'look', label: t.tabLook, icon: Palette },
                  { id: 'ai_assets', label: t.tabAssets, icon: Sparkles },
                ].map((tab) => {
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLeftTab(tab.id as LeftTab)}
                      className={`py-2 flex flex-col items-center gap-0.5 font-medium border-b-2 transition-colors ${
                        leftTab === tab.id
                          ? 'border-blue-500 text-white bg-[#141925]'
                          : 'border-transparent text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span className="truncate max-w-full px-0.5">{tab.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 min-h-0 overflow-hidden">
                {/* TAB 1: MEDIA & OVERLAYS */}
                {leftTab === 'media' && (
                  <div className="h-full overflow-y-auto p-3.5 space-y-4">
                    <div className="space-y-2">
                      <input
                        ref={mainFileInputRef}
                        type="file"
                        multiple
                        accept="video/*"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadMedia(e.target.files, 'main');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => mainFileInputRef.current?.click()}
                        disabled={uploadProgress !== null}
                        className="w-full py-2.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white flex items-center justify-center gap-2"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t.uploadTalkingVideo}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowTeleprompterModal(true)}
                        disabled={uploadProgress !== null}
                        className="w-full py-2 px-3 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-blue-500/40 text-xs font-medium text-blue-200 flex items-center justify-center gap-2"
                      >
                        <Camera className="w-3.5 h-3.5 text-blue-400" />
                        <span>{t.teleprompterTitle}</span>
                      </button>

                      <input
                        ref={overlayFileInputRef}
                        type="file"
                        multiple
                        accept="image/*,video/*"
                        className="hidden"
                        onChange={(e) => {
                          handleUploadMedia(e.target.files, 'overlay');
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => overlayFileInputRef.current?.click()}
                        disabled={uploadProgress !== null}
                        className="w-full py-2 px-3 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-2"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-amber-400" />
                        <span>{t.insertOverlayMedia}</span>
                      </button>

                      {uploadProgress !== null && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-blue-300">
                            <span>{t.uploadingProcessing}</span>
                            <span className="font-mono tabular-nums">{uploadProgress}%</span>
                          </div>
                          <div className="h-1.5 bg-[#0B0D12] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-500 transition-all"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <div className="text-xs font-semibold text-slate-300">
                        {t.projectMediaCount} ({project.assets.length})
                      </div>
                      {project.assets.length === 0 ? (
                        <p className="text-[11px] text-slate-500 py-4 text-center">
                          {t.noMediaYet}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {project.assets.map((asset) => (
                            <div
                              key={asset.id}
                              className="p-2 rounded-lg border border-slate-800 bg-[#141824] space-y-2"
                            >
                              <div className="flex items-center gap-2.5">
                                {asset.thumbnailUrl ? (
                                  <img
                                    src={asset.thumbnailUrl}
                                    alt={asset.originalName}
                                    className="w-12 h-9 rounded object-cover bg-black shrink-0"
                                    referrerPolicy="no-referrer"
                                  />
                                ) : (
                                  <div className="w-12 h-9 rounded bg-[#0B0D12] flex items-center justify-center shrink-0">
                                    <Film className="w-4 h-4 text-slate-500" />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="text-xs font-medium text-slate-200 truncate">
                                    {asset.originalName}
                                  </div>
                                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                    {asset.mediaType} · {asset.duration.toFixed(1)}s · {formatBytes(asset.sizeBytes)}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {asset.mediaType === 'video' && (
                                  <button
                                    type="button"
                                    onClick={() => addVideoAssetToTimeline(asset)}
                                    className="flex-1 py-1 rounded bg-[#1E2638] hover:bg-blue-600/30 border border-slate-700 text-[11px] font-medium text-slate-200"
                                  >
                                    {t.addToMainTrack}
                                  </button>
                                )}
                                {(asset.mediaType === 'image' || asset.mediaType === 'video') && (
                                  <button
                                    type="button"
                                    onClick={() => addOverlayAssetToTimeline(asset)}
                                    className="flex-1 py-1 rounded bg-[#1E2638] hover:bg-amber-600/25 border border-slate-700 text-[11px] font-medium text-slate-200"
                                  >
                                    {t.addAsOverlay}
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-800/80 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setView('sounds')}
                        className="py-2 px-2 rounded-md bg-[#151A26] hover:bg-[#1D2434] border border-slate-800 text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                      >
                        <Music className="w-3.5 h-3.5 text-cyan-400" />
                        <span>{t.openSoundLib}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setView('transitions')}
                        className="py-2 px-2 rounded-md bg-[#151A26] hover:bg-[#1D2434] border border-slate-800 text-[11px] font-medium text-slate-200 flex items-center justify-center gap-1.5"
                      >
                        <Layers className="w-3.5 h-3.5 text-indigo-400" />
                        <span>{t.openTransitionLib}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* TAB 2: SMART SILENCE & FILIPINO SPEECH */}
                {leftTab === 'silence' && (
                  <SmartSilencePanel
                    project={project}
                    isTranscribing={isTranscribing}
                    isDetectingSilence={isDetectingSilence}
                    selectedCutId={selection?.kind === 'cut' ? selection.id : null}
                    onAnalyzeSpeech={handleAnalyzeSpeech}
                    onDetectSilence={handleDetectSilence}
                    onSettingsChange={(nextSettings) =>
                      mutateProject((p) => ({ ...p, silenceSettings: nextSettings }), false)
                    }
                    onToggleCutApproved={(cutId) =>
                      mutateProject((p) => ({
                        ...p,
                        detectedCuts: p.detectedCuts.map((c) =>
                          c.id === cutId ? { ...c, approved: !c.approved } : c
                        ),
                      }))
                    }
                    onPreviewCut={handlePreviewCut}
                    onApplyApprovedCuts={handleApplyApprovedCuts}
                    onRestoreOriginal={handleRestoreOriginal}
                    onOpenBreathCutModal={() => setShowBreathCutModal(true)}
                  />
                )}

                {/* TAB 3: AI QUICK EDIT WORKFLOW */}
                {leftTab === 'quick' && (
                  <div className="h-full overflow-y-auto p-3.5 space-y-4">
                    <div>
                      <h3 className="text-xs font-semibold text-white">{t.quickEditTitle}</h3>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {t.quickEditDesc}
                      </p>
                    </div>

                    <div className="space-y-2">
                      {QUICK_EDIT_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => setQuickEditPresetId(preset.id)}
                          className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                            quickEditPresetId === preset.id
                              ? 'bg-blue-600/20 border-blue-500 text-white'
                              : 'bg-[#141824] border-slate-800 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="text-xs font-semibold">{t[preset.labelKey]}</div>
                          <p className="text-[11px] text-slate-400 mt-0.5">{t[preset.descriptionKey]}</p>
                        </button>
                      ))}
                    </div>

                    <label className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-[#141824] border border-slate-800 cursor-pointer">
                      <span className="text-slate-200">{t.autoApplyCutsZooms}</span>
                      <input
                        type="checkbox"
                        checked={quickAutoApprove}
                        onChange={(e) => setQuickAutoApprove(e.target.checked)}
                        className="accent-blue-600"
                      />
                    </label>

                    <button
                      type="button"
                      onClick={handleRunQuickEdit}
                      disabled={project.clips.length === 0 || isQuickEditing}
                      className="w-full py-2.5 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white flex items-center justify-center gap-2"
                    >
                      {isQuickEditing ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>{t.runningQuickEdit}</span>
                        </>
                      ) : (
                        <>
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>{t.runQuickEditBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* TAB 4: SUBTITLES */}
                {leftTab === 'subtitles' && (
                  <div className="h-full overflow-y-auto p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleAnalyzeSpeech}
                        disabled={project.clips.length === 0 || isTranscribing}
                        className="flex-1 py-1.5 px-2.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white flex items-center justify-center gap-1.5"
                      >
                        {isTranscribing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>{t.generateSubtitles}</span>
                      </button>

                      <input
                        ref={srtInputRef}
                        type="file"
                        accept=".srt,text/plain"
                        className="hidden"
                        onChange={(e) => {
                          handleImportSrt(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => srtInputRef.current?.click()}
                        className="px-2.5 py-1.5 rounded-md bg-[#1A202E] border border-slate-700 text-[11px] font-medium text-slate-200"
                        title={t.importSrt}
                      >
                        {t.importSrt}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadSrt}
                        disabled={project.subtitles.length === 0}
                        className="p-1.5 rounded-md bg-[#1A202E] border border-slate-700 disabled:opacity-40 text-slate-200"
                        title={t.exportSrt}
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2">
                      {project.subtitles.map((sub) => (
                        <div
                          key={sub.id}
                          onClick={() => {
                            setSelection({ kind: 'subtitle', id: sub.id });
                            setPlayhead(sub.start);
                          }}
                          className={`p-2 rounded-md border space-y-1 cursor-pointer ${
                            selection?.kind === 'subtitle' && selection.id === sub.id
                              ? 'bg-[#1B2233] border-blue-500'
                              : 'bg-[#141824] border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                            <span>
                              {formatTimecode(sub.start)} → {formatTimecode(sub.end)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="text-blue-300">{sub.language}</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteSentenceAndCutVideo(sub);
                                }}
                                title={t.textEditDeleteCutTitle}
                                className="px-1.5 py-0.5 rounded bg-rose-950/60 hover:bg-rose-800/70 border border-rose-500/40 text-[10px] text-rose-200 flex items-center gap-0.5"
                              >
                                <Scissors className="w-2.5 h-2.5" />
                                <span>{t.textEditCutBtn}</span>
                              </button>
                            </div>
                          </div>
                          <input
                            type="text"
                            value={sub.text}
                            onChange={(e) =>
                              mutateProject(
                                (p) => ({
                                  ...p,
                                  subtitles: p.subtitles.map((s) =>
                                    s.id === sub.id ? { ...s, text: e.target.value } : s
                                  ),
                                }),
                                false
                              )
                            }
                            className="w-full bg-transparent text-xs text-slate-100 focus:outline-none focus:bg-[#0B0D12] rounded px-1 py-0.5"
                          />
                        </div>
                      ))}
                      {project.subtitles.length === 0 && (
                        <p className="text-[11px] text-slate-500 py-6 text-center">
                          {t.noSubtitlesYet}
                        </p>
                      )}
                    </div>

                    {/* AI Viral Social Copy Generator */}
                    <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                      <button
                        type="button"
                        onClick={handleGenerateSocialCopy}
                        disabled={isGeneratingSocialCopy || project.clips.length === 0}
                        className="w-full py-2 px-3 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-blue-500/40 disabled:opacity-40 text-xs font-medium text-blue-200 flex items-center justify-center gap-1.5"
                      >
                        {isGeneratingSocialCopy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5 text-blue-400" />
                        )}
                        <span>{isGeneratingSocialCopy ? t.aiCopyGenerating : t.aiCopyBtn}</span>
                      </button>

                      {project.socialCopy && (
                        <div className="p-2.5 rounded-lg bg-[#141824] border border-slate-800 space-y-2.5 text-[11px]">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-amber-300">{t.aiHooksTitle}</span>
                            <button
                              type="button"
                              onClick={() => {
                                setPlayhead(project.socialCopy!.bestHookTimeSec);
                                setIsPlaying(true);
                              }}
                              className="text-[10px] text-blue-300 hover:underline font-mono tabular-nums"
                            >
                              {t.jumpToHookBtn} ({project.socialCopy.bestHookTimeSec.toFixed(1)}s)
                            </button>
                          </div>
                          <ul className="space-y-1 text-slate-200">
                            {project.socialCopy.hooks.map((h, i) => (
                              <li key={i} className="leading-snug">
                                • {h}
                              </li>
                            ))}
                          </ul>
                          <div>
                            <div className="font-semibold text-slate-300 mb-1">{t.aiTitlesTitle}</div>
                            <ul className="space-y-1 text-slate-300">
                              {project.socialCopy.titles.map((title, i) => (
                                <li key={i}>• {title}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <div className="font-semibold text-slate-300 mb-1">{t.aiHashtagsTitle}</div>
                            <div className="text-blue-300 leading-relaxed">
                              {project.socialCopy.hashtags.join(' ')}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 5: COLOR GRADING, BEAUTY & FLOATING TEXT */}
                {leftTab === 'look' && (
                  <div className="h-full overflow-y-auto p-3.5 space-y-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                          <Palette className="w-3.5 h-3.5 text-pink-400" />
                          <span>{t.colorGradeTitle}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => applyColorPreset('none')}
                          className="text-[11px] text-slate-400 hover:text-white"
                        >
                          {t.resetColorBtn}
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'none', label: t.filterNone },
                            { id: 'bright', label: t.filterBright },
                            { id: 'warm', label: t.filterWarm },
                            { id: 'cool', label: t.filterCool },
                            { id: 'cinematic', label: t.filterCinematic },
                            { id: 'beauty', label: t.filterBeauty },
                          ] as Array<{ id: ColorFilterPreset; label: string }>
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => applyColorPreset(p.id)}
                            className={`py-1.5 px-2 rounded text-[11px] font-medium border truncate ${
                              (project.colorGrade?.preset ?? 'none') === p.id
                                ? 'bg-blue-600 border-blue-500 text-white'
                                : 'bg-[#141824] border-slate-800 text-slate-300 hover:border-slate-600'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="space-y-2 p-2.5 rounded-lg bg-[#141824] border border-slate-800 text-[11px]">
                        {[
                          {
                            label: t.brightnessLabel,
                            val: project.colorGrade?.brightness ?? 0,
                            min: -0.3,
                            max: 0.3,
                            step: 0.02,
                            fmt: (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}`,
                            onChange: (v: number) => updateColorGrade({ brightness: v }),
                          },
                          {
                            label: t.contrastLabel,
                            val: project.colorGrade?.contrast ?? 1,
                            min: 0.7,
                            max: 1.5,
                            step: 0.02,
                            fmt: (v: number) => `${Math.round(v * 100)}%`,
                            onChange: (v: number) => updateColorGrade({ contrast: v }),
                          },
                          {
                            label: t.saturationLabel,
                            val: project.colorGrade?.saturation ?? 1,
                            min: 0.5,
                            max: 1.8,
                            step: 0.02,
                            fmt: (v: number) => `${Math.round(v * 100)}%`,
                            onChange: (v: number) => updateColorGrade({ saturation: v }),
                          },
                          {
                            label: t.warmthLabel,
                            val: project.colorGrade?.warmth ?? 0,
                            min: -0.5,
                            max: 0.5,
                            step: 0.02,
                            fmt: (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}`,
                            onChange: (v: number) => updateColorGrade({ warmth: v }),
                          },
                          {
                            label: t.skinSmoothLabel,
                            val: project.colorGrade?.skinSmooth ?? 0,
                            min: 0,
                            max: 1,
                            step: 0.05,
                            fmt: (v: number) => `${Math.round(v * 100)}%`,
                            onChange: (v: number) => updateColorGrade({ skinSmooth: v }),
                          },
                          {
                            label: t.sharpenLabel,
                            val: project.colorGrade?.sharpen ?? 0,
                            min: 0,
                            max: 1,
                            step: 0.05,
                            fmt: (v: number) => `${Math.round(v * 100)}%`,
                            onChange: (v: number) => updateColorGrade({ sharpen: v }),
                          },
                          {
                            label: t.reframeXLabel,
                            val: project.colorGrade?.reframeX ?? 0,
                            min: -50,
                            max: 50,
                            step: 1,
                            fmt: (v: number) => `${v > 0 ? '+' : ''}${v}%`,
                            onChange: (v: number) => updateColorGrade({ reframeX: v }),
                          },
                        ].map((s) => (
                          <div key={s.label} className="space-y-0.5">
                            <div className="flex justify-between">
                              <span className="text-slate-300">{s.label}</span>
                              <span className="font-mono tabular-nums text-slate-200">
                                {s.fmt(s.val)}
                              </span>
                            </div>
                            <input
                              type="range"
                              min={s.min}
                              max={s.max}
                              step={s.step}
                              value={s.val}
                              onChange={(e) => s.onChange(Number(e.target.value))}
                              className="w-full accent-blue-500"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Floating Text & Viral Sticker Presets */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
                      <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                        <Type className="w-3.5 h-3.5 text-pink-400" />
                        <span>{t.addTextStickerTitle}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => addTextOverlayItem()}
                        className="w-full py-2 px-3 rounded-lg bg-pink-600/25 hover:bg-pink-600/40 border border-pink-500/40 text-xs font-medium text-pink-100"
                      >
                        {t.addCustomTextBtn}
                      </button>
                      <div className="grid grid-cols-2 gap-1.5">
                        {['BUDOL ALERT!', 'LINK IN BIO', 'LEGIT 100%', '🔥 MUST TRY'].map((txt) => (
                          <button
                            key={txt}
                            type="button"
                            onClick={() => addTextOverlayItem(txt)}
                            className="py-1.5 px-2 rounded bg-[#141824] hover:bg-[#1D2434] border border-slate-800 text-[11px] font-semibold text-slate-200 truncate"
                          >
                            {txt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* TAB 6: VOICE ENHANCE, BGM & AI ASSET MATCHING */}
                {leftTab === 'ai_assets' && (
                  <div className="h-full overflow-y-auto p-3.5 space-y-4">
                    {/* Voice Denoise & Clarity */}
                    <div className="p-2.5 rounded-lg bg-[#141824] border border-slate-800 space-y-2 text-xs">
                      <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-blue-400" />
                        <span>{t.voiceEnhanceTitle}</span>
                      </div>
                      <label className="flex items-center justify-between text-[11px] cursor-pointer">
                        <span className="text-slate-300">{t.voiceDenoiseLabel}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(project.audioEnhance?.denoiseEnabled)}
                          onChange={(e) =>
                            updateAudioEnhance({ denoiseEnabled: e.target.checked })
                          }
                          className="accent-blue-600"
                        />
                      </label>
                      {project.audioEnhance?.denoiseEnabled && (
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px]">
                            <span className="text-slate-400">{t.denoiseStrengthLabel}</span>
                            <span className="font-mono tabular-nums text-slate-200">
                              {Math.round((project.audioEnhance.denoiseStrength ?? 0.55) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.2}
                            max={1}
                            step={0.05}
                            value={project.audioEnhance.denoiseStrength ?? 0.55}
                            onChange={(e) =>
                              updateAudioEnhance({ denoiseStrength: Number(e.target.value) })
                            }
                            className="w-full accent-blue-500"
                          />
                        </div>
                      )}
                      <label className="flex items-center justify-between text-[11px] cursor-pointer">
                        <span className="text-slate-300">{t.voiceClarityLabel}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(project.audioEnhance?.voiceClarity)}
                          onChange={(e) => updateAudioEnhance({ voiceClarity: e.target.checked })}
                          className="accent-blue-600"
                        />
                      </label>
                    </div>

                    {/* BGM Track & Auto-Ducking */}
                    <div className="p-2.5 rounded-lg bg-[#141824] border border-slate-800 space-y-2.5 text-xs">
                      <div className="font-semibold text-slate-100 flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t.bgmTrackTitle}</span>
                      </div>
                      <input
                        ref={bgmFileInputRef}
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={(e) => {
                          void handleUploadBgm(e.target.files);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => bgmFileInputRef.current?.click()}
                        className="w-full py-1.5 px-2.5 rounded bg-[#1B2233] hover:bg-[#232D42] border border-slate-700 text-[11px] font-medium text-slate-100"
                      >
                        {t.uploadBgmBtn}
                      </button>
                      {sounds.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            const s = sounds.find((item) => item.id === e.target.value);
                            if (!s) return;
                            mutateProject((prev) => ({
                              ...prev,
                              bgmTrack: {
                                assetId: s.id,
                                name: s.name,
                                url: s.url,
                                volume: 0.35,
                                loop: true,
                                fadeIn: 0.8,
                                fadeOut: 1.2,
                                duckingEnabled: true,
                                duckingAmount: 0.65,
                              },
                            }));
                          }}
                          className="w-full px-2 py-1.5 rounded bg-[#0B0D12] border border-slate-700 text-[11px] text-slate-300"
                        >
                          <option value="">{t.useSoundAsBgmBtn}</option>
                          {sounds.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.duration.toFixed(1)}s)
                            </option>
                          ))}
                        </select>
                      )}

                      {project.bgmTrack && (
                        <div className="pt-2 border-t border-slate-800/70 space-y-2 text-[11px]">
                          <div className="flex items-center justify-between text-emerald-300 font-medium">
                            <span className="truncate">{project.bgmTrack.name}</span>
                            <button
                              type="button"
                              onClick={() =>
                                mutateProject((p) => ({ ...p, bgmTrack: null }), true)
                              }
                              className="text-rose-400 hover:text-rose-300 shrink-0 ml-2"
                            >
                              {t.removeBgmBtn}
                            </button>
                          </div>
                          <div className="space-y-0.5">
                            <div className="flex justify-between">
                              <span className="text-slate-400">{t.bgmVolumeLabel}</span>
                              <span className="font-mono tabular-nums">
                                {Math.round(project.bgmTrack.volume * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.05}
                              max={1}
                              step={0.05}
                              value={project.bgmTrack.volume}
                              onChange={(e) =>
                                mutateProject(
                                  (p) =>
                                    p.bgmTrack
                                      ? {
                                          ...p,
                                          bgmTrack: {
                                            ...p.bgmTrack,
                                            volume: Number(e.target.value),
                                          },
                                        }
                                      : p,
                                  false
                                )
                              }
                              className="w-full accent-emerald-500"
                            />
                          </div>
                          <label className="flex items-center justify-between cursor-pointer">
                            <span className="text-slate-300">{t.bgmDuckingLabel}</span>
                            <input
                              type="checkbox"
                              checked={project.bgmTrack.duckingEnabled}
                              onChange={(e) =>
                                mutateProject(
                                  (p) =>
                                    p.bgmTrack
                                      ? {
                                          ...p,
                                          bgmTrack: {
                                            ...p.bgmTrack,
                                            duckingEnabled: e.target.checked,
                                          },
                                        }
                                      : p,
                                  true
                                )
                              }
                              className="accent-emerald-500"
                            />
                          </label>
                          {project.bgmTrack.duckingEnabled && (
                            <div className="space-y-0.5">
                              <div className="flex justify-between">
                                <span className="text-slate-400">{t.bgmDuckAmountLabel}</span>
                                <span className="font-mono tabular-nums">
                                  {Math.round(project.bgmTrack.duckingAmount * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.2}
                                max={0.9}
                                step={0.05}
                                value={project.bgmTrack.duckingAmount}
                                onChange={(e) =>
                                  mutateProject(
                                    (p) =>
                                      p.bgmTrack
                                        ? {
                                            ...p,
                                            bgmTrack: {
                                              ...p.bgmTrack,
                                              duckingAmount: Number(e.target.value),
                                            },
                                          }
                                        : p,
                                    false
                                  )
                                }
                                className="w-full accent-emerald-500"
                              />
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2">
                      <span className="text-xs font-semibold text-slate-200">
                        {t.aiPlacementMode}
                      </span>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0B0D12] border border-slate-800">
                        {[
                          { id: 'auto_add', label: t.modeAutoAdd },
                          { id: 'suggest_only', label: t.modeSuggest },
                          { id: 'manual', label: t.modeManual },
                        ].map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              mutateProject((p) => ({
                                ...p,
                                recommendMode: m.id as AssetRecommendMode,
                              }))
                            }
                            className={`py-1 rounded text-[11px] font-medium transition-colors ${
                              project.recommendMode === m.id
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>

                      {project.recommendMode !== 'manual' && (
                        <button
                          type="button"
                          onClick={handleRecommendAssets}
                          disabled={isRecommendingAssets || project.clips.length === 0}
                          className="w-full py-2 px-3 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white flex items-center justify-center gap-2"
                        >
                          {isRecommendingAssets ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>{t.matchingAssets}</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>{t.matchSoundsTransitions}</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {/* Sound Recommendations */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-200">
                          {t.aiSoundMatches} ({project.soundRecommendations.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setView('sounds')}
                          className="text-[11px] text-blue-400 hover:text-blue-300"
                        >
                          {t.openLibraryLink}
                        </button>
                      </div>
                      {sounds.length === 0 && (
                        <p className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-500/30 rounded p-2">
                          {t.uploadSoundFirstTip}
                        </p>
                      )}
                      {project.soundRecommendations.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-2.5 rounded-lg border border-slate-800 bg-[#141824] space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-100 truncate">
                              {rec.soundName}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-cyan-300">
                              @{formatTimecode(rec.timelineTime)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{rec.reason}</p>
                          <div className="flex items-center justify-between pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                const a = new Audio(rec.soundUrl);
                                a.volume = Math.min(1, rec.volume);
                                a.play().catch(() => undefined);
                              }}
                              className="text-[11px] text-blue-300 hover:text-blue-200"
                            >
                              {t.previewVolume} ({Math.round(rec.volume * 100)}%)
                            </button>
                            {rec.status === 'pending' ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleAcceptSoundRec(rec)}
                                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-[11px] text-white flex items-center gap-1"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>{t.addBtn}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    mutateProject((p) => ({
                                      ...p,
                                      soundRecommendations: p.soundRecommendations.map((r) =>
                                        r.id === rec.id ? { ...r, status: 'rejected' } : r
                                      ),
                                    }))
                                  }
                                  className="px-2 py-0.5 rounded bg-[#1A202E] text-[11px] text-slate-400 hover:text-white"
                                >
                                  {t.rejectBtn}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {rec.status === 'accepted'
                                  ? t.statusAccepted
                                  : rec.status === 'rejected'
                                    ? t.statusRejected
                                    : t.statusPending}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Transition Recommendations */}
                    <div className="space-y-2 pt-2 border-t border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-200">
                          {t.aiTransitionMatches} ({project.transitionRecommendations.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setView('transitions')}
                          className="text-[11px] text-blue-400 hover:text-blue-300"
                        >
                          {t.openLibraryLink}
                        </button>
                      </div>
                      {project.transitionRecommendations.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-2.5 rounded-lg border border-slate-800 bg-[#141824] space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-100 truncate">
                              {rec.transitionName}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-indigo-300">
                              @{formatTimecode(rec.timelineTime)}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-400">{rec.reason}</p>
                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            {rec.status === 'pending' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleAcceptTransitionRec(rec)}
                                  className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-[11px] text-white"
                                >
                                  {t.applyBtn}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    mutateProject((p) => ({
                                      ...p,
                                      transitionRecommendations: p.transitionRecommendations.map(
                                        (r) => (r.id === rec.id ? { ...r, status: 'rejected' } : r)
                                      ),
                                    }))
                                  }
                                  className="px-2 py-0.5 rounded bg-[#1A202E] text-[11px] text-slate-400"
                                >
                                  {t.rejectBtn}
                                </button>
                              </>
                            ) : (
                              <span className="text-[11px] text-slate-400">
                                {rec.status === 'accepted'
                                  ? t.statusAccepted
                                  : rec.status === 'rejected'
                                    ? t.statusRejected
                                    : t.statusPending}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </aside>

            {/* Center Video Preview */}
            <main className="min-h-0 overflow-hidden">
              <VideoPreview
                project={project}
                playhead={playhead}
                isPlaying={isPlaying}
                previewCutRange={previewCutRange}
                onPlayheadChange={setPlayhead}
                onTogglePlay={(val) => setIsPlaying((p) => (val !== undefined ? val : !p))}
                onClearCutPreview={() => setPreviewCutRange(null)}
                onAspectRatioChange={(ratio) =>
                  mutateProject((p) => ({ ...p, aspectRatio: ratio }))
                }
              />
            </main>

            {/* Right Properties Inspector */}
            <aside className="min-h-0 overflow-hidden">
              <PropertiesPanel
                project={project}
                playhead={playhead}
                selection={selection}
                onUpdateClip={(clipId, patch, commit) =>
                  mutateProject(
                    (p) => ({
                      ...p,
                      clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
                    }),
                    Boolean(commit)
                  )
                }
                onUpdateOverlay={(id, patch, commit) =>
                  mutateProject(
                    (p) => ({
                      ...p,
                      overlayItems: (p.overlayItems ?? []).map((o) =>
                        o.id === id ? { ...o, ...patch } : o
                      ),
                    }),
                    Boolean(commit)
                  )
                }
                onUpdateTextOverlay={(id, patch, commit) =>
                  mutateProject(
                    (p) => ({
                      ...p,
                      textOverlays: (p.textOverlays ?? []).map((x) =>
                        x.id === id ? { ...x, ...patch } : x
                      ),
                    }),
                    Boolean(commit)
                  )
                }
                onUpdateSoundItem={(id, patch, commit) =>
                  mutateProject(
                    (p) => ({
                      ...p,
                      soundItems: (p.soundItems ?? []).map((s) =>
                        s.id === id ? { ...s, ...patch } : s
                      ),
                    }),
                    Boolean(commit)
                  )
                }
                onUpdateTransitionItem={(id, patch) =>
                  mutateProject((p) => ({
                    ...p,
                    transitionItems: (p.transitionItems ?? []).map((t) =>
                      t.id === id ? { ...t, ...patch } : t
                    ),
                  }))
                }
                onApplyTransitionToAllCuts={(tr) =>
                  applyTransitionToAllCuts({
                    id: tr.transitionId,
                    name: tr.name,
                    kind: tr.kind,
                    xfadeName: tr.xfadeName,
                    assetUrl: tr.assetUrl,
                    duration: tr.duration,
                  })
                }
                onUpdateSubtitle={(id, patch) =>
                  mutateProject((p) => ({
                    ...p,
                    subtitles: p.subtitles.map((s) => (s.id === id ? { ...s, ...patch } : s)),
                  }))
                }
                onUpdateSubtitleStyle={(patch) =>
                  mutateProject((p) => ({
                    ...p,
                    subtitleStyle: { ...p.subtitleStyle, ...patch },
                  }))
                }
                onUpdateCut={(id, patch) =>
                  mutateProject((p) => ({
                    ...p,
                    detectedCuts: p.detectedCuts.map((c) => (c.id === id ? { ...c, ...patch } : c)),
                  }))
                }
                onPreviewCut={handlePreviewCut}
                onDeleteSelected={handleDeleteSelected}
              />
            </aside>
          </div>

          {/* Bottom Multi-Track Timeline */}
          <div className="h-[295px] shrink-0">
            <TimelinePanel
              project={project}
              playhead={playhead}
              selection={selection}
              onSelect={setSelection}
              onPlayheadChange={setPlayhead}
              onUpdateClip={(clipId, patch, commit) =>
                mutateProject(
                  (p) => ({
                    ...p,
                    clips: p.clips.map((c) => (c.id === clipId ? { ...c, ...patch } : c)),
                  }),
                  Boolean(commit)
                )
              }
              onUpdateOverlay={(id, patch, commit) =>
                mutateProject(
                  (p) => ({
                    ...p,
                    overlayItems: (p.overlayItems ?? []).map((o) =>
                      o.id === id ? { ...o, ...patch } : o
                    ),
                  }),
                  Boolean(commit)
                )
              }
              onUpdateTextOverlay={(id, patch, commit) =>
                mutateProject(
                  (p) => ({
                    ...p,
                    textOverlays: (p.textOverlays ?? []).map((x) =>
                      x.id === id ? { ...x, ...patch } : x
                    ),
                  }),
                  Boolean(commit)
                )
              }
              onUpdateSoundItem={(id, patch, commit) =>
                mutateProject(
                  (p) => ({
                    ...p,
                    soundItems: (p.soundItems ?? []).map((s) =>
                      s.id === id ? { ...s, ...patch } : s
                    ),
                  }),
                  Boolean(commit)
                )
              }
              onRemoveBgm={() => mutateProject((p) => ({ ...p, bgmTrack: null }), true)}
              onOpenBreathCutModal={() => setShowBreathCutModal(true)}
              onSplitAtPlayhead={handleSplitAtPlayhead}
              onDeleteSelected={handleDeleteSelected}
            />
          </div>
        </div>
      )}

      {/* Export Modal */}
      {showExportModal && project && (
        <ExportModal
          project={project}
          onClose={() => setShowExportModal(false)}
          onExportCompleted={(updated) => {
            setProject(updated);
            setProjects((list) => list.map((p) => (p.id === updated.id ? updated : p)));
          }}
        />
      )}

      {/* Teleprompter Talking Recorder Modal */}
      {showTeleprompterModal && project && (
        <TeleprompterModal
          onClose={() => setShowTeleprompterModal(false)}
          onSaveRecording={async (file) => {
            setUploadProgress(10);
            try {
              const res = await api.uploadMedia(project.id, file, 'main', (pct) =>
                setUploadProgress(pct)
              );
              setProject(res.project);
              setProjects((list) => list.map((p) => (p.id === res.project.id ? res.project : p)));
              setShowTeleprompterModal(false);
            } finally {
              setUploadProgress(null);
            }
          }}
        />
      )}

      {/* Breath & Pause Cut Settings Modal */}
      {showBreathCutModal && project && (
        <BreathCutModal
          settings={project.silenceSettings}
          detectedCuts={project.detectedCuts}
          hasVideo={project.assets.some((a) => a.mediaType === 'video' && a.hasAudio)}
          isAnalyzing={isDetectingSilence}
          onSettingsChange={(nextSettings) =>
            mutateProject((p) => ({ ...p, silenceSettings: nextSettings }), false)
          }
          onReAnalyze={async (nextSettings) => {
            await handleDetectSilence(nextSettings);
          }}
          onOneClickApply={handleOneClickBreathCut}
          onClose={() => setShowBreathCutModal(false)}
        />
      )}
    </div>
  );
}
