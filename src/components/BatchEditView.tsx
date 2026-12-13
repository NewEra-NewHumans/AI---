import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  FolderOpen,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Trash2,
  Upload,
  Video,
  XCircle,
} from 'lucide-react';
import type {
  AspectRatio,
  ExportFps,
  ExportRecord,
  ExportResolution,
  ProjectData,
  SpeechLanguage,
} from '../types/editor';
import { formatBytes, formatTimecode } from '../lib/api';
import { QUICK_EDIT_PRESETS } from '../lib/editEngine';
import { useI18n } from '../lib/i18n';

export type BatchItemStatus =
  | 'queued'
  | 'creating'
  | 'uploading'
  | 'speech'
  | 'silence'
  | 'assets'
  | 'saving'
  | 'rendering'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface BatchQueueItem {
  id: string;
  file: File;
  projectId?: string;
  project?: ProjectData;
  thumbnailUrl?: string;
  status: BatchItemStatus;
  progress: number; // 0..100
  stageDetail?: string;
  warning?: string;
  error?: string;
  rawDuration?: number;
  editedDuration?: number;
  cutsCount?: number;
  subtitlesCount?: number;
  detectedLanguage?: SpeechLanguage;
  exportJobId?: string;
  exportRecord?: ExportRecord;
}

export interface BatchEditConfig {
  presetId: string;
  outputMode: 'edit_and_render' | 'edit_only';
  enableSpeechSubtitles: boolean;
  enableSilenceCuts: boolean;
  enableEmphasisZooms: boolean;
  enableAiAssets: boolean;
  aspectRatio: AspectRatio;
  resolution: ExportResolution;
  fps: ExportFps;
  burnSubtitles: boolean;
  normalizeAudio: boolean;
}

interface BatchEditViewProps {
  items: BatchQueueItem[];
  config: BatchEditConfig;
  isRunning: boolean;
  isStopping: boolean;
  onConfigChange: (patch: Partial<BatchEditConfig>) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onStartBatch: () => void;
  onStopBatch: () => void;
  onRetryItem: (itemId: string) => void;
  onRenderSingleItem: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  onClearCompleted: () => void;
  onOpenProjectInEditor: (project: ProjectData) => void;
}

export const BatchEditView: React.FC<BatchEditViewProps> = ({
  items,
  config,
  isRunning,
  isStopping,
  onConfigChange,
  onAddFiles,
  onStartBatch,
  onStopBatch,
  onRetryItem,
  onRenderSingleItem,
  onRemoveItem,
  onClearCompleted,
  onOpenProjectInEditor,
}) => {
  const { t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const pendingCount = items.filter((i) => i.status === 'queued').length;
  const completedItems = items.filter((i) => i.status === 'completed');
  const exportableItems = items.filter((i) => Boolean(i.exportRecord));
  const totalTimeSaved = items.reduce((acc, item) => {
    if (item.rawDuration && item.editedDuration !== undefined) {
      return acc + Math.max(0, item.rawDuration - item.editedDuration);
    }
    return acc;
  }, 0);

  const getStageLabel = (item: BatchQueueItem): string => {
    switch (item.status) {
      case 'queued':
        return t.batchStageQueued;
      case 'creating':
        return t.batchStageCreating;
      case 'uploading':
        return `${t.batchStageUploading} (${item.progress}%)`;
      case 'speech':
        return t.batchStageSpeech;
      case 'silence':
        return t.batchStageSilence;
      case 'assets':
        return t.batchStageAssets;
      case 'saving':
        return t.batchStageSaving;
      case 'rendering':
        return `${t.batchStageRendering} (${item.progress}%)`;
      case 'completed':
        return t.batchStageDone;
      case 'cancelled':
        return t.batchStageCancelled;
      case 'failed':
        return t.batchStageFailed;
    }
  };

  const handleDownloadAll = () => {
    exportableItems.forEach((item, idx) => {
      if (!item.exportRecord) return;
      window.setTimeout(() => {
        const a = document.createElement('a');
        a.href = `${item.exportRecord!.url}?download=1`;
        a.download = item.exportRecord!.filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, idx * 280);
    });
  };

  const isActiveStatus = (s: BatchItemStatus) =>
    s !== 'queued' && s !== 'completed' && s !== 'cancelled' && s !== 'failed';

  return (
    <main className="flex-1 overflow-y-auto p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Page Header + Primary Actions */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-xl font-semibold text-white">{t.batchTitle}</h1>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">{t.batchSub}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onAddFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 rounded-lg bg-[#182032] hover:bg-[#212B42] border border-slate-700 text-xs font-medium text-slate-100 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-blue-400" />
              <span>{t.batchAddVideosBtn}</span>
            </button>

            {exportableItems.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadAll}
                className="px-4 py-2 rounded-lg bg-[#182032] hover:bg-[#212B42] border border-slate-700 text-xs font-medium text-emerald-300 flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {t.batchDownloadAllBtn} ({exportableItems.length})
                </span>
              </button>
            )}

            {isRunning ? (
              <button
                type="button"
                onClick={onStopBatch}
                disabled={isStopping}
                className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{isStopping ? t.batchStoppingBtn : t.batchStopBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartBatch}
                disabled={pendingCount === 0}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>
                  {t.batchStartBtn}
                  {pendingCount > 0 ? ` (${pendingCount})` : ''}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Two-Column Studio Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-6 items-start">
          {/* Left: Multi-Video Dropzone + Live Queue */}
          <div className="space-y-4 min-w-0">
            {/* Drag & Drop Uploader */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  onAddFiles(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`rounded-xl border border-dashed p-6 text-center transition-colors cursor-pointer ${
                isDragging
                  ? 'border-blue-500 bg-blue-950/20'
                  : 'border-slate-700/80 bg-[#11151E] hover:border-slate-600 hover:bg-[#141925]'
              }`}
            >
              <Video className="w-7 h-7 text-blue-400 mx-auto mb-2" />
              <div className="text-sm font-medium text-slate-100">{t.batchDropTitle}</div>
              <p className="text-xs text-slate-400 mt-1">{t.batchDropHint}</p>
            </div>

            {/* Queue Panel */}
            <div className="border border-slate-800/90 rounded-xl bg-[#11151E] overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="font-semibold text-white">{t.batchQueueTitle}</span>
                  <span className="text-slate-500 font-mono tabular-nums">
                    {t.batchSummaryTotal}: {items.length}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="text-emerald-400 font-mono tabular-nums">
                    {t.batchSummaryDone}: {completedItems.length}
                  </span>
                  {totalTimeSaved > 0 && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-blue-400 font-mono tabular-nums">
                        {t.batchSummarySaved}: -{totalTimeSaved.toFixed(1)}s
                      </span>
                    </>
                  )}
                </div>

                {items.some((i) => i.status === 'completed' || i.status === 'cancelled') && (
                  <button
                    type="button"
                    onClick={onClearCompleted}
                    disabled={isRunning}
                    className="text-xs text-slate-400 hover:text-slate-200 disabled:opacity-40 cursor-pointer"
                  >
                    {t.batchClearDoneBtn}
                  </button>
                )}
              </div>

              {items.length === 0 ? (
                <div className="py-12 px-4 text-center text-xs text-slate-500">
                  {t.batchQueueEmpty}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {items.map((item) => {
                    const active = isActiveStatus(item.status);
                    const savedSec =
                      item.rawDuration && item.editedDuration !== undefined
                        ? Math.max(0, item.rawDuration - item.editedDuration)
                        : 0;

                    return (
                      <div key={item.id} className="p-4 space-y-2.5 hover:bg-[#141A26]/70">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {item.thumbnailUrl ? (
                              <img
                                src={item.thumbnailUrl}
                                alt={item.file.name}
                                className="w-16 h-10 object-cover rounded border border-slate-800 bg-black shrink-0"
                              />
                            ) : (
                              <div className="w-16 h-10 rounded border border-slate-800 bg-[#0B0D12] flex items-center justify-center shrink-0">
                                <Film className="w-4 h-4 text-slate-500" />
                              </div>
                            )}

                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-medium text-white truncate">
                                {item.file.name}
                              </div>
                              <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-2 font-mono tabular-nums">
                                <span>{formatBytes(item.file.size)}</span>
                                {item.rawDuration !== undefined && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {t.batchRawDur} {formatTimecode(item.rawDuration)}
                                    </span>
                                  </>
                                )}
                                {item.editedDuration !== undefined && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-slate-200">
                                      {t.batchEditedDur} {formatTimecode(item.editedDuration)}
                                    </span>
                                  </>
                                )}
                                {savedSec > 0.05 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-emerald-400">
                                      {t.batchSavedSec} -{savedSec.toFixed(1)}s
                                    </span>
                                  </>
                                )}
                                {item.subtitlesCount !== undefined && item.subtitlesCount > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {item.subtitlesCount} {t.linesUnit}
                                    </span>
                                  </>
                                )}
                                {item.detectedLanguage && item.detectedLanguage !== 'Unknown' && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{item.detectedLanguage}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Per-Item Status + Action Controls */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span
                              className={`text-xs flex items-center gap-1.5 font-medium ${
                                item.status === 'completed'
                                  ? 'text-emerald-400'
                                  : item.status === 'failed'
                                    ? 'text-rose-400'
                                    : item.status === 'cancelled'
                                      ? 'text-amber-400'
                                      : active
                                        ? 'text-blue-400'
                                        : 'text-slate-400'
                              }`}
                            >
                              {active && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              {item.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                              {item.status === 'failed' && <XCircle className="w-3.5 h-3.5" />}
                              <span>{getStageLabel(item)}</span>
                            </span>

                            {item.project && (
                              <button
                                type="button"
                                onClick={() => onOpenProjectInEditor(item.project!)}
                                className="px-2.5 py-1 rounded bg-[#1B2335] hover:bg-blue-600/30 border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <FolderOpen className="w-3 h-3" />
                                <span>{t.batchOpenInEditor}</span>
                              </button>
                            )}

                            {item.project &&
                              item.status === 'completed' &&
                              !item.exportRecord &&
                              !isRunning && (
                                <button
                                  type="button"
                                  onClick={() => onRenderSingleItem(item.id)}
                                  className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
                                >
                                  {t.batchRenderNowBtn}
                                </button>
                              )}

                            {item.exportRecord && (
                              <a
                                href={`${item.exportRecord.url}?download=1`}
                                download={item.exportRecord.filename}
                                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1 whitespace-nowrap"
                              >
                                <Download className="w-3 h-3" />
                                <span>{t.downloadMp4Btn}</span>
                              </a>
                            )}

                            {(item.status === 'failed' || item.status === 'cancelled') && !isRunning && (
                              <button
                                type="button"
                                onClick={() => onRetryItem(item.id)}
                                className="px-2.5 py-1 rounded bg-[#1B2335] hover:bg-[#26314A] border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>{t.batchRetryBtn}</span>
                              </button>
                            )}

                            {!active && (
                              <button
                                type="button"
                                onClick={() => onRemoveItem(item.id)}
                                className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-[#1B2335] cursor-pointer"
                                title={t.removeBtn}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Progress Bar when active or completed */}
                        {(active || item.status === 'completed') && (
                          <div className="h-1.5 rounded-full bg-[#0B0D12] overflow-hidden">
                            <div
                              className={`h-full transition-all duration-200 ${
                                item.status === 'completed' ? 'bg-emerald-500' : 'bg-blue-500'
                              }`}
                              style={{ width: `${Math.max(3, Math.min(100, item.progress))}%` }}
                            />
                          </div>
                        )}

                        {item.warning && (
                          <p className="text-[11px] text-amber-300/90">{item.warning}</p>
                        )}
                        {item.error && (
                          <p className="text-[11px] text-rose-400">{item.error}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Shared Batch Settings Panel */}
          <aside className="border border-slate-800/90 rounded-xl bg-[#11151E] p-5 space-y-5">
            <h2 className="text-sm font-semibold text-white">{t.batchSettingsTitle}</h2>

            {/* Execution Mode */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300">{t.batchOutputMode}</span>
              <div className="grid grid-cols-1 gap-1.5">
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => onConfigChange({ outputMode: 'edit_and_render' })}
                  className={`text-left px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    config.outputMode === 'edit_and_render'
                      ? 'bg-blue-600/20 border-blue-500 text-white'
                      : 'bg-[#0B0D12] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {t.batchModeEditAndRender}
                </button>
                <button
                  type="button"
                  disabled={isRunning}
                  onClick={() => onConfigChange({ outputMode: 'edit_only' })}
                  className={`text-left px-3 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                    config.outputMode === 'edit_only'
                      ? 'bg-blue-600/20 border-blue-500 text-white'
                      : 'bg-[#0B0D12] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {t.batchModeEditOnly}
                </button>
              </div>
            </div>

            {/* Talking Style Preset */}
            <div className="space-y-1.5">
              <span className="text-xs font-medium text-slate-300">{t.batchStylePreset}</span>
              <div className="space-y-1.5">
                {QUICK_EDIT_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isRunning}
                    onClick={() =>
                      onConfigChange({
                        presetId: preset.id,
                        enableEmphasisZooms: preset.addEmphasisZooms,
                      })
                    }
                    className={`w-full text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer disabled:opacity-50 ${
                      config.presetId === preset.id
                        ? 'bg-blue-600/20 border-blue-500 text-white'
                        : 'bg-[#0B0D12] border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-medium">{t[preset.labelKey]}</div>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {t[preset.descriptionKey]}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {/* AI Pipeline Steps Checkboxes */}
            <div className="space-y-2 pt-3 border-t border-slate-800/80">
              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.batchOptSpeechSubs}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.enableSpeechSubtitles}
                  onChange={(e) => onConfigChange({ enableSpeechSubtitles: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.batchOptSilenceCuts}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.enableSilenceCuts}
                  onChange={(e) => onConfigChange({ enableSilenceCuts: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.batchOptZooms}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.enableEmphasisZooms}
                  onChange={(e) => onConfigChange({ enableEmphasisZooms: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.batchOptAiAssets}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.enableAiAssets}
                  onChange={(e) => onConfigChange({ enableAiAssets: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>
            </div>

            {/* Output Export Format */}
            <div className="space-y-3 pt-3 border-t border-slate-800/80">
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">{t.aspectRatioLabel}</span>
                  <select
                    disabled={isRunning}
                    value={config.aspectRatio}
                    onChange={(e) =>
                      onConfigChange({ aspectRatio: e.target.value as AspectRatio })
                    }
                    className="w-full px-2 py-1.5 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-white"
                  >
                    <option value="9:16">9:16</option>
                    <option value="16:9">16:9</option>
                    <option value="1:1">1:1</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">{t.resolutionLabel}</span>
                  <select
                    disabled={isRunning}
                    value={config.resolution}
                    onChange={(e) =>
                      onConfigChange({ resolution: e.target.value as ExportResolution })
                    }
                    className="w-full px-2 py-1.5 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-white"
                  >
                    <option value="1080p">1080p</option>
                    <option value="720p">720p</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[11px] text-slate-400">{t.frameRateLabel}</span>
                  <select
                    disabled={isRunning}
                    value={config.fps}
                    onChange={(e) =>
                      onConfigChange({ fps: Number(e.target.value) as ExportFps })
                    }
                    className="w-full px-2 py-1.5 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-white"
                  >
                    <option value={30}>30 fps</option>
                    <option value={60}>60 fps</option>
                  </select>
                </label>
              </div>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.burnSubtitlesLabel}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.burnSubtitles}
                  onChange={(e) => onConfigChange({ burnSubtitles: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                <span>{t.normalizeAudioLabel}</span>
                <input
                  type="checkbox"
                  disabled={isRunning}
                  checked={config.normalizeAudio}
                  onChange={(e) => onConfigChange({ normalizeAudio: e.target.checked })}
                  className="accent-blue-600"
                />
              </label>
            </div>
          </aside>
        </div>
      </div>
    </main>
  );
};
