import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Scissors,
  Sparkles,
} from 'lucide-react';
import type {
  DetectedCutSegment,
  ProjectData,
  TimelineClip,
  ZoomKeyframe,
} from '../types/editor';
import { formatTimecode } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface VideoPreviewProps {
  project: ProjectData;
  playhead: number;
  isPlaying: boolean;
  previewCutRange: { start: number; end: number; label: string } | null;
  onPlayheadChange: (t: number) => void;
  onTogglePlay: (playing?: boolean) => void;
  onClearCutPreview: () => void;
  onAspectRatioChange: (ratio: ProjectData['aspectRatio']) => void;
}

function interpolateZoom(keyframes: ZoomKeyframe[], localTime: number): {
  scale: number;
  x: number;
  y: number;
} {
  if (!keyframes || keyframes.length === 0) return { scale: 1, x: 50, y: 50 };
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  if (localTime <= sorted[0].time) return sorted[0];
  if (localTime >= sorted[sorted.length - 1].time) return sorted[sorted.length - 1];

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.time && localTime <= b.time) {
      const span = Math.max(0.001, b.time - a.time);
      let t = (localTime - a.time) / span;
      if (a.easing === 'ease-in-out') {
        t = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      } else if (a.easing === 'ease-out') {
        t = 1 - Math.pow(1 - t, 2);
      }
      return {
        scale: a.scale + (b.scale - a.scale) * t,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
  }
  return { scale: 1, x: 50, y: 50 };
}

export const VideoPreview: React.FC<VideoPreviewProps> = ({
  project,
  playhead,
  isPlaying,
  previewCutRange,
  onPlayheadChange,
  onTogglePlay,
  onClearCutPreview,
  onAspectRatioChange,
}) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);
  const soundAudioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());
  const triggeredSoundIds = useRef<Set<string>>(new Set());
  const [muted, setMuted] = useState(false);
  const [previewQuality, setPreviewQuality] = useState<'Full' | 'Half'>('Full');
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(performance.now());

  const sortedClips = useMemo(
    () => [...project.clips].sort((a, b) => a.timelineStart - b.timelineStart),
    [project.clips]
  );

  const getClipTimelineDur = (c: TimelineClip) => {
    const speed = Math.max(0.5, Math.min(3.0, c.speed ?? 1.0));
    return (c.sourceEnd - c.sourceStart) / speed;
  };

  const totalDuration = useMemo(() => {
    const clipEnd = sortedClips.reduce(
      (max, c) => Math.max(max, c.timelineStart + getClipTimelineDur(c)),
      0
    );
    return Math.max(0.1, clipEnd);
  }, [sortedClips]);

  const activeClip: TimelineClip | null = useMemo(() => {
    for (const c of sortedClips) {
      const dur = getClipTimelineDur(c);
      if (playhead >= c.timelineStart - 0.02 && playhead <= c.timelineStart + dur + 0.02) {
        return c;
      }
    }
    return sortedClips[0] ?? null;
  }, [sortedClips, playhead]);

  const activeAsset = useMemo(
    () => project.assets.find((a) => a.id === activeClip?.assetId) ?? null,
    [project.assets, activeClip]
  );

  // Sync HTML5 video source, playbackRate, and time when scrubbed or clip changes
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !activeClip || !activeAsset) return;

    const targetSrc = activeAsset.url;
    if (!v.src.endsWith(targetSrc)) {
      v.src = targetSrc;
      v.load();
    }

    const speed = Math.max(0.5, Math.min(3.0, activeClip.speed ?? 1.0));
    if (Math.abs(v.playbackRate - speed) > 0.02) {
      v.playbackRate = speed;
    }

    const localTimelineOffset = Math.max(
      0,
      Math.min(getClipTimelineDur(activeClip), playhead - activeClip.timelineStart)
    );
    const desiredSourceTime = Math.min(
      activeClip.sourceEnd,
      activeClip.sourceStart + localTimelineOffset * speed
    );

    if (Math.abs(v.currentTime - desiredSourceTime) > (isPlaying ? 0.25 : 0.06)) {
      try {
        v.currentTime = desiredSourceTime;
      } catch {
        // Ignore seek before metadata ready
      }
    }

    v.muted = muted || activeClip.muted;
    v.volume = Math.max(0, Math.min(1, activeClip.volume ?? 1));
  }, [activeClip, activeAsset, playhead, isPlaying, muted]);

  // Sync BGM audio element with playback + live audio ducking when speaking
  useEffect(() => {
    const bgm = project.bgmTrack;
    if (!bgm || !bgm.url) {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current = null;
      }
      return;
    }

    let aud = bgmAudioRef.current;
    if (!aud || !aud.src.endsWith(bgm.url)) {
      if (aud) aud.pause();
      aud = new Audio(bgm.url);
      bgmAudioRef.current = aud;
    }
    aud.loop = bgm.loop;
    aud.muted = muted;

    const voiceActive = Boolean(activeClip && !activeClip.muted);
    const baseVol = Math.max(0, Math.min(1, bgm.volume ?? 0.35));
    const duckFactor =
      bgm.duckingEnabled && voiceActive
        ? Math.max(0.12, 1 - (bgm.duckingAmount ?? 0.65))
        : 1;
    aud.volume = Math.max(0, Math.min(1, baseVol * duckFactor));

    if (!isPlaying) {
      aud.pause();
    } else {
      if (aud.duration && Number.isFinite(aud.duration) && aud.duration > 0) {
        const desiredBgmTime = bgm.loop ? playhead % aud.duration : Math.min(aud.duration, playhead);
        if (Math.abs(aud.currentTime - desiredBgmTime) > 0.35) {
          try {
            aud.currentTime = desiredBgmTime;
          } catch {
            // Ignore seek before metadata
          }
        }
      }
      if (aud.paused) {
        aud.play().catch(() => undefined);
      }
    }
  }, [project.bgmTrack, isPlaying, playhead, muted, activeClip]);

  useEffect(() => {
    return () => {
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current = null;
      }
    };
  }, []);

  // Playback engine driven by requestAnimationFrame so multi-clip cuts & overlays stay frame-accurate
  useEffect(() => {
    const v = videoRef.current;
    if (!isPlaying) {
      if (v && !v.paused) v.pause();
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      triggeredSoundIds.current.clear();
      soundAudioRefs.current.forEach((a) => {
        a.pause();
        a.currentTime = 0;
      });
      return;
    }

    lastFrameRef.current = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      let nextTime = playhead + dt;

      // If previewing a specific detected silence/breath cut, skip cleanly across the cut window
      if (previewCutRange) {
        const winStart = Math.max(0, previewCutRange.start - 1.2);
        const winEnd = Math.min(totalDuration, previewCutRange.end + 1.2);
        if (nextTime >= previewCutRange.start && nextTime < previewCutRange.end) {
          nextTime = previewCutRange.end;
        }
        if (nextTime >= winEnd) {
          onTogglePlay(false);
          onPlayheadChange(winStart);
          onClearCutPreview();
          return;
        }
      }

      // Advance past gaps between clips
      const inAnyClip = sortedClips.find((c) => {
        const dur = getClipTimelineDur(c);
        return nextTime >= c.timelineStart && nextTime < c.timelineStart + dur;
      });

      if (!inAnyClip) {
        const nextClip = sortedClips.find((c) => c.timelineStart > nextTime);
        if (nextClip) {
          nextTime = nextClip.timelineStart;
        } else if (nextTime >= totalDuration) {
          onTogglePlay(false);
          onPlayheadChange(0);
          return;
        }
      }

      // Sync video element play state
      if (v && activeClip && activeAsset) {
        if (v.paused) {
          v.play().catch(() => undefined);
        }
      }

      // Trigger sound effects on timeline
      for (const sItem of project.soundItems) {
        if (
          nextTime >= sItem.timelineStart &&
          nextTime <= sItem.timelineStart + 0.12 &&
          !triggeredSoundIds.current.has(sItem.id)
        ) {
          triggeredSoundIds.current.add(sItem.id);
          let aud = soundAudioRefs.current.get(sItem.id);
          if (!aud) {
            aud = new Audio(sItem.url);
            soundAudioRefs.current.set(sItem.id, aud);
          }
          aud.volume = Math.max(0, Math.min(1, sItem.volume));
          aud.currentTime = 0;
          aud.play().catch(() => undefined);
        }
      }

      onPlayheadChange(nextTime);
      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [
    isPlaying,
    playhead,
    sortedClips,
    totalDuration,
    activeClip,
    activeAsset,
    previewCutRange,
    project.soundItems,
    onPlayheadChange,
    onTogglePlay,
    onClearCutPreview,
  ]);

  const activeZoom = useMemo(() => {
    if (!activeClip) return { scale: 1, x: 50, y: 50 };
    const localTime = Math.max(0, playhead - activeClip.timelineStart);
    return interpolateZoom(activeClip.zoomKeyframes ?? [], localTime);
  }, [activeClip, playhead]);

  const activeSubtitle = useMemo(() => {
    if (!project.subtitleStyle.enabled) return null;
    return (
      project.subtitles.find((s) => playhead >= s.start && playhead <= s.end) ?? null
    );
  }, [project.subtitles, project.subtitleStyle.enabled, playhead]);

  const activeOverlays = useMemo(
    () =>
      (project.overlayItems ?? []).filter(
        (o) => playhead >= o.timelineStart && playhead <= o.timelineStart + o.duration
      ),
    [project.overlayItems, playhead]
  );

  const activeTextOverlays = useMemo(
    () =>
      (project.textOverlays ?? []).filter(
        (tx) => playhead >= tx.timelineStart && playhead <= tx.timelineStart + tx.duration
      ),
    [project.textOverlays, playhead]
  );

  const activeTransition = useMemo(
    () =>
      (project.transitionItems ?? []).find(
        (t) => Math.abs(playhead - t.timelineTime) <= t.duration / 2
      ) ?? null,
    [project.transitionItems, playhead]
  );

  const videoCssFilter = useMemo(() => {
    const cg = project.colorGrade;
    if (!cg) return undefined;
    const br = 1 + (cg.brightness ?? 0) * 1.4;
    const ct = cg.contrast ?? 1;
    const sat = cg.saturation ?? 1;
    const warm = cg.warmth ?? 0;
    const sepia = warm > 0 ? warm * 0.45 : 0;
    const hue = warm < 0 ? warm * 35 : 0;
    return `brightness(${br.toFixed(2)}) contrast(${ct.toFixed(2)}) saturate(${sat.toFixed(2)}) sepia(${sepia.toFixed(2)}) hue-rotate(${hue.toFixed(1)}deg)`;
  }, [project.colorGrade]);

  const reframeX = project.colorGrade?.reframeX ?? 0;
  const useSmartCrop = Math.abs(reframeX) > 0.5;

  const frameAspectClass =
    project.aspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[380px] lg:max-h-[430px]'
      : project.aspectRatio === '1:1'
        ? 'aspect-square max-h-[380px] lg:max-h-[420px]'
        : 'aspect-video w-full max-w-[660px]';

  const jumpToNextClip = (dir: -1 | 1) => {
    const boundaries = sortedClips.map((c) => c.timelineStart);
    if (dir > 0) {
      const next = boundaries.find((b) => b > playhead + 0.05);
      onPlayheadChange(next ?? totalDuration);
    } else {
      const prev = [...boundaries].reverse().find((b) => b < playhead - 0.05);
      onPlayheadChange(prev ?? 0);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0E1118] border-x border-slate-800/80 select-none">
      {/* Top Preview Info Strip */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800/80 bg-[#121620]">
        <div className="flex items-center gap-3 text-xs text-slate-400">
          <span className="font-medium text-slate-200">{t.monitorLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {activeAsset ? `${activeAsset.width}×${activeAsset.height} · ${activeAsset.fps} fps` : t.noVideoLoaded}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#0B0D12] border border-slate-800 rounded-md p-0.5">
            {(['9:16', '16:9', '1:1'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => onAspectRatioChange(ratio)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  project.aspectRatio === ratio
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {ratio}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPreviewQuality((q) => (q === 'Full' ? 'Half' : 'Full'))}
            className="px-2 py-1 text-[11px] font-medium text-slate-300 bg-[#191E2B] hover:bg-[#23293A] border border-slate-700/70 rounded-md whitespace-nowrap"
          >
            {t.qualityLabel}: {previewQuality === 'Full' ? t.qualityFull : t.qualityHalf}
          </button>
        </div>
      </div>

      {/* Cut Preview Alert Strip */}
      {previewCutRange && (
        <div className="flex items-center justify-between px-4 py-1.5 bg-blue-950/60 border-b border-blue-500/30 text-xs text-blue-200">
          <span className="flex items-center gap-2 truncate">
            <Scissors className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>{t.previewingCut} {previewCutRange.label}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              onTogglePlay(false);
              onClearCutPreview();
            }}
            className="text-blue-300 hover:text-white font-medium whitespace-nowrap ml-3"
          >
            {t.stopPreview}
          </button>
        </div>
      )}

      {/* Center Canvas */}
      <div className="flex-1 flex items-center justify-center p-4 min-h-0 overflow-hidden bg-[#090B0F]">
        <div
          className={`relative bg-black rounded-lg overflow-hidden border border-slate-800 shadow-2xl flex items-center justify-center ${frameAspectClass}`}
        >
          {activeAsset ? (
            <video
              ref={videoRef}
              className={`w-full h-full transition-transform duration-75 ${
                useSmartCrop ? 'object-cover' : 'object-contain'
              } ${previewQuality === 'Half' ? 'opacity-95' : ''}`}
              style={{
                transform: `scale(${activeZoom.scale})`,
                transformOrigin: `${activeZoom.x}% ${activeZoom.y}%`,
                objectPosition: useSmartCrop ? `${Math.max(0, Math.min(100, 50 + reframeX))}% 50%` : 'center',
                filter: videoCssFilter,
              }}
              playsInline
              preload="auto"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-center px-6 py-12 text-slate-500">
              <Sparkles className="w-8 h-8 mb-2 text-slate-600" />
              <p className="text-sm font-medium text-slate-300">{t.noVideoOnTimeline}</p>
              <p className="text-xs text-slate-500 mt-1 max-w-[220px]">
                {t.uploadToStartHint}
              </p>
            </div>
          )}

          {/* Active Image / Video Overlays */}
          {activeOverlays.map((ov) => (
            <div
              key={ov.id}
              className="absolute pointer-events-none"
              style={{
                left: `${ov.x}%`,
                top: `${ov.y}%`,
                width: `${Math.round(ov.scale * 100)}%`,
                opacity: ov.opacity,
                transform: 'translate(-50%, -50%)',
              }}
            >
              {ov.mediaType === 'image' ? (
                <img
                  src={ov.url}
                  alt={ov.name}
                  className="w-full h-auto rounded shadow-lg"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <video
                  src={ov.url}
                  muted
                  autoPlay
                  loop
                  playsInline
                  className="w-full h-auto rounded shadow-lg"
                />
              )}
            </div>
          ))}

          {/* Active Floating Text & Sticker Overlays */}
          {activeTextOverlays.map((tx) => {
            const elapsed = playhead - tx.timelineStart;
            const popScale =
              tx.animation === 'pop' && elapsed < 0.16 ? 0.8 + (elapsed / 0.16) * 0.25 : 1;
            const fadeOpacity =
              tx.animation === 'fade' && elapsed < 0.2 ? elapsed / 0.2 : 1;
            const hexBg = tx.bgColor || '#0B0D12';
            const r = parseInt(hexBg.slice(1, 3) || '0B', 16);
            const g = parseInt(hexBg.slice(3, 5) || '0D', 16);
            const b = parseInt(hexBg.slice(5, 7) || '12', 16);
            return (
              <div
                key={tx.id}
                className="absolute pointer-events-none px-2.5 py-1 rounded font-bold text-center whitespace-pre-wrap max-w-[88%]"
                style={{
                  left: `${tx.x}%`,
                  top: `${tx.y}%`,
                  transform: `translate(-50%, -50%) scale(${popScale})`,
                  opacity: fadeOpacity,
                  fontSize: `${Math.max(12, Math.round(tx.fontSize * 0.54))}px`,
                  color: tx.color,
                  backgroundColor: `rgba(${r}, ${g}, ${b}, ${tx.bgOpacity})`,
                  textShadow: tx.outline
                    ? '0 1px 3px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.95)'
                    : undefined,
                }}
              >
                {tx.text}
              </div>
            );
          })}

          {/* Active Transition Preview Flash / Crossfade Indicator */}
          {activeTransition && (
            <div
              className={`absolute inset-0 pointer-events-none transition-opacity ${
                activeTransition.xfadeName === 'fadewhite'
                  ? 'bg-white/45'
                  : activeTransition.xfadeName === 'fadeblack'
                    ? 'bg-black/60'
                    : 'bg-blue-500/15'
              }`}
            />
          )}

          {/* Live Subtitles with Karaoke Word-by-Word Highlighting & Viral Presets */}
          {activeSubtitle && (
            <div
              className={`absolute inset-x-4 flex justify-center pointer-events-none ${
                project.subtitleStyle.position === 'top'
                  ? 'top-5'
                  : project.subtitleStyle.position === 'center'
                    ? 'top-1/2 -translate-y-1/2'
                    : 'bottom-6'
              }`}
            >
              {(() => {
                const style = project.subtitleStyle;
                const preset = style.preset ?? 'karaoke';
                const isKaraoke = preset === 'karaoke' || Boolean(style.wordHighlight);
                const words = activeSubtitle.text.trim().split(/\s+/).filter(Boolean);
                const span = Math.max(0.1, activeSubtitle.end - activeSubtitle.start);
                const progress = Math.max(0, Math.min(1, (playhead - activeSubtitle.start) / span));
                const activeWordIdx = Math.min(
                  words.length - 1,
                  Math.floor(progress * words.length)
                );

                return (
                  <div
                    className="px-3 py-1.5 rounded-md text-center font-bold leading-snug max-w-[92%]"
                    style={{
                      fontSize: `${Math.max(13, Math.round(style.fontSize * 0.56))}px`,
                      color: preset === 'box' ? '#0B0D12' : style.color,
                      backgroundColor:
                        preset === 'box'
                          ? style.highlightColor || '#FACC15'
                          : `rgba(11, 13, 18, ${style.bgOpacity})`,
                      textShadow:
                        preset === 'neon'
                          ? `0 0 10px ${style.highlightColor || '#3B82F6'}, 0 1px 2px #000`
                          : preset !== 'box'
                            ? '0 1px 3px rgba(0,0,0,0.9)'
                            : undefined,
                    }}
                  >
                    {isKaraoke && words.length > 1
                      ? words.map((w, idx) => (
                          <span
                            key={`${activeSubtitle.id}-${idx}`}
                            style={{
                              color:
                                idx <= activeWordIdx
                                  ? preset === 'box'
                                    ? '#0B0D12'
                                    : style.highlightColor || '#FACC15'
                                  : preset === 'box'
                                    ? 'rgba(11,13,18,0.62)'
                                    : style.color,
                            }}
                          >
                            {w}
                            {idx < words.length - 1 ? ' ' : ''}
                          </span>
                        ))
                      : activeSubtitle.text}
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Playback Transport */}
      <div className="flex items-center justify-between px-4 py-2.5 border-t border-slate-800/80 bg-[#121620]">
        <div className="font-mono text-xs tabular-nums text-slate-200">
          <span>{formatTimecode(playhead)}</span>
          <span className="text-slate-500 mx-1.5">/</span>
          <span className="text-slate-400">{formatTimecode(totalDuration)}</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => jumpToNextClip(-1)}
            className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title={t.prevCutTitle}
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onTogglePlay()}
            disabled={!activeAsset}
            className="flex items-center justify-center w-9 h-9 rounded-full bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition-colors"
            title={isPlaying ? t.pauseTitle : t.playTitle}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => jumpToNextClip(1)}
            className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title={t.nextCutTitle}
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-2 rounded-md text-slate-300 hover:text-white hover:bg-slate-800 transition-colors"
            title={muted ? t.unmuteTitle : t.muteTitle}
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
};
