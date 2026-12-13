export type AspectRatio = '9:16' | '16:9' | '1:1';
export type ExportResolution = '720p' | '1080p';
export type ExportFps = 30 | 60;
export type ExportPreset = 'tiktok' | 'reels' | 'shorts' | 'custom';

export type SilenceMode = 'gentle' | 'standard' | 'aggressive';

export type PauseClassification =
  | 'dead_silence'
  | 'natural_breath'
  | 'thinking_pause'
  | 'sentence_end'
  | 'filler_word'
  | 'repeated_speech';

export type SpeechLanguage =
  | 'Tagalog'
  | 'Taglish'
  | 'Philippine English'
  | 'Mixed'
  | 'Unknown';

export type AssetRecommendMode = 'auto_add' | 'suggest_only' | 'manual';

export type MediaKind = 'video' | 'image' | 'audio';

export interface MediaAsset {
  id: string;
  mediaType: MediaKind;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  audioSampleRate: number;
  url: string;
  thumbnailUrl?: string;
  waveformPeaks: number[];
  contentHash: string;
  createdAt: string;
}

export interface ZoomKeyframe {
  id: string;
  time: number; // seconds relative to clip start
  scale: number; // 1.0 - 2.0
  x: number; // 0 - 100 %
  y: number; // 0 - 100 %
  easing: 'linear' | 'ease-in-out' | 'ease-out';
}

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: 'video-main' | 'audio-voice';
  label: string;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  speed?: number; // 0.5 - 3.0, default 1.0
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
  zoomKeyframes: ZoomKeyframe[];
}

export interface TextOverlayItem {
  id: string;
  text: string;
  timelineStart: number;
  duration: number;
  x: number; // 0 - 100 %
  y: number; // 0 - 100 %
  fontSize: number;
  color: string;
  bgColor: string;
  bgOpacity: number;
  outline: boolean;
  animation: 'none' | 'fade' | 'pop';
}

export interface BgmTrackItem {
  assetId?: string;
  name: string;
  url: string;
  volume: number; // 0 - 1.5
  loop: boolean;
  fadeIn: number;
  fadeOut: number;
  duckingEnabled: boolean;
  duckingAmount: number; // 0.2 - 0.9 (how much to reduce BGM under voice)
}

export type ColorFilterPreset = 'none' | 'bright' | 'warm' | 'cool' | 'cinematic' | 'beauty';

export interface ColorGradeSettings {
  preset: ColorFilterPreset;
  brightness: number; // -0.3 to 0.3
  contrast: number; // 0.7 to 1.5
  saturation: number; // 0.5 to 1.8
  warmth: number; // -0.5 to 0.5
  skinSmooth: number; // 0 to 1
  sharpen: number; // 0 to 1
  reframeX: number; // -50 to 50 horizontal crop shift for 9:16
}

export interface AudioEnhanceSettings {
  denoiseEnabled: boolean;
  denoiseStrength: number; // 0.2 to 1.0
  voiceClarity: boolean;
}

export interface SocialCopyResult {
  hooks: string[];
  titles: string[];
  hashtags: string[];
  bestHookTimeSec: number;
  generatedAt: string;
}

export interface OverlayTimelineItem {
  id: string;
  assetId: string;
  mediaType: 'image' | 'video';
  name: string;
  url: string;
  timelineStart: number;
  duration: number;
  sourceStart: number;
  x: number; // 0 - 100 % center X
  y: number; // 0 - 100 % center Y
  scale: number; // 0.15 - 1.0 of canvas width
  opacity: number; // 0.1 - 1.0
}

export interface SoundTimelineItem {
  id: string;
  soundAssetId: string;
  name: string;
  url: string;
  timelineStart: number;
  duration: number;
  volume: number;
  reason?: string;
  source: 'manual' | 'ai_suggested' | 'ai_auto';
}

export interface TransitionTimelineItem {
  id: string;
  transitionId: string;
  name: string;
  kind: 'native' | 'video_asset';
  xfadeName?: string;
  assetUrl?: string;
  timelineTime: number; // cut junction time on timeline
  duration: number;
  reason?: string;
  source: 'manual' | 'ai_suggested' | 'ai_auto';
}

export interface SubtitleSegment {
  id: string;
  start: number;
  end: number;
  sourceStart: number;
  sourceEnd: number;
  text: string;
  language: SpeechLanguage;
  isFiller?: boolean;
  isRepeated?: boolean;
  hasSentenceEnd?: boolean;
  confidence?: number;
}

export type SubtitleStylePreset = 'classic' | 'karaoke' | 'box' | 'neon';

export interface SubtitleStyle {
  position: 'bottom' | 'center' | 'top';
  fontSize: number;
  color: string;
  highlightColor: string;
  bgOpacity: number;
  enabled: boolean;
  preset?: SubtitleStylePreset;
  outlineWidth?: number;
  shadow?: number;
  wordHighlight?: boolean;
}

export interface SmartSilenceSettings {
  mode: SilenceMode;
  minSilenceMs: number;
  preRollMs: number;
  postRollMs: number;
  noiseThresholdDb: number;
  noiseSensitivity?: number; // 0 - 100 %
  syncSubtitleGaps?: boolean;
  breathPreservation: boolean;
  sentenceEndProtection: boolean;
  fillerWordDetection: boolean;
  repeatedSpeechDetection: boolean;
}

export interface DetectedCutSegment {
  id: string;
  sourceStart: number;
  sourceEnd: number;
  cutStart: number;
  cutEnd: number;
  duration: number;
  avgDb: number;
  peakDb: number;
  classification: PauseClassification;
  reason: string;
  transcriptContext: string;
  approved: boolean;
  applied: boolean;
}

export interface FillerInstance {
  id: string;
  word: string;
  start: number;
  end: number;
  context: string;
}

export interface RepeatedInstance {
  id: string;
  phrase: string;
  start: number;
  end: number;
  reason: string;
}

export interface SpeechAnalysisResult {
  detectedLanguage: SpeechLanguage;
  languageConfidence: number;
  languageBreakdown: {
    tagalogPct: number;
    englishPct: number;
    notes: string;
  };
  segments: SubtitleSegment[];
  fillerInstances: FillerInstance[];
  repeatedInstances: RepeatedInstance[];
  speakingPaceWpm: number;
  analyzedAt: string;
}

export interface SoundLibraryAsset {
  id: string;
  name: string;
  originalName: string;
  storedFilename: string;
  mimeType: string;
  sizeBytes: number;
  duration: number;
  loudnessDb: number;
  peakDb: number;
  category: string;
  mood: string;
  energy: 'low' | 'medium' | 'high';
  tempo: string;
  useCase: string;
  characteristics: string;
  tags: string[];
  favorite: boolean;
  contentHash: string;
  url: string;
  waveformPeaks: number[];
  createdAt: string;
}

export interface TransitionLibraryAsset {
  id: string;
  name: string;
  kind: 'native' | 'video_asset';
  xfadeName?: string;
  originalName?: string;
  storedFilename?: string;
  mimeType?: string;
  sizeBytes?: number;
  duration: number;
  transitionType: string;
  motionDirection: string;
  visualStyle: string;
  bestUsage: string;
  tags: string[];
  favorite: boolean;
  contentHash?: string;
  url?: string;
  previewImageUrl?: string;
  createdAt: string;
}

export interface AISoundRecommendation {
  id: string;
  soundAssetId: string;
  soundName: string;
  soundUrl: string;
  timelineTime: number;
  duration: number;
  volume: number;
  reason: string;
  matchedContext: string;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface AITransitionRecommendation {
  id: string;
  transitionId: string;
  transitionName: string;
  kind: 'native' | 'video_asset';
  xfadeName?: string;
  timelineTime: number;
  duration: number;
  reason: string;
  matchedContext: string;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface ExportSettings {
  aspectRatio: AspectRatio;
  resolution: ExportResolution;
  fps: ExportFps;
  preset: ExportPreset;
  burnSubtitles: boolean;
  normalizeAudio: boolean;
}

export interface ExportRecord {
  id: string;
  filename: string;
  url: string;
  settings: ExportSettings;
  createdAt: string;
  sizeBytes: number;
}

export interface ProjectData {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  aspectRatio: AspectRatio;
  assets: MediaAsset[];
  clips: TimelineClip[];
  originalClipsBackup: TimelineClip[];
  overlayItems: OverlayTimelineItem[];
  textOverlays?: TextOverlayItem[];
  soundItems: SoundTimelineItem[];
  transitionItems: TransitionTimelineItem[];
  bgmTrack?: BgmTrackItem | null;
  subtitles: SubtitleSegment[];
  subtitleStyle: SubtitleStyle;
  colorGrade?: ColorGradeSettings;
  audioEnhance?: AudioEnhanceSettings;
  socialCopy?: SocialCopyResult | null;
  silenceSettings: SmartSilenceSettings;
  detectedCuts: DetectedCutSegment[];
  speechAnalysis: SpeechAnalysisResult | null;
  soundRecommendations: AISoundRecommendation[];
  transitionRecommendations: AITransitionRecommendation[];
  recommendMode: AssetRecommendMode;
  exports: ExportRecord[];
}

export interface ExportJobStatus {
  jobId: string;
  projectId: string;
  status: 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  stage: string;
  error?: string;
  exportRecord?: ExportRecord;
}
