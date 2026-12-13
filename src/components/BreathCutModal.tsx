import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Scissors,
} from 'lucide-react';
import type { DetectedCutSegment, SmartSilenceSettings } from '../types/editor';
import { useI18n } from '../lib/i18n';

interface BreathCutModalProps {
  settings: SmartSilenceSettings;
  detectedCuts: DetectedCutSegment[];
  hasVideo: boolean;
  isAnalyzing: boolean;
  onSettingsChange: (next: SmartSilenceSettings) => void;
  onReAnalyze: (settings: SmartSilenceSettings) => Promise<DetectedCutSegment[] | void>;
  onOneClickApply: (settings: SmartSilenceSettings) => Promise<void>;
  onClose: () => void;
}

const DEFAULT_MIN_PAUSE_SEC = 0.8;
const DEFAULT_PADDING_SEC = 0.15;
const DEFAULT_NOISE_SENSITIVITY = 65;

export const BreathCutModal: React.FC<BreathCutModalProps> = ({
  settings,
  detectedCuts,
  hasVideo,
  isAnalyzing,
  onSettingsChange,
  onReAnalyze,
  onOneClickApply,
  onClose,
}) => {
  const { t } = useI18n();
  const [showFineTuning, setShowFineTuning] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const minPauseSec = Math.max(0.15, Math.min(2.5, (settings.minSilenceMs ?? 800) / 1000));
  const avgPaddingSec = Math.max(
    0,
    Math.min(0.5, ((settings.preRollMs ?? 150) + (settings.postRollMs ?? 150)) / 2000)
  );
  const noiseSensitivity = Math.max(0, Math.min(100, settings.noiseSensitivity ?? 65));
  const syncSubtitleGaps = settings.syncSubtitleGaps ?? true;

  const preRollFrames = Math.round(((settings.preRollMs ?? 150) / 1000) * 30);
  const postRollFrames = Math.round(((settings.postRollMs ?? 150) / 1000) * 30);

  const setMinPauseSec = (val: number) => {
    const clamped = Math.round(Math.max(0.15, Math.min(2.5, val)) * 100) / 100;
    onSettingsChange({
      ...settings,
      minSilenceMs: Math.round(clamped * 1000),
    });
  };

  const setBothPaddingSec = (val: number) => {
    const clamped = Math.round(Math.max(0, Math.min(0.5, val)) * 100) / 100;
    const ms = Math.round(clamped * 1000);
    onSettingsChange({
      ...settings,
      preRollMs: ms,
      postRollMs: ms,
    });
  };

  const setNoiseSensitivity = (val: number) => {
    const clamped = Math.round(Math.max(0, Math.min(100, val)));
    // Keep noiseThresholdDb calibrated with sensitivity slider
    const mappedDb = Math.round(-50 + (clamped / 100) * 24);
    onSettingsChange({
      ...settings,
      noiseSensitivity: clamped,
      noiseThresholdDb: mappedDb,
    });
  };

  const pendingApproved = detectedCuts.filter((c) => c.approved && !c.applied);
  const totalSavedSec = pendingApproved.reduce((sum, c) => sum + c.duration, 0);

  const handleOneClick = async () => {
    if (!hasVideo || isApplying) return;
    setIsApplying(true);
    try {
      await onOneClickApply(settings);
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-[560px] rounded-2xl bg-[#1E2025] border border-slate-700/70 shadow-2xl overflow-hidden text-slate-100">
        {/* Header */}
        <div className="px-6 pt-5 pb-3 space-y-2">
          <div className="flex items-center gap-2 text-lg font-semibold text-white">
            <Scissors className="w-4 h-4 text-slate-300" />
            <span>{t.breathModalTitle}</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">{t.breathModalSubtitle}</p>
        </div>

        {/* Body */}
        <div className="px-6 py-2 space-y-4">
          {/* 1. Min Pause Threshold */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-200">{t.breathMinPauseLabel}</div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setMinPauseSec(minPauseSec - 0.05)}
                className="w-10 h-9 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white flex items-center justify-center shrink-0 transition-colors"
                aria-label="Decrease min pause"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={0.15}
                max={2.5}
                step={0.05}
                value={minPauseSec}
                onChange={(e) => setMinPauseSec(Number(e.target.value))}
                className="flex-1 accent-[#2563EB] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setMinPauseSec(minPauseSec + 0.05)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
                aria-label="Increase min pause"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setMinPauseSec(DEFAULT_MIN_PAUSE_SEC)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                title="Reset"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <div className="w-16 text-right font-mono tabular-nums text-xs text-slate-200 shrink-0">
                {minPauseSec.toFixed(2)} {t.breathSecUnit}
              </div>
            </div>
            <p className="text-[11px] text-slate-400">{t.breathMinPauseHint}</p>
          </div>

          {/* 2. Head/Tail Breath Padding */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-200">{t.breathPaddingLabel}</div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setBothPaddingSec(avgPaddingSec - 0.02)}
                className="w-10 h-9 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white flex items-center justify-center shrink-0 transition-colors"
                aria-label="Decrease breath padding"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={0}
                max={0.5}
                step={0.01}
                value={avgPaddingSec}
                onChange={(e) => setBothPaddingSec(Number(e.target.value))}
                className="flex-1 accent-[#2563EB] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setBothPaddingSec(avgPaddingSec + 0.02)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
                aria-label="Increase breath padding"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setBothPaddingSec(DEFAULT_PADDING_SEC)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                title="Reset"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <div className="w-16 text-right font-mono tabular-nums text-xs text-slate-200 shrink-0">
                {avgPaddingSec.toFixed(2)} {t.breathSecUnit}
              </div>
            </div>
            <p className="text-[11px] text-slate-400">{t.breathPaddingHint}</p>
          </div>

          {/* 3. Ambient Noise Filter Sensitivity */}
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-slate-200">{t.breathNoiseSensLabel}</div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setNoiseSensitivity(noiseSensitivity - 5)}
                className="w-10 h-9 rounded-lg bg-[#2563EB] hover:bg-blue-500 text-white flex items-center justify-center shrink-0 transition-colors"
                aria-label="Decrease noise sensitivity"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={noiseSensitivity}
                onChange={(e) => setNoiseSensitivity(Number(e.target.value))}
                className="flex-1 accent-[#2563EB] cursor-pointer"
              />
              <button
                type="button"
                onClick={() => setNoiseSensitivity(noiseSensitivity + 5)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-200 flex items-center justify-center shrink-0 transition-colors"
                aria-label="Increase noise sensitivity"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setNoiseSensitivity(DEFAULT_NOISE_SENSITIVITY)}
                className="w-10 h-9 rounded-lg bg-[#2D3038] hover:bg-[#383C46] border border-slate-600/60 text-slate-300 flex items-center justify-center shrink-0 transition-colors"
                title="Reset"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <div className="w-16 text-right font-mono tabular-nums text-xs text-slate-200 shrink-0">
                {noiseSensitivity}%
              </div>
            </div>
            <p className="text-[11px] text-slate-400">{t.breathNoiseSensHint}</p>
          </div>

          {/* 4. Sync Subtitle Long Silent Gaps Toggle */}
          <label className="flex items-center justify-between gap-4 pt-1 cursor-pointer">
            <div>
              <div className="text-xs font-medium text-slate-200">{t.breathSyncSubsLabel}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">{t.breathSyncSubsHint}</div>
            </div>
            <input
              type="checkbox"
              checked={syncSubtitleGaps}
              onChange={(e) =>
                onSettingsChange({ ...settings, syncSubtitleGaps: e.target.checked })
              }
              className="w-5 h-5 accent-[#2563EB] rounded cursor-pointer shrink-0"
            />
          </label>

          {/* 5. Collapsible Fine-Tuning (dB / Frames) */}
          <div className="border-t border-slate-700/60 pt-3">
            <button
              type="button"
              onClick={() => setShowFineTuning((v) => !v)}
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
            >
              {showFineTuning ? (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              )}
              <span>{t.breathFineTuningHeader}</span>
            </button>

            {showFineTuning && (
              <div className="mt-3 p-3 rounded-xl bg-[#15171C] border border-slate-700/60 space-y-3 text-xs">
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-slate-300">{t.breathFineDbLabel}</span>
                    <span className="font-mono tabular-nums text-blue-300">
                      {settings.noiseThresholdDb} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-55}
                    max={-18}
                    step={1}
                    value={settings.noiseThresholdDb}
                    onChange={(e) =>
                      onSettingsChange({
                        ...settings,
                        noiseThresholdDb: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[#2563EB]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{t.breathFinePreFramesLabel}</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {preRollFrames} {t.breathFramesUnit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      step={1}
                      value={preRollFrames}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          preRollMs: Math.round((Number(e.target.value) / 30) * 1000),
                        })
                      }
                      className="w-full accent-[#2563EB]"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px]">
                      <span className="text-slate-300">{t.breathFinePostFramesLabel}</span>
                      <span className="font-mono tabular-nums text-slate-200">
                        {postRollFrames} {t.breathFramesUnit}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={15}
                      step={1}
                      value={postRollFrames}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          postRollMs: Math.round((Number(e.target.value) / 30) * 1000),
                        })
                      }
                      className="w-full accent-[#2563EB]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex items-center justify-between text-[11px] cursor-pointer">
                    <span className="text-slate-300">{t.breathPreservation}</span>
                    <input
                      type="checkbox"
                      checked={settings.breathPreservation}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          breathPreservation: e.target.checked,
                        })
                      }
                      className="accent-[#2563EB]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[11px] cursor-pointer">
                    <span className="text-slate-300">{t.sentenceEndProtection}</span>
                    <input
                      type="checkbox"
                      checked={settings.sentenceEndProtection}
                      onChange={(e) =>
                        onSettingsChange({
                          ...settings,
                          sentenceEndProtection: e.target.checked,
                        })
                      }
                      className="accent-[#2563EB]"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 mt-2 flex items-center justify-between gap-3 border-t border-slate-800/80">
          <div className="text-[11px] font-mono tabular-nums text-slate-400">
            {detectedCuts.length > 0 ? (
              <span>
                {t.breathDetectedSummary} {pendingApproved.length} · -{totalSavedSec.toFixed(2)}
                {t.breathSecUnit}
              </span>
            ) : (
              <span>{hasVideo ? '' : t.noMediaYet}</span>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#2A2D35] hover:bg-[#353944] border border-slate-600/60 text-xs font-medium text-slate-200 transition-colors"
            >
              {t.closeBtn}
            </button>
            <button
              type="button"
              onClick={() => void onReAnalyze(settings)}
              disabled={!hasVideo || isAnalyzing || isApplying}
              className="px-4 py-2 rounded-lg bg-[#2A2D35] hover:bg-[#353944] disabled:opacity-40 border border-slate-600/60 text-xs font-medium text-white flex items-center gap-1.5 transition-colors"
            >
              {isAnalyzing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t.breathReAnalyzeBtn}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleOneClick()}
              disabled={!hasVideo || isAnalyzing || isApplying}
              className="px-5 py-2 rounded-lg bg-[#2563EB] hover:bg-blue-500 disabled:opacity-40 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors"
            >
              {isApplying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t.breathApplyOneClickBtn}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
