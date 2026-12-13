import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Film,
  Loader2,
  X,
  AlertCircle,
} from 'lucide-react';
import type {
  ExportJobStatus,
  ExportPreset,
  ExportSettings,
  ProjectData,
} from '../types/editor';
import { api, formatBytes } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface ExportModalProps {
  project: ProjectData;
  onClose: () => void;
  onExportCompleted: (updatedProject: ProjectData) => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  onClose,
  onExportCompleted,
}) => {
  const { lang, t } = useI18n();
  const [settings, setSettings] = useState<ExportSettings>({
    preset: 'tiktok',
    aspectRatio: project.aspectRatio,
    resolution: '1080p',
    fps: 30,
    burnSubtitles: project.subtitles.length > 0,
    normalizeAudio: true,
  });

  const [job, setJob] = useState<ExportJobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectPreset = (preset: ExportPreset) => {
    if (preset === 'tiktok' || preset === 'reels' || preset === 'shorts') {
      setSettings((s) => ({ ...s, preset, aspectRatio: '9:16', resolution: '1080p', fps: 30 }));
    } else {
      setSettings((s) => ({ ...s, preset }));
    }
  };

  useEffect(() => {
    if (!job || (job.status !== 'queued' && job.status !== 'rendering')) return;
    const timer = window.setInterval(async () => {
      try {
        const latest = await api.getExportStatus(job.jobId);
        setJob(latest);
        if (latest.status === 'completed') {
          const fresh = await api.getProject(project.id);
          onExportCompleted(fresh);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to poll export progress.');
      }
    }, 650);
    return () => window.clearInterval(timer);
  }, [job, project.id, onExportCompleted]);

  const handleStart = async () => {
    setError(null);
    try {
      // Save latest project edits first so FFmpeg renders current timeline
      await api.saveProject(project);
      const started = await api.startExport(project.id, settings);
      setJob(started);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start export.');
    }
  };

  const handleCancel = async () => {
    if (!job) return;
    await api.cancelExport(job.jobId);
    setJob((j) =>
      j ? { ...j, status: 'cancelled', stage: lang === 'zh' ? '已取消导出' : 'Export cancelled' } : null
    );
  };

  const isWorking = job?.status === 'queued' || job?.status === 'rendering';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#131722] border border-slate-800 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Film className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">{t.exportModalTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isWorking}
            className="text-slate-400 hover:text-white disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!job || job.status === 'cancelled' || job.status === 'failed' ? (
            <>
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-slate-300">{t.platformPresetLabel}</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { id: 'tiktok', label: 'TikTok' },
                    { id: 'reels', label: 'FB Reels' },
                    { id: 'shorts', label: 'YT Shorts' },
                    { id: 'custom', label: t.presetCustom },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => selectPreset(p.id as ExportPreset)}
                      className={`py-2 px-2 rounded-md text-xs font-medium border transition-colors ${
                        settings.preset === p.id
                          ? 'bg-blue-600 text-white border-blue-500'
                          : 'bg-[#0D1017] text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="space-y-1">
                  <span className="text-xs text-slate-400">{t.aspectRatioLabel}</span>
                  <select
                    value={settings.aspectRatio}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        preset: 'custom',
                        aspectRatio: e.target.value as ExportSettings['aspectRatio'],
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="9:16">{lang === 'zh' ? '9:16 竖屏' : '9:16 Vertical'}</option>
                    <option value="16:9">{lang === 'zh' ? '16:9 横屏' : '16:9 Landscape'}</option>
                    <option value="1:1">{lang === 'zh' ? '1:1 方形' : '1:1 Square'}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-slate-400">{t.resolutionLabel}</span>
                  <select
                    value={settings.resolution}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        resolution: e.target.value as ExportSettings['resolution'],
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-slate-100"
                  >
                    <option value="1080p">{lang === 'zh' ? '1080p 全高清' : '1080p Full HD'}</option>
                    <option value="720p">{lang === 'zh' ? '720p 高清' : '720p HD'}</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-xs text-slate-400">{t.frameRateLabel}</span>
                  <select
                    value={settings.fps}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        fps: Number(e.target.value) as 30 | 60,
                      }))
                    }
                    className="w-full px-2.5 py-2 rounded-md bg-[#0B0D12] border border-slate-700 text-xs text-slate-100"
                  >
                    <option value={30}>{lang === 'zh' ? '30 帧/秒' : '30 FPS'}</option>
                    <option value={60}>{lang === 'zh' ? '60 帧/秒' : '60 FPS'}</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-slate-300">
                    {t.burnSubtitlesLabel} ({project.subtitles.length} {t.linesUnit})
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.burnSubtitles}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, burnSubtitles: e.target.checked }))
                    }
                    className="accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between text-xs cursor-pointer">
                  <span className="text-slate-300">
                    {t.normalizeAudioLabel}
                  </span>
                  <input
                    type="checkbox"
                    checked={settings.normalizeAudio}
                    onChange={(e) =>
                      setSettings((s) => ({ ...s, normalizeAudio: e.target.checked }))
                    }
                    className="accent-blue-600"
                  />
                </label>
              </div>

              {(error || job?.error) && (
                <div className="p-3 rounded-lg bg-rose-950/60 border border-rose-500/40 text-xs text-rose-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span>{error || job?.error}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-md text-xs font-medium text-slate-300 hover:text-white bg-[#1A202E]"
                >
                  {t.closeBtn}
                </button>
                <button
                  type="button"
                  onClick={handleStart}
                  disabled={project.clips.length === 0}
                  className="px-5 py-2 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40"
                >
                  {t.renderMp4Btn}
                </button>
              </div>
            </>
          ) : isWorking ? (
            <div className="py-6 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-slate-200 font-medium">
                  <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                  <span>{job.stage}</span>
                </span>
                <span className="font-mono tabular-nums text-blue-300">{job.progress}%</span>
              </div>
              <div className="w-full h-2.5 bg-[#0B0D12] rounded-full overflow-hidden border border-slate-800">
                <div
                  className="h-full bg-blue-600 transition-all duration-300"
                  style={{ width: `${job.progress}%` }}
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleCancel}
                  className="px-4 py-1.5 rounded-md text-xs font-medium text-rose-200 bg-rose-950/50 border border-rose-500/40 hover:bg-rose-900/50"
                >
                  {t.cancelExportBtn}
                </button>
              </div>
            </div>
          ) : (
            job.status === 'completed' &&
            job.exportRecord && (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>
                    {t.mp4RenderedPrefix} · {formatBytes(job.exportRecord.sizeBytes)} ·{' '}
                    {job.exportRecord.settings.aspectRatio} {job.exportRecord.settings.resolution}
                  </span>
                </div>
                <video
                  src={job.exportRecord.url}
                  controls
                  className="w-full max-h-[300px] rounded-lg bg-black border border-slate-800"
                />
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setJob(null)}
                    className="px-3.5 py-2 rounded-md text-xs font-medium text-slate-300 bg-[#1A202E] hover:bg-[#232B3D]"
                  >
                    {t.exportAnotherBtn}
                  </button>
                  <a
                    href={`${job.exportRecord.url}?download=1`}
                    download={job.exportRecord.filename}
                    className="px-5 py-2 rounded-md text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.downloadMp4Btn}</span>
                  </a>
                </div>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
