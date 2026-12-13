import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Magnet,
  Maximize2,
  Scissors,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  DetectedCutSegment,
  MediaAsset,
  OverlayTimelineItem,
  ProjectData,
  SoundTimelineItem,
  SubtitleSegment,
  TextOverlayItem,
  TimelineClip,
  TransitionTimelineItem,
} from '../types/editor';
import { formatTimecode } from '../lib/api';
import { useI18n } from '../lib/i18n';

export type TimelineSelection =
  | { kind: 'clip'; id: string }
  | { kind: 'overlay'; id: string }
  | { kind: 'text'; id: string }
  | { kind: 'sound'; id: string }
  | { kind: 'transition'; id: string }
  | { kind: 'subtitle'; id: string }
  | { kind: 'cut'; id: string }
  | null;

interface TimelinePanelProps {
  project: ProjectData;
  playhead: number;
  selection: TimelineSelection;
  onSelect: (sel: TimelineSelection) => void;
  onPlayheadChange: (t: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, commitHistory?: boolean) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayTimelineItem>, commitHistory?: boolean) => void;
  onUpdateTextOverlay: (id: string, patch: Partial<TextOverlayItem>, commitHistory?: boolean) => void;
  onUpdateSoundItem: (id: string, patch: Partial<SoundTimelineItem>, commitHistory?: boolean) => void;
  onRemoveBgm?: () => void;
  onOpenBreathCutModal?: () => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
}

const WaveformCanvas: React.FC<{
  peaks: number[];
  assetDuration: number;
  sourceStart: number;
  sourceEnd: number;
  widthPx: number;
  heightPx: number;
}> = ({ peaks, assetDuration, sourceStart, sourceEnd, widthPx, heightPx }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || widthPx <= 0 || heightPx <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(widthPx * dpr);
    canvas.height = Math.round(heightPx * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, widthPx, heightPx);

    if (!peaks || peaks.length === 0 || assetDuration <= 0) {
      ctx.fillStyle = 'rgba(148, 163, 184, 0.25)';
      ctx.fillRect(0, heightPx / 2 - 0.5, widthPx, 1);
      return;
    }

    const startIdx = Math.max(0, Math.floor((sourceStart / assetDuration) * peaks.length));
    const endIdx = Math.min(peaks.length, Math.ceil((sourceEnd / assetDuration) * peaks.length));
    const sliceLen = Math.max(1, endIdx - startIdx);
    const barCount = Math.max(8, Math.floor(widthPx / 3));
    const midY = heightPx / 2;

    ctx.fillStyle = '#60A5FA';
    for (let i = 0; i < barCount; i++) {
      const pIdx = startIdx + Math.floor((i / barCount) * sliceLen);
      const val = peaks[Math.min(peaks.length - 1, pIdx)] ?? 0;
      const barH = Math.max(2, val * (heightPx - 6));
      const x = (i / barCount) * widthPx;
      ctx.fillRect(x, midY - barH / 2, 2, barH);
    }
  }, [peaks, assetDuration, sourceStart, sourceEnd, widthPx, heightPx]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: `${widthPx}px`, height: `${heightPx}px` }}
      className="block pointer-events-none"
    />
  );
};

function getClipDur(clip: TimelineClip): number {
  return (clip.sourceEnd - clip.sourceStart) / Math.max(0.25, clip.speed ?? 1);
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  playhead,
  selection,
  onSelect,
  onPlayheadChange,
  onUpdateClip,
  onUpdateOverlay,
  onUpdateTextOverlay,
  onUpdateSoundItem,
  onRemoveBgm,
  onOpenBreathCutModal,
  onSplitAtPlayhead,
  onDeleteSelected,
}) => {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pxPerSec, setPxPerSec] = useState(64);
  const [snapEnabled, setSnapEnabled] = useState(true);

  const totalDuration = useMemo(() => {
    const maxClip = project.clips.reduce(
      (m, c) => Math.max(m, c.timelineStart + getClipDur(c)),
      0
    );
    const maxOv = (project.overlayItems ?? []).reduce(
      (m, o) => Math.max(m, o.timelineStart + o.duration),
      0
    );
    const maxTxt = (project.textOverlays ?? []).reduce(
      (m, x) => Math.max(m, x.timelineStart + x.duration),
      0
    );
    const maxSnd = (project.soundItems ?? []).reduce(
      (m, s) => Math.max(m, s.timelineStart + s.duration),
      0
    );
    return Math.max(10, maxClip + 4, maxOv + 2, maxTxt + 2, maxSnd + 2);
  }, [project.clips, project.overlayItems, project.textOverlays, project.soundItems]);

  const timelineWidthPx = Math.max(900, Math.round(totalDuration * pxPerSec));

  const assetMap = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const a of project.assets) map.set(a.id, a);
    return map;
  }, [project.assets]);

  // Compute snap targets (other clip boundaries + playhead + 0)
  const snapPoints = useMemo(() => {
    const pts = new Set<number>([0, playhead]);
    for (const c of project.clips) {
      pts.add(c.timelineStart);
      pts.add(c.timelineStart + getClipDur(c));
    }
    return [...pts];
  }, [project.clips, playhead]);

  const applySnap = useCallback(
    (time: number, ignorePoints: number[] = []): number => {
      const clamped = Math.max(0, time);
      if (!snapEnabled) return Math.round(clamped * 1000) / 1000;
      const thresholdSec = 8 / pxPerSec;
      for (const p of snapPoints) {
        if (ignorePoints.some((ip) => Math.abs(ip - p) < 0.001)) continue;
        if (Math.abs(clamped - p) <= thresholdSec) {
          return Math.round(p * 1000) / 1000;
        }
      }
      return Math.round(clamped * 1000) / 1000;
    },
    [snapEnabled, pxPerSec, snapPoints]
  );

  // Ruler scrubbing
  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const updateFromClientX = (clientX: number) => {
      const x = Math.max(0, clientX - rect.left);
      onPlayheadChange(Math.min(totalDuration, Math.round((x / pxPerSec) * 1000) / 1000));
    };
    updateFromClientX(e.clientX);

    const onMove = (ev: PointerEvent) => updateFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Generic drag handler for clips, trim handles, overlays, sounds
  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    onSelect({ kind: 'clip', id: clip.id });
    const startX = e.clientX;
    const origTimelineStart = clip.timelineStart;
    const origSourceStart = clip.sourceStart;
    const origSourceEnd = clip.sourceEnd;
    const spd = Math.max(0.25, clip.speed ?? 1);
    const assetDur = assetMap.get(clip.assetId)?.duration ?? origSourceEnd;

    let latestPatch: Partial<TimelineClip> = {};

    const onMove = (ev: PointerEvent) => {
      const dxSec = (ev.clientX - startX) / pxPerSec;
      const dxSourceSec = dxSec * spd;
      if (mode === 'move') {
        const nextStart = applySnap(Math.max(0, origTimelineStart + dxSec), [
          origTimelineStart,
          origTimelineStart + (origSourceEnd - origSourceStart) / spd,
        ]);
        latestPatch = { timelineStart: nextStart };
        onUpdateClip(clip.id, latestPatch, false);
      } else if (mode === 'trim-left') {
        const maxTrim = origSourceEnd - origSourceStart - 0.15;
        const deltaSource = Math.max(-origSourceStart, Math.min(maxTrim, dxSourceSec));
        latestPatch = {
          sourceStart: Math.round((origSourceStart + deltaSource) * 1000) / 1000,
          timelineStart: Math.max(
            0,
            Math.round((origTimelineStart + deltaSource / spd) * 1000) / 1000
          ),
        };
        onUpdateClip(clip.id, latestPatch, false);
      } else {
        const minEnd = origSourceStart + 0.15;
        const nextEnd = Math.max(minEnd, Math.min(assetDur, origSourceEnd + dxSourceSec));
        latestPatch = { sourceEnd: Math.round(nextEnd * 1000) / 1000 };
        onUpdateClip(clip.id, latestPatch, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (Object.keys(latestPatch).length > 0) {
        onUpdateClip(clip.id, latestPatch, true);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startOverlayDrag = (
    e: React.PointerEvent,
    ov: OverlayTimelineItem,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    onSelect({ kind: 'overlay', id: ov.id });
    const startX = e.clientX;
    const origStart = ov.timelineStart;
    const origDur = ov.duration;
    let latestPatch: Partial<OverlayTimelineItem> = {};

    const onMove = (ev: PointerEvent) => {
      const dxSec = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        latestPatch = { timelineStart: applySnap(Math.max(0, origStart + dxSec)) };
      } else {
        latestPatch = { duration: Math.max(0.3, Math.round((origDur + dxSec) * 100) / 100) };
      }
      onUpdateOverlay(ov.id, latestPatch, false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (Object.keys(latestPatch).length > 0) onUpdateOverlay(ov.id, latestPatch, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startSoundDrag = (
    e: React.PointerEvent,
    item: SoundTimelineItem,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    onSelect({ kind: 'sound', id: item.id });
    const startX = e.clientX;
    const origStart = item.timelineStart;
    const origDur = item.duration;
    let latestPatch: Partial<SoundTimelineItem> = {};

    const onMove = (ev: PointerEvent) => {
      const dxSec = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        latestPatch = { timelineStart: applySnap(Math.max(0, origStart + dxSec)) };
      } else {
        latestPatch = { duration: Math.max(0.2, Math.round((origDur + dxSec) * 100) / 100) };
      }
      onUpdateSoundItem(item.id, latestPatch, false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (Object.keys(latestPatch).length > 0) onUpdateSoundItem(item.id, latestPatch, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const startTextOverlayDrag = (
    e: React.PointerEvent,
    txt: TextOverlayItem,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    onSelect({ kind: 'text', id: txt.id });
    const startX = e.clientX;
    const origStart = txt.timelineStart;
    const origDur = txt.duration;
    let latestPatch: Partial<TextOverlayItem> = {};

    const onMove = (ev: PointerEvent) => {
      const dxSec = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        latestPatch = { timelineStart: applySnap(Math.max(0, origStart + dxSec)) };
      } else {
        latestPatch = { duration: Math.max(0.3, Math.round((origDur + dxSec) * 100) / 100) };
      }
      onUpdateTextOverlay(txt.id, latestPatch, false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (Object.keys(latestPatch).length > 0) onUpdateTextOverlay(txt.id, latestPatch, true);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const tickStepSec = pxPerSec >= 110 ? 1 : pxPerSec >= 55 ? 2 : pxPerSec >= 28 ? 5 : 10;
  const ticks: number[] = [];
  for (let t = 0; t <= totalDuration; t += tickStepSec) {
    ticks.push(t);
  }

  // Map detected cuts onto timeline position for visual inspection
  const timelineCutMarkers = useMemo(() => {
    const markers: Array<{ cut: DetectedCutSegment; tStart: number; tEnd: number }> = [];
    for (const cut of project.detectedCuts) {
      if (cut.applied) continue;
      for (const clip of project.clips) {
        const spd = Math.max(0.25, clip.speed ?? 1);
        if (cut.cutEnd > clip.sourceStart && cut.cutStart < clip.sourceEnd) {
          const overlapStart = Math.max(cut.cutStart, clip.sourceStart);
          const overlapEnd = Math.min(cut.cutEnd, clip.sourceEnd);
          const tStart = clip.timelineStart + (overlapStart - clip.sourceStart) / spd;
          const tEnd = clip.timelineStart + (overlapEnd - clip.sourceStart) / spd;
          if (tEnd > tStart + 0.02) {
            markers.push({ cut, tStart, tEnd });
          }
        }
      }
    }
    return markers;
  }, [project.detectedCuts, project.clips]);

  const handleFitZoom = () => {
    const containerW = (scrollRef.current?.clientWidth ?? 900) - 160;
    const fitPx = Math.max(20, Math.min(180, Math.floor(containerW / Math.max(4, totalDuration))));
    setPxPerSec(fitPx);
  };

  const cutColorClass = (c: DetectedCutSegment) => {
    if (c.classification === 'natural_breath' && !c.approved) {
      return 'bg-emerald-500/25 border-emerald-400/60';
    }
    if (c.classification === 'sentence_end' && !c.approved) {
      return 'bg-amber-500/20 border-amber-400/60';
    }
    if (c.classification === 'filler_word' || c.classification === 'repeated_speech') {
      return 'bg-violet-500/35 border-violet-400/80';
    }
    return c.approved
      ? 'bg-rose-500/35 border-rose-400/80'
      : 'bg-slate-500/20 border-slate-500/50';
  };

  return (
    <div className="flex flex-col h-full bg-[#0F1219] border-t border-slate-800/90 select-none">
      {/* Timeline Action Bar */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#141822] border-b border-slate-800/80 gap-4">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onSplitAtPlayhead}
            disabled={project.clips.length === 0}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#1C2230] hover:bg-[#252D40] disabled:opacity-40 border border-slate-700/70 rounded-md transition-colors whitespace-nowrap"
            title={t.splitTitle}
          >
            <Scissors className="w-3.5 h-3.5 text-blue-400" />
            <span>{t.splitBtn}</span>
          </button>

          <button
            type="button"
            onClick={onDeleteSelected}
            disabled={!selection || selection.kind === 'cut'}
            className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-200 bg-[#1C2230] hover:bg-rose-950/60 hover:text-rose-200 disabled:opacity-40 border border-slate-700/70 rounded-md transition-colors whitespace-nowrap"
            title={t.deleteSelectedTitle}
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{t.deleteBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              snapEnabled
                ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                : 'bg-[#1C2230] text-slate-400 border-slate-700/70'
            }`}
            title={t.snapTitle}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>{t.snapBtn}</span>
          </button>

          {onOpenBreathCutModal && (
            <button
              type="button"
              onClick={onOpenBreathCutModal}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-blue-200 bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 rounded-md transition-colors whitespace-nowrap"
            >
              <Scissors className="w-3.5 h-3.5 text-blue-400" />
              <span>{t.breathModalBtn}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="hidden md:inline font-mono tabular-nums text-[11px] text-slate-400">
            {project.clips.length} {t.clipsLabel} · {project.subtitles.length} {t.subtitlesLabel} · {timelineCutMarkers.length} {t.detectedCutsLabel}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPxPerSec((p) => Math.max(18, Math.round(p * 0.8)))}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            title={t.zoomOutTitle}
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={18}
            max={220}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            className="w-20 accent-blue-500 cursor-pointer"
            aria-label="Timeline zoom"
          />
          <button
            type="button"
            onClick={() => setPxPerSec((p) => Math.min(220, Math.round(p * 1.25)))}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            title={t.zoomInTitle}
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleFitZoom}
            className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
            title={t.fitTitle}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Multi-Track Area */}
      <div ref={scrollRef} className="flex-1 overflow-auto relative">
        <div className="flex min-h-full" style={{ width: `${timelineWidthPx + 132}px` }}>
          {/* Sticky Left Track Labels */}
          <div className="sticky left-0 z-20 w-[132px] shrink-0 bg-[#121620] border-r border-slate-800/90 flex flex-col">
            <div className="h-7 border-b border-slate-800/80 px-2.5 flex items-center text-[11px] font-mono text-slate-400 tabular-nums">
              {formatTimecode(playhead)}
            </div>
            <div className="h-9 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-slate-300">
              {t.trackOverlays}
            </div>
            <div className="h-8 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-pink-200">
              {t.trackTextOverlays}
            </div>
            <div className="h-14 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-slate-200">
              {t.trackMainVideo}
            </div>
            <div className="h-12 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-slate-300">
              {t.trackWaveform}
            </div>
            <div className="h-9 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-slate-300">
              {t.trackSubtitles}
            </div>
            <div className="h-9 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-slate-300">
              {t.trackSoundFx}
            </div>
            <div className="h-8 border-b border-slate-800/60 px-2.5 flex items-center text-[11px] font-medium text-emerald-200">
              {t.trackBgm}
            </div>
            <div className="h-8 px-2.5 flex items-center text-[11px] font-medium text-slate-300">
              {t.trackTransitions}
            </div>
          </div>

          {/* Tracks Grid */}
          <div className="relative flex-1" style={{ width: `${timelineWidthPx}px` }}>
            {/* Time Ruler */}
            <div
              onPointerDown={handleRulerPointerDown}
              className="h-7 border-b border-slate-800/80 bg-[#11151E] relative cursor-pointer"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-slate-700/60 pl-1 text-[10px] font-mono tabular-nums text-slate-400 flex items-center"
                  style={{ left: `${t * pxPerSec}px` }}
                >
                  {formatTimecode(t)}
                </div>
              ))}
            </div>

            {/* Track 1: Overlays (Images & B-Roll Video) */}
            <div className="h-9 border-b border-slate-800/60 relative bg-[#0D1017]">
              {(project.overlayItems ?? []).map((ov) => {
                const isSel = selection?.kind === 'overlay' && selection.id === ov.id;
                const wPx = Math.max(24, ov.duration * pxPerSec);
                return (
                  <div
                    key={ov.id}
                    onPointerDown={(e) => startOverlayDrag(e, ov, 'move')}
                    className={`absolute top-1 bottom-1 rounded cursor-grab active:cursor-grabbing flex items-center px-2 text-[11px] font-medium truncate border ${
                      isSel
                        ? 'bg-amber-600/35 border-amber-400 text-amber-100'
                        : 'bg-amber-900/30 border-amber-700/60 text-amber-200 hover:border-amber-500'
                    }`}
                    style={{ left: `${ov.timelineStart * pxPerSec}px`, width: `${wPx}px` }}
                  >
                    <span className="truncate">{ov.name}</span>
                    <div
                      onPointerDown={(e) => startOverlayDrag(e, ov, 'resize')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-amber-400/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 1b: Floating Text & Stickers */}
            <div className="h-8 border-b border-slate-800/60 relative bg-[#0C0F16]">
              {(project.textOverlays ?? []).map((txt) => {
                const isSel = selection?.kind === 'text' && selection.id === txt.id;
                const wPx = Math.max(26, txt.duration * pxPerSec);
                return (
                  <div
                    key={txt.id}
                    onPointerDown={(e) => startTextOverlayDrag(e, txt, 'move')}
                    className={`absolute top-1 bottom-1 rounded cursor-grab active:cursor-grabbing flex items-center px-2 text-[11px] font-medium truncate border ${
                      isSel
                        ? 'bg-pink-600/40 border-pink-400 text-pink-100'
                        : 'bg-pink-950/50 border-pink-800/70 text-pink-200 hover:border-pink-500'
                    }`}
                    style={{ left: `${txt.timelineStart * pxPerSec}px`, width: `${wPx}px` }}
                  >
                    <span className="truncate">{txt.text}</span>
                    <div
                      onPointerDown={(e) => startTextOverlayDrag(e, txt, 'resize')}
                      className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-pink-400/60"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 2: Main Video Clips + Detected Cuts */}
            <div className="h-14 border-b border-slate-800/60 relative bg-[#0B0E14]">
              {project.clips.map((clip) => {
                const spd = Math.max(0.25, clip.speed ?? 1);
                const dur = getClipDur(clip);
                const wPx = Math.max(18, dur * pxPerSec);
                const isSel = selection?.kind === 'clip' && selection.id === clip.id;
                return (
                  <div
                    key={clip.id}
                    onPointerDown={(e) => startClipDrag(e, clip, 'move')}
                    className={`absolute top-1.5 bottom-1.5 rounded-md cursor-grab active:cursor-grabbing overflow-hidden border transition-colors ${
                      isSel
                        ? 'bg-blue-600/30 border-blue-400 ring-1 ring-blue-400/50'
                        : 'bg-[#1B2436] border-slate-700 hover:border-slate-500'
                    }`}
                    style={{
                      left: `${clip.timelineStart * pxPerSec}px`,
                      width: `${wPx}px`,
                    }}
                  >
                    {/* Left trim handle */}
                    <div
                      onPointerDown={(e) => startClipDrag(e, clip, 'trim-left')}
                      className="absolute left-0 top-0 bottom-0 w-2 bg-blue-400/30 hover:bg-blue-400 cursor-ew-resize z-10"
                      title="Drag to trim start"
                    />
                    <div className="px-3 py-1 flex items-center justify-between h-full">
                      <span className="text-xs font-medium text-slate-100 truncate">
                        {clip.label}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-300/80 ml-2 shrink-0">
                        {Math.abs(spd - 1) > 0.01 ? `${spd.toFixed(2)}x · ` : ''}
                        {dur.toFixed(1)}s
                      </span>
                    </div>
                    {/* Right trim handle */}
                    <div
                      onPointerDown={(e) => startClipDrag(e, clip, 'trim-right')}
                      className="absolute right-0 top-0 bottom-0 w-2 bg-blue-400/30 hover:bg-blue-400 cursor-ew-resize z-10"
                      title="Drag to trim end"
                    />
                  </div>
                );
              })}

              {/* Visual Silence/Breath/Filler Cut Regions */}
              {timelineCutMarkers.map(({ cut, tStart, tEnd }) => {
                const wPx = Math.max(4, (tEnd - tStart) * pxPerSec);
                const isSel = selection?.kind === 'cut' && selection.id === cut.id;
                return (
                  <button
                    key={cut.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ kind: 'cut', id: cut.id });
                      onPlayheadChange(tStart);
                    }}
                    title={`${cut.classification.replace('_', ' ')}: ${cut.reason}`}
                    className={`absolute top-1 bottom-1 border rounded-sm z-10 ${cutColorClass(cut)} ${
                      isSel ? 'ring-2 ring-white' : ''
                    }`}
                    style={{ left: `${tStart * pxPerSec}px`, width: `${wPx}px` }}
                  />
                );
              })}
            </div>

            {/* Track 3: Real PCM Waveform Visualization */}
            <div className="h-12 border-b border-slate-800/60 relative bg-[#0A0D13]">
              {project.clips.map((clip) => {
                const asset = assetMap.get(clip.assetId);
                const dur = getClipDur(clip);
                const wPx = Math.max(12, dur * pxPerSec);
                return (
                  <div
                    key={`wf-${clip.id}`}
                    className="absolute top-1 bottom-1 overflow-hidden rounded bg-[#111726]/80 border border-slate-800/80"
                    style={{
                      left: `${clip.timelineStart * pxPerSec}px`,
                      width: `${wPx}px`,
                    }}
                  >
                    <WaveformCanvas
                      peaks={asset?.waveformPeaks ?? []}
                      assetDuration={asset?.duration ?? dur}
                      sourceStart={clip.sourceStart}
                      sourceEnd={clip.sourceEnd}
                      widthPx={wPx}
                      heightPx={38}
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 4: Subtitles */}
            <div className="h-9 border-b border-slate-800/60 relative bg-[#0D1017]">
              {project.subtitles.map((sub: SubtitleSegment) => {
                const wPx = Math.max(20, (sub.end - sub.start) * pxPerSec);
                const isSel = selection?.kind === 'subtitle' && selection.id === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      onSelect({ kind: 'subtitle', id: sub.id });
                      onPlayheadChange(sub.start);
                    }}
                    className={`absolute top-1 bottom-1 px-1.5 rounded text-[11px] truncate text-left border ${
                      isSel
                        ? 'bg-emerald-600/35 border-emerald-400 text-emerald-100'
                        : 'bg-emerald-950/40 border-emerald-800/70 text-emerald-200 hover:border-emerald-500'
                    }`}
                    style={{ left: `${sub.start * pxPerSec}px`, width: `${wPx}px` }}
                  >
                    {sub.text}
                  </button>
                );
              })}
            </div>

            {/* Track 5: Sound Effects */}
            <div className="h-9 border-b border-slate-800/60 relative bg-[#0B0E14]">
              {(project.soundItems ?? []).map((item) => {
                const wPx = Math.max(22, item.duration * pxPerSec);
                const isSel = selection?.kind === 'sound' && selection.id === item.id;
                return (
                  <div
                    key={item.id}
                    onPointerDown={(e) => startSoundDrag(e, item, 'move')}
                    className={`absolute top-1 bottom-1 px-2 rounded cursor-grab active:cursor-grabbing flex items-center text-[11px] truncate border ${
                      isSel
                        ? 'bg-cyan-600/35 border-cyan-400 text-cyan-100'
                        : 'bg-cyan-950/40 border-cyan-800/70 text-cyan-200 hover:border-cyan-500'
                    }`}
                    style={{ left: `${item.timelineStart * pxPerSec}px`, width: `${wPx}px` }}
                  >
                    <span className="truncate">{item.name}</span>
                    <div
                      onPointerDown={(e) => startSoundDrag(e, item, 'resize')}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-cyan-400"
                    />
                  </div>
                );
              })}
            </div>

            {/* Track 5b: BGM & Auto-Ducking */}
            <div className="h-8 border-b border-slate-800/60 relative bg-[#0B0E14]">
              {project.bgmTrack && (
                <div
                  className="absolute top-1 bottom-1 left-0 rounded bg-emerald-950/60 border border-emerald-700/70 px-2.5 flex items-center justify-between text-[10px] text-emerald-200"
                  style={{
                    width: `${Math.max(
                      120,
                      Math.round(
                        Math.max(
                          4,
                          project.clips.reduce(
                            (m, c) => Math.max(m, c.timelineStart + getClipDur(c)),
                            0
                          )
                        ) * pxPerSec
                      )
                    )}px`,
                  }}
                >
                  <span className="truncate">
                    {project.bgmTrack.name} · {Math.round(project.bgmTrack.volume * 100)}%
                    {project.bgmTrack.duckingEnabled ? ' · Auto-Duck' : ''}
                  </span>
                  {onRemoveBgm && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveBgm();
                      }}
                      className="ml-2 text-emerald-300 hover:text-rose-300 shrink-0"
                      title={t.removeBgmBtn}
                    >
                      ×
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Track 6: Transitions */}
            <div className="h-8 relative bg-[#0D1017]">
              {(project.transitionItems ?? []).map((tr: TransitionTimelineItem) => {
                const isSel = selection?.kind === 'transition' && selection.id === tr.id;
                const wPx = Math.max(26, tr.duration * pxPerSec);
                const leftPx = Math.max(0, tr.timelineTime * pxPerSec - wPx / 2);
                return (
                  <button
                    key={tr.id}
                    type="button"
                    onClick={() => {
                      onSelect({ kind: 'transition', id: tr.id });
                      onPlayheadChange(tr.timelineTime);
                    }}
                    className={`absolute top-1 bottom-1 px-1.5 rounded text-[10px] font-medium truncate border ${
                      isSel
                        ? 'bg-indigo-600/50 border-indigo-400 text-white'
                        : 'bg-indigo-950/60 border-indigo-700/70 text-indigo-200 hover:border-indigo-400'
                    }`}
                    style={{ left: `${leftPx}px`, width: `${wPx}px` }}
                  >
                    {tr.name}
                  </button>
                );
              })}
            </div>

            {/* Playhead Needle */}
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-blue-400 pointer-events-none z-30"
              style={{ left: `${playhead * pxPerSec}px` }}
            >
              <div className="w-3 h-3 -ml-[5px] bg-blue-500 rotate-45 -mt-1 rounded-[1px]" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
