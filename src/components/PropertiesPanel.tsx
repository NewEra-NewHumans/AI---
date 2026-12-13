import React from 'react';
import {
  Play,
  Plus,
  Scissors,
  Sliders,
  Trash2,
  Volume2,
  ZoomIn,
} from 'lucide-react';
import type {
  DetectedCutSegment,
  OverlayTimelineItem,
  ProjectData,
  SoundTimelineItem,
  SubtitleSegment,
  SubtitleStylePreset,
  TextOverlayItem,
  TimelineClip,
  TransitionTimelineItem,
  ZoomKeyframe,
} from '../types/editor';
import type { TimelineSelection } from './TimelinePanel';
import { formatTimecode } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface PropertiesPanelProps {
  project: ProjectData;
  playhead: number;
  selection: TimelineSelection;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, commit?: boolean) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayTimelineItem>, commit?: boolean) => void;
  onUpdateTextOverlay: (id: string, patch: Partial<TextOverlayItem>, commit?: boolean) => void;
  onUpdateSoundItem: (id: string, patch: Partial<SoundTimelineItem>, commit?: boolean) => void;
  onUpdateTransitionItem: (id: string, patch: Partial<TransitionTimelineItem>) => void;
  onApplyTransitionToAllCuts: (tr: TransitionTimelineItem) => void;
  onUpdateSubtitle: (id: string, patch: Partial<SubtitleSegment>) => void;
  onUpdateSubtitleStyle: (patch: Partial<ProjectData['subtitleStyle']>) => void;
  onUpdateCut: (id: string, patch: Partial<DetectedCutSegment>) => void;
  onPreviewCut: (cut: DetectedCutSegment) => void;
  onDeleteSelected: () => void;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  project,
  playhead,
  selection,
  onUpdateClip,
  onUpdateOverlay,
  onUpdateTextOverlay,
  onUpdateSoundItem,
  onUpdateTransitionItem,
  onApplyTransitionToAllCuts,
  onUpdateSubtitle,
  onUpdateSubtitleStyle,
  onUpdateCut,
  onPreviewCut,
  onDeleteSelected,
}) => {
  const { lang, t } = useI18n();
  const selectedClip =
    selection?.kind === 'clip'
      ? project.clips.find((c) => c.id === selection.id) ?? null
      : null;
  const selectedOverlay =
    selection?.kind === 'overlay'
      ? (project.overlayItems ?? []).find((o) => o.id === selection.id) ?? null
      : null;
  const selectedTextOverlay =
    selection?.kind === 'text'
      ? (project.textOverlays ?? []).find((x) => x.id === selection.id) ?? null
      : null;
  const selectedSound =
    selection?.kind === 'sound'
      ? (project.soundItems ?? []).find((s) => s.id === selection.id) ?? null
      : null;
  const selectedTransition =
    selection?.kind === 'transition'
      ? (project.transitionItems ?? []).find((t) => t.id === selection.id) ?? null
      : null;
  const selectedSubtitle =
    selection?.kind === 'subtitle'
      ? project.subtitles.find((s) => s.id === selection.id) ?? null
      : null;
  const selectedCut =
    selection?.kind === 'cut'
      ? project.detectedCuts.find((c) => c.id === selection.id) ?? null
      : null;

  const addZoomPreset = (clip: TimelineClip, scale: number) => {
    const dur = (clip.sourceEnd - clip.sourceStart) / Math.max(0.25, clip.speed ?? 1);
    const localTime = Math.max(
      0,
      Math.min(dur, Math.round((playhead - clip.timelineStart) * 100) / 100)
    );
    const kf: ZoomKeyframe = {
      id: `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: localTime,
      scale,
      x: 50,
      y: 42,
      easing: 'ease-in-out',
    };
    const next = [...(clip.zoomKeyframes ?? []), kf].sort((a, b) => a.time - b.time);
    onUpdateClip(clip.id, { zoomKeyframes: next }, true);
  };

  const updateKeyframe = (
    clip: TimelineClip,
    kfId: string,
    patch: Partial<ZoomKeyframe>
  ) => {
    const next = (clip.zoomKeyframes ?? [])
      .map((k) => (k.id === kfId ? { ...k, ...patch } : k))
      .sort((a, b) => a.time - b.time);
    onUpdateClip(clip.id, { zoomKeyframes: next }, true);
  };

  const removeKeyframe = (clip: TimelineClip, kfId: string) => {
    const next = (clip.zoomKeyframes ?? []).filter((k) => k.id !== kfId);
    onUpdateClip(clip.id, { zoomKeyframes: next }, true);
  };

  return (
    <div className="flex flex-col h-full bg-[#11151E] border-l border-slate-800/90 overflow-y-auto">
      <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-blue-400" />
          <span>{t.propertiesTitle}</span>
        </span>
        {selection && selection.kind !== 'cut' && (
          <button
            type="button"
            onClick={onDeleteSelected}
            className="text-[11px] text-rose-400 hover:text-rose-300 flex items-center gap-1"
          >
            <Trash2 className="w-3 h-3" />
            <span>{t.removeBtn}</span>
          </button>
        )}
      </div>

      <div className="p-3.5 space-y-4 text-xs">
        {/* CLIP INSPECTOR */}
        {selectedClip && (
          <>
            <div className="space-y-2 border-b border-slate-800/80 pb-3">
              <div className="font-semibold text-slate-200 truncate">{selectedClip.label}</div>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                <div>{lang === 'zh' ? '入点' : 'In'}: {formatTimecode(selectedClip.sourceStart)}</div>
                <div>{lang === 'zh' ? '出点' : 'Out'}: {formatTimecode(selectedClip.sourceEnd)}</div>
                <div>{lang === 'zh' ? '起点' : 'Start'}: {formatTimecode(selectedClip.timelineStart)}</div>
                <div>
                  {lang === 'zh' ? '时长' : 'Dur'}:{' '}
                  {(
                    (selectedClip.sourceEnd - selectedClip.sourceStart) /
                    Math.max(0.25, selectedClip.speed ?? 1)
                  ).toFixed(2)}
                  s
                </div>
              </div>
            </div>

            {/* Playback Speed & Audio Separation */}
            <div className="space-y-2 border-b border-slate-800/80 pb-3">
              <div className="font-semibold text-slate-200">{t.clipSpeedTitle}</div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">{t.speedLabel}</span>
                  <span className="font-mono tabular-nums text-blue-300">
                    {(selectedClip.speed ?? 1).toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3.0}
                  step={0.05}
                  value={selectedClip.speed ?? 1}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { speed: Number(e.target.value) }, true)
                  }
                  className="w-full accent-blue-500"
                />
                <div className="grid grid-cols-5 gap-1">
                  {[0.75, 1, 1.25, 1.5, 2].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => onUpdateClip(selectedClip.id, { speed: sp }, true)}
                      className={`py-1 rounded text-[11px] font-mono tabular-nums border ${
                        Math.abs((selectedClip.speed ?? 1) - sp) < 0.02
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-[#1A202E] border-slate-700/80 text-slate-300'
                      }`}
                    >
                      {sp}x
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Audio Enhancement Controls */}
            <div className="space-y-2.5 border-b border-slate-800/80 pb-3">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                <span>{t.audioGainTitle}</span>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-400">{t.volumeLabel}</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {Math.round(selectedClip.volume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={selectedClip.volume}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { volume: Number(e.target.value) }, true)
                  }
                  className="w-full accent-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">{t.fadeInLabel}</span>
                    <span className="font-mono tabular-nums">{selectedClip.fadeIn.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={selectedClip.fadeIn}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, { fadeIn: Number(e.target.value) }, true)
                    }
                    className="w-full accent-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-400">{t.fadeOutLabel}</span>
                    <span className="font-mono tabular-nums">{selectedClip.fadeOut.toFixed(1)}s</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={selectedClip.fadeOut}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, { fadeOut: Number(e.target.value) }, true)
                    }
                    className="w-full accent-blue-500"
                  />
                </div>
              </div>

              <label className="flex items-center justify-between pt-1 cursor-pointer">
                <span className="text-[11px] text-slate-300">{t.muteClipAudio}</span>
                <input
                  type="checkbox"
                  checked={selectedClip.muted}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { muted: e.target.checked }, true)
                  }
                  className="accent-blue-600"
                />
              </label>
            </div>

            {/* Keyframe Zoom & Camera Movement */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <ZoomIn className="w-3.5 h-3.5 text-blue-400" />
                  <span>{t.zoomKeyframesTitle}</span>
                </span>
                <button
                  type="button"
                  onClick={() => addZoomPreset(selectedClip, 1.15)}
                  className="text-[11px] text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  <span>{t.addAtPlayhead}</span>
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {[1.0, 1.1, 1.15, 1.2].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => addZoomPreset(selectedClip, preset)}
                    className="py-1 rounded bg-[#1A202E] hover:bg-blue-600/30 border border-slate-700/80 text-[11px] font-mono tabular-nums text-slate-200 transition-colors"
                  >
                    {Math.round(preset * 100)}%
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {(selectedClip.zoomKeyframes ?? []).map((kf) => (
                  <div
                    key={kf.id}
                    className="p-2 rounded bg-[#161B26] border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[11px] text-blue-300 tabular-nums">
                        @{kf.time.toFixed(2)}s · {Math.round(kf.scale * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => removeKeyframe(selectedClip, kf.id)}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-[11px]">
                      <label className="space-y-0.5">
                        <span className="text-slate-400">{t.scaleLabel}</span>
                        <input
                          type="number"
                          step={0.05}
                          min={1}
                          max={2}
                          value={kf.scale}
                          onChange={(e) =>
                            updateKeyframe(selectedClip, kf.id, {
                              scale: Math.max(1, Math.min(2, Number(e.target.value) || 1)),
                            })
                          }
                          className="w-full px-1.5 py-0.5 rounded bg-[#0B0D12] border border-slate-700 text-slate-200 font-mono"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-slate-400">X %</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={kf.x}
                          onChange={(e) =>
                            updateKeyframe(selectedClip, kf.id, {
                              x: Math.max(0, Math.min(100, Number(e.target.value) || 50)),
                            })
                          }
                          className="w-full px-1.5 py-0.5 rounded bg-[#0B0D12] border border-slate-700 text-slate-200 font-mono"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-slate-400">Y %</span>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={kf.y}
                          onChange={(e) =>
                            updateKeyframe(selectedClip, kf.id, {
                              y: Math.max(0, Math.min(100, Number(e.target.value) || 50)),
                            })
                          }
                          className="w-full px-1.5 py-0.5 rounded bg-[#0B0D12] border border-slate-700 text-slate-200 font-mono"
                        />
                      </label>
                    </div>
                    <select
                      value={kf.easing}
                      onChange={(e) =>
                        updateKeyframe(selectedClip, kf.id, {
                          easing: e.target.value as ZoomKeyframe['easing'],
                        })
                      }
                      className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 text-[11px] text-slate-200"
                    >
                      <option value="ease-in-out">{t.easingEaseInOut}</option>
                      <option value="ease-out">{t.easingEaseOut}</option>
                      <option value="linear">{t.easingLinear}</option>
                    </select>
                  </div>
                ))}
                {(selectedClip.zoomKeyframes ?? []).length === 0 && (
                  <p className="text-[11px] text-slate-500">
                    {t.zoomEmptyHint}
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {/* OVERLAY INSPECTOR */}
        {selectedOverlay && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200 truncate">
              {t.overlayLabel}: {selectedOverlay.name}
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.scaleLabel}</span>
                <span className="font-mono tabular-nums">{Math.round(selectedOverlay.scale * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1}
                step={0.05}
                value={selectedOverlay.scale}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { scale: Number(e.target.value) }, true)
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.opacityLabel}</span>
                <span className="font-mono tabular-nums">{Math.round(selectedOverlay.opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={selectedOverlay.opacity}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { opacity: Number(e.target.value) }, true)
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.posXLabel}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={selectedOverlay.x}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { x: Number(e.target.value) || 50 }, true)
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.posYLabel}</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={selectedOverlay.y}
                  onChange={(e) =>
                    onUpdateOverlay(selectedOverlay.id, { y: Number(e.target.value) || 25 }, true)
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.durationLabel}</span>
                <span className="font-mono tabular-nums">{selectedOverlay.duration.toFixed(1)}s</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={20}
                step={0.5}
                value={selectedOverlay.duration}
                onChange={(e) =>
                  onUpdateOverlay(selectedOverlay.id, { duration: Number(e.target.value) }, true)
                }
                className="w-full accent-blue-500"
              />
            </div>
          </div>
        )}

        {/* TEXT OVERLAY / STICKER INSPECTOR */}
        {selectedTextOverlay && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200">{t.textOverlayTitle}</div>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">{t.textContentLabel}</span>
              <textarea
                rows={2}
                value={selectedTextOverlay.text}
                onChange={(e) =>
                  onUpdateTextOverlay(selectedTextOverlay.id, { text: e.target.value }, false)
                }
                className="w-full p-2 rounded bg-[#0B0D12] border border-slate-700 text-xs text-slate-100"
              />
            </label>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.fontSizeLabel}</span>
                <span className="font-mono tabular-nums">{selectedTextOverlay.fontSize}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={72}
                step={1}
                value={selectedTextOverlay.fontSize}
                onChange={(e) =>
                  onUpdateTextOverlay(
                    selectedTextOverlay.id,
                    { fontSize: Number(e.target.value) },
                    true
                  )
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.textColorLabel}</span>
                <input
                  type="color"
                  value={selectedTextOverlay.color}
                  onChange={(e) =>
                    onUpdateTextOverlay(selectedTextOverlay.id, { color: e.target.value }, true)
                  }
                  className="w-full h-8 rounded bg-[#0B0D12] border border-slate-700 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.bgColorLabel}</span>
                <input
                  type="color"
                  value={selectedTextOverlay.bgColor}
                  onChange={(e) =>
                    onUpdateTextOverlay(selectedTextOverlay.id, { bgColor: e.target.value }, true)
                  }
                  className="w-full h-8 rounded bg-[#0B0D12] border border-slate-700 cursor-pointer"
                />
              </label>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.opacityLabel}</span>
                <span className="font-mono tabular-nums">
                  {Math.round(selectedTextOverlay.bgOpacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={selectedTextOverlay.bgOpacity}
                onChange={(e) =>
                  onUpdateTextOverlay(
                    selectedTextOverlay.id,
                    { bgOpacity: Number(e.target.value) },
                    true
                  )
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.posXLabel}</span>
                <input
                  type="number"
                  min={5}
                  max={95}
                  value={selectedTextOverlay.x}
                  onChange={(e) =>
                    onUpdateTextOverlay(
                      selectedTextOverlay.id,
                      { x: Number(e.target.value) || 50 },
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.posYLabel}</span>
                <input
                  type="number"
                  min={5}
                  max={95}
                  value={selectedTextOverlay.y}
                  onChange={(e) =>
                    onUpdateTextOverlay(
                      selectedTextOverlay.id,
                      { y: Number(e.target.value) || 22 },
                      true
                    )
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.durationLabel}</span>
                <span className="font-mono tabular-nums">
                  {selectedTextOverlay.duration.toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={15}
                step={0.5}
                value={selectedTextOverlay.duration}
                onChange={(e) =>
                  onUpdateTextOverlay(
                    selectedTextOverlay.id,
                    { duration: Number(e.target.value) },
                    true
                  )
                }
                className="w-full accent-blue-500"
              />
            </div>
            <label className="space-y-1 block">
              <span className="text-[11px] text-slate-400">{t.animationLabel}</span>
              <select
                value={selectedTextOverlay.animation}
                onChange={(e) =>
                  onUpdateTextOverlay(
                    selectedTextOverlay.id,
                    { animation: e.target.value as TextOverlayItem['animation'] },
                    true
                  )
                }
                className="w-full px-2 py-1.5 rounded bg-[#0B0D12] border border-slate-700 text-xs text-slate-200"
              >
                <option value="none">{t.animNone}</option>
                <option value="fade">{t.animFade}</option>
                <option value="pop">{t.animPop}</option>
              </select>
            </label>
          </div>
        )}

        {/* SOUND ITEM INSPECTOR */}
        {selectedSound && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200 truncate">
              {t.soundFxLabel}: {selectedSound.name}
            </div>
            {selectedSound.reason && (
              <p className="text-[11px] text-slate-400">{selectedSound.reason}</p>
            )}
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.volumeLabel}</span>
                <span className="font-mono tabular-nums">{Math.round(selectedSound.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={1.5}
                step={0.05}
                value={selectedSound.volume}
                onChange={(e) =>
                  onUpdateSoundItem(selectedSound.id, { volume: Number(e.target.value) }, true)
                }
                className="w-full accent-blue-500"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.durationLabel}</span>
                <span className="font-mono tabular-nums">{selectedSound.duration.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={15}
                step={0.1}
                value={selectedSound.duration}
                onChange={(e) =>
                  onUpdateSoundItem(selectedSound.id, { duration: Number(e.target.value) }, true)
                }
                className="w-full accent-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const a = new Audio(selectedSound.url);
                a.volume = Math.min(1, selectedSound.volume);
                a.play().catch(() => undefined);
              }}
              className="w-full py-1.5 rounded bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5 text-blue-400" />
              <span>{t.previewSoundBtn}</span>
            </button>
          </div>
        )}

        {/* TRANSITION INSPECTOR */}
        {selectedTransition && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200 truncate">
              {t.transitionLabel}: {selectedTransition.name}
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.durationLabel}</span>
                <span className="font-mono tabular-nums">
                  {selectedTransition.duration.toFixed(2)}s
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1.5}
                step={0.05}
                value={selectedTransition.duration}
                onChange={(e) =>
                  onUpdateTransitionItem(selectedTransition.id, {
                    duration: Number(e.target.value),
                  })
                }
                className="w-full accent-blue-500"
              />
            </div>
            <button
              type="button"
              onClick={() => onApplyTransitionToAllCuts(selectedTransition)}
              className="w-full py-1.5 px-2.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/40 text-xs font-medium text-blue-200"
            >
              {t.applyAllCutsBtn}
            </button>
          </div>
        )}

        {/* SUBTITLE INSPECTOR */}
        {selectedSubtitle && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200">{t.subtitleSegTitle}</div>
            <textarea
              rows={3}
              value={selectedSubtitle.text}
              onChange={(e) => onUpdateSubtitle(selectedSubtitle.id, { text: e.target.value })}
              className="w-full p-2 rounded bg-[#0B0D12] border border-slate-700 text-xs text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.startSecLabel}</span>
                <input
                  type="number"
                  step={0.1}
                  min={0}
                  value={selectedSubtitle.start}
                  onChange={(e) =>
                    onUpdateSubtitle(selectedSubtitle.id, { start: Number(e.target.value) || 0 })
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.endSecLabel}</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.1}
                  value={selectedSubtitle.end}
                  onChange={(e) =>
                    onUpdateSubtitle(selectedSubtitle.id, { end: Number(e.target.value) || 1 })
                  }
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
            </div>
          </div>
        )}

        {/* DETECTED CUT INSPECTOR */}
        {selectedCut && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200 flex items-center gap-1.5">
              <Scissors className="w-3.5 h-3.5 text-rose-400" />
              <span>{t.adjustCutTitle}</span>
            </div>
            <p className="text-[11px] text-slate-400">{selectedCut.reason}</p>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.cutStartSecLabel}</span>
                <input
                  type="number"
                  step={0.02}
                  min={selectedCut.sourceStart}
                  max={selectedCut.cutEnd - 0.05}
                  value={selectedCut.cutStart}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateCut(selectedCut.id, {
                      cutStart: v,
                      duration: Math.max(0.05, Math.round((selectedCut.cutEnd - v) * 1000) / 1000),
                    });
                  }}
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.cutEndSecLabel}</span>
                <input
                  type="number"
                  step={0.02}
                  min={selectedCut.cutStart + 0.05}
                  max={selectedCut.sourceEnd}
                  value={selectedCut.cutEnd}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onUpdateCut(selectedCut.id, {
                      cutEnd: v,
                      duration: Math.max(0.05, Math.round((v - selectedCut.cutStart) * 1000) / 1000),
                    });
                  }}
                  className="w-full px-2 py-1 rounded bg-[#0B0D12] border border-slate-700 font-mono text-slate-200"
                />
              </label>
            </div>
            <button
              type="button"
              onClick={() => onPreviewCut(selectedCut)}
              className="w-full py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center justify-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{t.previewCutTransitionBtn}</span>
            </button>
          </div>
        )}

        {/* DEFAULT GLOBAL SUBTITLE STYLE INSPECTOR WHEN NOTHING SELECTED */}
        {!selection && (
          <div className="space-y-3">
            <div className="font-semibold text-slate-200">{t.subAppearanceTitle}</div>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[11px] text-slate-300">{t.showSubtitlesLabel}</span>
              <input
                type="checkbox"
                checked={project.subtitleStyle.enabled}
                onChange={(e) => onUpdateSubtitleStyle({ enabled: e.target.checked })}
                className="accent-blue-600"
              />
            </label>
            <div className="space-y-1">
              <span className="text-[11px] text-slate-400">{t.subtitlePresetLabel}</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'karaoke', label: t.subPresetKaraoke },
                    { id: 'box', label: t.subPresetBox },
                    { id: 'neon', label: t.subPresetNeon },
                    { id: 'classic', label: t.subPresetClassic },
                  ] as Array<{ id: SubtitleStylePreset; label: string }>
                ).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onUpdateSubtitleStyle({
                        preset: preset.id,
                        wordHighlight: preset.id === 'karaoke',
                        color: preset.id === 'box' ? '#111827' : '#FFFFFF',
                        highlightColor:
                          preset.id === 'neon'
                            ? '#38BDF8'
                            : preset.id === 'box'
                              ? '#FACC15'
                              : '#FACC15',
                      })
                    }
                    className={`py-1.5 px-2 rounded text-[11px] font-medium border text-left truncate ${
                      (project.subtitleStyle.preset ?? 'karaoke') === preset.id
                        ? 'bg-blue-600/25 border-blue-500 text-white'
                        : 'bg-[#0B0D12] border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] text-slate-400">{t.positionLabel}</span>
              <div className="grid grid-cols-3 gap-1 bg-[#0B0D12] p-1 rounded border border-slate-800">
                {(['top', 'center', 'bottom'] as const).map((pos) => (
                  <button
                    key={pos}
                    type="button"
                    onClick={() => onUpdateSubtitleStyle({ position: pos })}
                    className={`py-1 rounded text-[11px] ${
                      project.subtitleStyle.position === pos
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400'
                    }`}
                  >
                    {pos === 'top' ? t.posTop : pos === 'bottom' ? t.posBottom : t.posCenter}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-slate-400">{t.fontSizeLabel}</span>
                <span className="font-mono tabular-nums">{project.subtitleStyle.fontSize}px</span>
              </div>
              <input
                type="range"
                min={18}
                max={48}
                value={project.subtitleStyle.fontSize}
                onChange={(e) => onUpdateSubtitleStyle({ fontSize: Number(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.textColorLabel}</span>
                <input
                  type="color"
                  value={project.subtitleStyle.color}
                  onChange={(e) => onUpdateSubtitleStyle({ color: e.target.value })}
                  className="w-full h-7 rounded bg-[#0B0D12] border border-slate-700 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[11px] text-slate-400">{t.highlightColorLabel}</span>
                <input
                  type="color"
                  value={project.subtitleStyle.highlightColor || '#FACC15'}
                  onChange={(e) => onUpdateSubtitleStyle({ highlightColor: e.target.value })}
                  className="w-full h-7 rounded bg-[#0B0D12] border border-slate-700 cursor-pointer"
                />
              </label>
            </div>
            <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-800/70">
              {t.propertiesEmptyHint}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
