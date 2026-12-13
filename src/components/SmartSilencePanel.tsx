import React from 'react';
import {
  Check,
  Languages,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  DetectedCutSegment,
  ProjectData,
  SilenceMode,
  SmartSilenceSettings,
} from '../types/editor';
import { formatTimecode } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface SmartSilencePanelProps {
  project: ProjectData;
  isTranscribing: boolean;
  isDetectingSilence: boolean;
  selectedCutId: string | null;
  onAnalyzeSpeech: () => void;
  onDetectSilence: (settings: SmartSilenceSettings) => void;
  onSettingsChange: (settings: SmartSilenceSettings) => void;
  onToggleCutApproved: (cutId: string) => void;
  onPreviewCut: (cut: DetectedCutSegment) => void;
  onApplyApprovedCuts: () => void;
  onRestoreOriginal: () => void;
  onOpenBreathCutModal: () => void;
}

const MODE_PRESETS: Record<SilenceMode, Partial<SmartSilenceSettings>> = {
  gentle: {
    mode: 'gentle',
    minSilenceMs: 650,
    preRollMs: 140,
    postRollMs: 140,
    noiseThresholdDb: -40,
    breathPreservation: true,
    sentenceEndProtection: true,
    fillerWordDetection: false,
    repeatedSpeechDetection: true,
  },
  standard: {
    mode: 'standard',
    minSilenceMs: 380,
    preRollMs: 90,
    postRollMs: 90,
    noiseThresholdDb: -38,
    breathPreservation: true,
    sentenceEndProtection: true,
    fillerWordDetection: true,
    repeatedSpeechDetection: true,
  },
  aggressive: {
    mode: 'aggressive',
    minSilenceMs: 220,
    preRollMs: 45,
    postRollMs: 45,
    noiseThresholdDb: -35,
    breathPreservation: false,
    sentenceEndProtection: true,
    fillerWordDetection: true,
    repeatedSpeechDetection: true,
  },
};

export const SmartSilencePanel: React.FC<SmartSilencePanelProps> = ({
  project,
  isTranscribing,
  isDetectingSilence,
  selectedCutId,
  onAnalyzeSpeech,
  onDetectSilence,
  onSettingsChange,
  onToggleCutApproved,
  onPreviewCut,
  onApplyApprovedCuts,
  onRestoreOriginal,
  onOpenBreathCutModal,
}) => {
  const { t } = useI18n();
  const classificationLabel: Record<DetectedCutSegment['classification'], string> = {
    dead_silence: t.clsDeadSilence,
    natural_breath: t.clsNaturalBreath,
    thinking_pause: t.clsThinkingPause,
    sentence_end: t.clsSentenceEnd,
    filler_word: t.clsFillerWord,
    repeated_speech: t.clsRepeatedSpeech,
  };
  const s = project.silenceSettings;
  const hasVideo = project.assets.some((a) => a.mediaType === 'video' && a.hasAudio);
  const approvedCuts = project.detectedCuts.filter((c) => c.approved && !c.applied);
  const totalSavedSec = approvedCuts.reduce((acc, c) => acc + c.duration, 0);

  const selectMode = (mode: SilenceMode) => {
    const next = { ...s, ...MODE_PRESETS[mode] };
    onSettingsChange(next);
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto p-3.5 space-y-4">
      {/* Speech Recognition & Language Intelligence */}
      <div className="border border-slate-800/90 rounded-lg p-3 bg-[#141824] space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
            <Languages className="w-3.5 h-3.5 text-blue-400" />
            <span>{t.speechIntelTitle}</span>
          </h3>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          {t.speechIntelDesc}
        </p>

        <button
          type="button"
          onClick={onAnalyzeSpeech}
          disabled={!hasVideo || isTranscribing}
          className="w-full py-2 px-3 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white flex items-center justify-center gap-2 transition-colors"
        >
          {isTranscribing ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t.transcribingSpeech}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {project.speechAnalysis ? t.reAnalyzeSpeech : t.analyzeSpeechBtn}
              </span>
            </>
          )}
        </button>

        {project.speechAnalysis && (
          <div className="pt-2 border-t border-slate-800/80 space-y-1 text-[11px] text-slate-300">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">{t.detectedLangLabel}</span>
              <span className="font-medium text-blue-300">
                {project.speechAnalysis.detectedLanguage} ({Math.round(project.speechAnalysis.languageConfidence * 100)}%)
              </span>
            </div>
            <div className="flex items-center justify-between font-mono tabular-nums text-slate-400">
              <span>Tagalog {project.speechAnalysis.languageBreakdown.tagalogPct}% · English {project.speechAnalysis.languageBreakdown.englishPct}%</span>
              <span>{project.speechAnalysis.speakingPaceWpm} wpm</span>
            </div>
            <div className="text-slate-400">
              {project.speechAnalysis.fillerInstances.length} {t.fillersUnit} · {project.speechAnalysis.repeatedInstances.length} {t.repeatedUnit} · {project.speechAnalysis.segments.length} {t.subsUnit}
            </div>
          </div>
        )}
      </div>

      {/* Mode Selector */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">{t.editingModeLabel}</span>
          <span className="text-[11px] text-slate-400">
            {s.mode === 'gentle'
              ? t.modeGentleDesc
              : s.mode === 'standard'
                ? t.modeStandardDesc
                : t.modeAggressiveDesc}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0D12] border border-slate-800 rounded-lg">
          {(['gentle', 'standard', 'aggressive'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => selectMode(m)}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                s.mode === m
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {m === 'gentle' ? t.modeGentle : m === 'standard' ? t.modeStandard : t.modeAggressive}
            </button>
          ))}
        </div>
      </div>

      {/* Fine-Tuning Parameters */}
      <div className="space-y-2.5 border border-slate-800/80 rounded-lg p-3 bg-[#121620]">
        <button
          type="button"
          onClick={onOpenBreathCutModal}
          className="w-full py-2 px-3 rounded-md bg-blue-600/20 hover:bg-blue-600/35 border border-blue-500/40 text-xs font-medium text-blue-200 flex items-center justify-center gap-1.5 transition-colors"
        >
          <Scissors className="w-3.5 h-3.5 text-blue-400" />
          <span>{t.breathModalBtn}</span>
        </button>

        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-300">{t.minSilenceDur}</span>
            <span className="font-mono tabular-nums text-slate-200">{s.minSilenceMs} ms</span>
          </div>
          <input
            type="range"
            min={150}
            max={1200}
            step={20}
            value={s.minSilenceMs}
            onChange={(e) => onSettingsChange({ ...s, minSilenceMs: Number(e.target.value) })}
            className="w-full accent-blue-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-300">{t.preRollLabel}</span>
              <span className="font-mono tabular-nums text-slate-200">{s.preRollMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={250}
              step={10}
              value={s.preRollMs}
              onChange={(e) => onSettingsChange({ ...s, preRollMs: Number(e.target.value) })}
              className="w-full accent-blue-500"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-slate-300">{t.postRollLabel}</span>
              <span className="font-mono tabular-nums text-slate-200">{s.postRollMs} ms</span>
            </div>
            <input
              type="range"
              min={0}
              max={250}
              step={10}
              value={s.postRollMs}
              onChange={(e) => onSettingsChange({ ...s, postRollMs: Number(e.target.value) })}
              className="w-full accent-blue-500"
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-slate-300">{t.noiseThreshold}</span>
            <span className="font-mono tabular-nums text-slate-200">{s.noiseThresholdDb} dB</span>
          </div>
          <input
            type="range"
            min={-55}
            max={-22}
            step={1}
            value={s.noiseThresholdDb}
            onChange={(e) => onSettingsChange({ ...s, noiseThresholdDb: Number(e.target.value) })}
            className="w-full accent-blue-500"
          />
        </div>

        <div className="pt-1 space-y-1.5 text-xs">
          {[
            { key: 'breathPreservation', label: t.breathPreservation },
            { key: 'sentenceEndProtection', label: t.sentenceEndProtection },
            { key: 'fillerWordDetection', label: t.fillerWordDetection },
            { key: 'repeatedSpeechDetection', label: t.repeatedSpeechDetection },
          ].map(({ key, label }) => {
            const checked = Boolean(s[key as keyof SmartSilenceSettings]);
            return (
              <label key={key} className="flex items-center justify-between cursor-pointer py-0.5">
                <span className="text-slate-300 text-[11px]">{label}</span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onSettingsChange({ ...s, [key]: e.target.checked })}
                  className="accent-blue-600 rounded cursor-pointer"
                />
              </label>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onDetectSilence(s)}
          disabled={!hasVideo || isDetectingSilence}
          className="w-full mt-1 py-2 px-3 rounded-md bg-[#1D2434] hover:bg-[#263046] border border-slate-700 disabled:opacity-40 text-xs font-medium text-slate-100 flex items-center justify-center gap-2 transition-colors"
        >
          {isDetectingSilence ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t.analyzingWaveform}</span>
            </>
          ) : (
            <>
              <Scissors className="w-3.5 h-3.5 text-blue-400" />
              <span>{t.detectSilenceBtn}</span>
            </>
          )}
        </button>
      </div>

      {/* Detected Cut Regions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-200">
            {t.detectedRegions} ({project.detectedCuts.length})
          </span>
          {approvedCuts.length > 0 && (
            <span className="text-[11px] font-mono tabular-nums text-blue-300">
              {t.totalSavedPrefix} -{totalSavedSec.toFixed(1)}s
            </span>
          )}
        </div>

        {project.detectedCuts.length > 0 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onApplyApprovedCuts}
              disabled={approvedCuts.length === 0}
              className="flex-1 py-1.5 px-2.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white transition-colors whitespace-nowrap"
            >
              {t.applyCutsBtn} ({approvedCuts.length})
            </button>
            <button
              type="button"
              onClick={onRestoreOriginal}
              disabled={project.originalClipsBackup.length === 0}
              className="py-1.5 px-2.5 rounded-md bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1 whitespace-nowrap"
              title={t.restoreBtn}
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t.restoreBtn}</span>
            </button>
          </div>
        )}

        <div className="space-y-1.5">
          {project.detectedCuts.map((cut) => {
            const isSel = selectedCutId === cut.id;
            return (
              <div
                key={cut.id}
                className={`p-2 rounded-md border text-xs transition-colors ${
                  isSel
                    ? 'bg-[#1B2233] border-blue-500/70'
                    : 'bg-[#121620] border-slate-800/90 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-200 truncate">
                    {classificationLabel[cut.classification]}
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {formatTimecode(cut.cutStart)}–{formatTimecode(cut.cutEnd)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">{cut.reason}</p>
                <div className="flex items-center justify-between mt-2 pt-1.5 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() => onPreviewCut(cut)}
                    className="flex items-center gap-1 text-[11px] font-medium text-blue-300 hover:text-blue-200"
                  >
                    <Play className="w-3 h-3" />
                    <span>{t.previewCutBtn}</span>
                  </button>
                  {cut.applied ? (
                    <span className="text-[11px] text-emerald-400 font-medium">{t.appliedTag}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onToggleCutApproved(cut.id)}
                      className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border ${
                        cut.approved
                          ? 'bg-rose-500/20 border-rose-500/40 text-rose-200'
                          : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-200'
                      }`}
                    >
                      {cut.approved ? (
                        <>
                          <X className="w-3 h-3" />
                          <span>{t.cutActionTag}</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3 h-3" />
                          <span>{t.keepActionTag}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {project.detectedCuts.length === 0 && (
            <p className="text-[11px] text-slate-500 py-3 text-center">
              {t.silenceEmptyHint}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
