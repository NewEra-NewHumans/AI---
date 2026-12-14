import { execFile, spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import { promisify } from 'util';
import type {
  AspectRatio,
  DetectedCutSegment,
  ExportJobStatus,
  ExportSettings,
  PauseClassification,
  ProjectData,
  SmartSilenceSettings,
  SpeechAnalysisResult,
  SubtitleSegment,
  ZoomKeyframe,
} from '../src/types/editor.ts';
import {
  EXPORTS_DIR,
  SOUNDS_DIR,
  TEMP_DIR,
  TRANSITIONS_DIR,
  UPLOADS_DIR,
  resolveSafeFile,
} from './storage.ts';

const execFileAsync = promisify(execFile);

let cachedFfmpegBin: string | null = null;
let cachedFfprobeBin: string | null = null;

function getOptionalRequire(): NodeRequire | null {
  try {
    if (typeof __filename === 'string' && __filename.length > 0) {
      return createRequire(__filename);
    }
    if (import.meta?.url) {
      return createRequire(import.meta.url);
    }
  } catch {
    // ignore
  }
  return null;
}

function fixAsarUnpackedPath(binPath: string): string {
  return binPath.includes('app.asar')
    ? binPath.replace(/app\.asar([\\/])/g, 'app.asar.unpacked$1')
    : binPath;
}

export function resolveFfmpegBin(): string {
  const envBin = process.env.FFMPEG_PATH;
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  if (cachedFfmpegBin) return cachedFfmpegBin;
  try {
    const req = getOptionalRequire();
    const staticBin = req?.('ffmpeg-static') as string | null | undefined;
    if (typeof staticBin === 'string' && staticBin.length > 0) {
      const candidate = fixAsarUnpackedPath(staticBin);
      if (fs.existsSync(candidate)) {
        cachedFfmpegBin = candidate;
        return candidate;
      }
    }
  } catch {
    // fallback to PATH
  }
  cachedFfmpegBin = 'ffmpeg';
  return cachedFfmpegBin;
}

export function resolveFfprobeBin(): string {
  const envBin = process.env.FFPROBE_PATH;
  if (envBin && fs.existsSync(envBin)) {
    return envBin;
  }
  if (cachedFfprobeBin) return cachedFfprobeBin;
  try {
    const req = getOptionalRequire();
    const mod = req?.('ffprobe-static') as { path?: string } | undefined;
    if (mod?.path) {
      const candidate = fixAsarUnpackedPath(mod.path);
      if (fs.existsSync(candidate)) {
        cachedFfprobeBin = candidate;
        return candidate;
      }
    }
  } catch {
    // fallback to PATH
  }
  cachedFfprobeBin = 'ffprobe';
  return cachedFfprobeBin;
}

export interface ProbeResult {
  duration: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  audioSampleRate: number;
}

export interface EnergyFrame {
  time: number;
  rmsDb: number;
  peakDb: number;
}

export interface AudioEnvelopeResult {
  waveformPeaks: number[];
  energyFrames: EnergyFrame[];
  loudnessDb: number;
  peakDb: number;
}

const activeRenderProcs = new Map<string, ChildProcess>();

function parseFps(rateStr?: string): number {
  if (!rateStr) return 30;
  const parts = rateStr.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (den > 0 && Number.isFinite(num)) {
      return Math.round((num / den) * 100) / 100;
    }
  }
  const parsed = Number(rateStr);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
}

export async function probeMedia(filePath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(resolveFfprobeBin(), [
    '-v',
    'quiet',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const info = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      sample_rate?: string;
      duration?: string;
    }>;
  };
  const streams = info.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');

  const rawDuration =
    Number(info.format?.duration) ||
    Number(videoStream?.duration) ||
    Number(audioStream?.duration) ||
    0;

  return {
    duration: Number.isFinite(rawDuration) ? Math.max(0, rawDuration) : 0,
    width: videoStream?.width ?? 0,
    height: videoStream?.height ?? 0,
    fps: parseFps(videoStream?.avg_frame_rate || videoStream?.r_frame_rate),
    hasAudio: Boolean(audioStream),
    audioSampleRate: Number(audioStream?.sample_rate) || 44100,
  };
}

export async function extractAudioEnvelope(
  filePath: string,
  duration: number
): Promise<AudioEnvelopeResult> {
  if (duration <= 0) {
    return { waveformPeaks: [], energyFrames: [], loudnessDb: -60, peakDb: -60 };
  }

  const sampleRate = 8000;
  const pcmChunks: Buffer[] = [];

  await new Promise<void>((resolve, reject) => {
    const proc = spawn(
      resolveFfmpegBin(),
      ['-i', filePath, '-vn', '-ac', '1', '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1'],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    let errText = '';
    proc.stdout.on('data', (chunk: Buffer) => pcmChunks.push(chunk));
    proc.stderr.on('data', (chunk: Buffer) => {
      errText += chunk.toString();
    });
    proc.on('close', (code) => {
      if (code === 0 || pcmChunks.length > 0) {
        resolve();
      } else {
        reject(new Error(`FFmpeg waveform extraction failed: ${errText.slice(-300)}`));
      }
    });
    proc.on('error', reject);
  });

  const fullBuf = Buffer.concat(pcmChunks);
  const sampleCount = Math.floor(fullBuf.byteLength / 4);
  if (sampleCount === 0) {
    return { waveformPeaks: [], energyFrames: [], loudnessDb: -60, peakDb: -60 };
  }

  const samples = new Float32Array(
    fullBuf.buffer,
    fullBuf.byteOffset,
    sampleCount
  );

  // Waveform peaks (~40 bins per second, capped at 2400 bins for fast UI canvas)
  const targetBins = Math.min(2400, Math.max(80, Math.round(duration * 40)));
  const samplesPerBin = Math.max(1, Math.floor(sampleCount / targetBins));
  const waveformPeaks: number[] = [];
  let globalMax = 0;
  let globalSqSum = 0;

  for (let i = 0; i < targetBins; i++) {
    const start = i * samplesPerBin;
    const end = Math.min(sampleCount, start + samplesPerBin);
    let binPeak = 0;
    for (let j = start; j < end; j++) {
      const val = Math.abs(samples[j]);
      if (val > binPeak) binPeak = val;
      if (val > globalMax) globalMax = val;
      globalSqSum += val * val;
    }
    waveformPeaks.push(Math.round(Math.min(1, binPeak) * 1000) / 1000);
  }

  const globalRms = Math.sqrt(globalSqSum / sampleCount);
  const loudnessDb = globalRms > 1e-6 ? 20 * Math.log10(globalRms) : -70;
  const peakDb = globalMax > 1e-6 ? 20 * Math.log10(globalMax) : -70;

  // Energy frames: 50ms window, 25ms hop (40 frames/sec) for silence & breath analysis
  const hopSamples = Math.round(sampleRate * 0.025);
  const winSamples = Math.round(sampleRate * 0.05);
  const energyFrames: EnergyFrame[] = [];

  for (let start = 0; start + hopSamples < sampleCount; start += hopSamples) {
    const end = Math.min(sampleCount, start + winSamples);
    let sqSum = 0;
    let maxAbs = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      sqSum += v * v;
      if (v > maxAbs) maxAbs = v;
    }
    const count = Math.max(1, end - start);
    const rms = Math.sqrt(sqSum / count);
    const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -72;
    const fPeakDb = maxAbs > 1e-6 ? 20 * Math.log10(maxAbs) : -72;
    energyFrames.push({
      time: Math.round((start / sampleRate) * 1000) / 1000,
      rmsDb: Math.round(rmsDb * 10) / 10,
      peakDb: Math.round(fPeakDb * 10) / 10,
    });
  }

  return {
    waveformPeaks,
    energyFrames,
    loudnessDb: Math.round(loudnessDb * 10) / 10,
    peakDb: Math.round(peakDb * 10) / 10,
  };
}

export async function extractAudioForGemini(
  filePath: string,
  outMp3Path: string
): Promise<void> {
  await execFileAsync(resolveFfmpegBin(), [
    '-y',
    '-i',
    filePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '16000',
    '-b:a',
    '48k',
    outMp3Path,
  ]);
}

export async function extractThumbnail(
  filePath: string,
  outJpgPath: string,
  timestampSec: number
): Promise<void> {
  await execFileAsync(resolveFfmpegBin(), [
    '-y',
    '-ss',
    String(Math.max(0, timestampSec)),
    '-i',
    filePath,
    '-frames:v',
    '1',
    '-vf',
    'scale=480:-2',
    '-q:v',
    '4',
    outJpgPath,
  ]);
}

function overlapsRange(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart) > 0.05;
}

export function analyzeSmartSilenceAndBreaths(
  energyFrames: EnergyFrame[],
  duration: number,
  settings: SmartSilenceSettings,
  speechAnalysis: SpeechAnalysisResult | null
): DetectedCutSegment[] {
  const cuts: DetectedCutSegment[] = [];
  if (energyFrames.length === 0 || duration <= 0) return cuts;

  const hopSec = 0.025;
  // Map optional noiseSensitivity (0-100%) if higher than base noiseThresholdDb
  const sensitivityOffset =
    typeof settings.noiseSensitivity === 'number'
      ? Math.round((settings.noiseSensitivity - 50) * 0.16)
      : 0;
  const threshold = Math.max(-55, Math.min(-18, settings.noiseThresholdDb + sensitivityOffset));
  const minDurSec = settings.minSilenceMs / 1000;
  const preRollSec = settings.preRollMs / 1000;
  const postRollSec = settings.postRollMs / 1000;

  // Group contiguous low-energy frames (below threshold + 4dB breath allowance)
  const breathCeiling = threshold + 8; // e.g. -30dB catches soft inhales
  let inGap = false;
  let gapStartIdx = 0;

  const rawGaps: { start: number; end: number; avgDb: number; peakDb: number }[] = [];

  for (let i = 0; i < energyFrames.length; i++) {
    const f = energyFrames[i];
    const isLow = f.rmsDb < breathCeiling;
    if (isLow && !inGap) {
      inGap = true;
      gapStartIdx = i;
    } else if ((!isLow || i === energyFrames.length - 1) && inGap) {
      inGap = false;
      const endIdx = isLow ? i : i - 1;
      const slice = energyFrames.slice(gapStartIdx, endIdx + 1);
      const start = slice[0].time;
      const end = slice[slice.length - 1].time + hopSec;
      const gapDur = end - start;
      if (gapDur >= Math.max(0.14, minDurSec * 0.65)) {
        const avgDb =
          slice.reduce((acc, s) => acc + s.rmsDb, 0) / Math.max(1, slice.length);
        const peakDb = Math.max(...slice.map((s) => s.peakDb));
        // Only treat as a gap if average energy is genuinely below threshold + 3dB
        if (avgDb <= threshold + 3) {
          rawGaps.push({
            start,
            end,
            avgDb: Math.round(avgDb * 10) / 10,
            peakDb: Math.round(peakDb * 10) / 10,
          });
        }
      }
    }
  }

  const segments = speechAnalysis?.segments ?? [];

  for (const gap of rawGaps) {
    const gapDur = gap.end - gap.start;
    // Find surrounding transcript segments
    const prevSeg = [...segments]
      .reverse()
      .find((s) => s.sourceEnd <= gap.start + 0.15);
    const nextSeg = segments.find((s) => s.sourceStart >= gap.end - 0.15);
    const overlappingSpeech = segments.find((s) =>
      overlapsRange(gap.start, gap.end, s.sourceStart, s.sourceEnd)
    );

    const contextText = [prevSeg?.text, nextSeg?.text]
      .filter(Boolean)
      .join(' → ')
      .slice(0, 120);

    // Check if this low-energy region actually has active quiet speech in transcript
    const hasActiveWord =
      overlappingSpeech &&
      !overlappingSpeech.isFiller &&
      !overlappingSpeech.isRepeated &&
      gap.peakDb > threshold + 6;

    if (hasActiveWord) {
      continue;
    }

    let classification: PauseClassification = 'dead_silence';
    let reason = `Silent gap (${Math.round(gapDur * 1000)}ms at ${gap.avgDb} dB)`;
    let approved = gapDur >= minDurSec;

    // 1. Natural breath detection: soft inhale peak between -42dB and -22dB, 110ms-520ms
    const isBreathProfile =
      gap.peakDb >= threshold - 2 &&
      gap.peakDb <= Math.min(-18, threshold + 16) &&
      gap.avgDb < threshold + 2 &&
      gapDur >= 0.12 &&
      gapDur <= 0.65;

    if (isBreathProfile) {
      classification = 'natural_breath';
      reason = `Natural breath detected (peak ${gap.peakDb} dB, ${Math.round(gapDur * 1000)}ms)`;
      if (settings.breathPreservation) {
        approved = false;
      }
    }

    // 2. Sentence-ending protection
    const prevEndsSentence = Boolean(
      prevSeg && (prevSeg.hasSentenceEnd || /[.?!]$/.test(prevSeg.text.trim()))
    );
    if (prevEndsSentence && gapDur < 1.15 && classification !== 'natural_breath') {
      classification = 'sentence_end';
      reason = `Sentence-ending pause after "${prevSeg?.text.slice(-30) ?? ''}"`;
      if (settings.sentenceEndProtection) {
        approved = settings.mode === 'aggressive' && gapDur > 0.75;
      }
    }

    // 3. Thinking pause (brief mid-sentence pause)
    if (
      classification === 'dead_silence' &&
      prevSeg &&
      !prevEndsSentence &&
      gapDur < (settings.mode === 'gentle' ? 0.7 : 0.42)
    ) {
      classification = 'thinking_pause';
      reason = `Mid-sentence thinking pause (${Math.round(gapDur * 1000)}ms)`;
      approved = settings.mode === 'aggressive' && gapDur >= minDurSec;
    }

    // Compute padded cut points
    let cutStart = Math.round((gap.start + preRollSec) * 1000) / 1000;
    let cutEnd = Math.round((gap.end - postRollSec) * 1000) / 1000;

    if (cutEnd <= cutStart + 0.08) {
      if (gapDur < minDurSec) continue;
      // Keep tiny padding when gap is just above minDurSec
      const mid = (gap.start + gap.end) / 2;
      const halfCut = Math.max(0.06, (gapDur - 0.08) / 2);
      cutStart = Math.round((mid - halfCut) * 1000) / 1000;
      cutEnd = Math.round((mid + halfCut) * 1000) / 1000;
    }

    cuts.push({
      id: `cut-${crypto.randomBytes(4).toString('hex')}`,
      sourceStart: Math.round(gap.start * 1000) / 1000,
      sourceEnd: Math.round(gap.end * 1000) / 1000,
      cutStart,
      cutEnd,
      duration: Math.round((cutEnd - cutStart) * 1000) / 1000,
      avgDb: gap.avgDb,
      peakDb: gap.peakDb,
      classification,
      reason,
      transcriptContext: contextText || 'Between speech segments',
      approved,
      applied: false,
    });
  }

  // 3b. Sync Subtitle Gaps: cut long silent pauses between consecutive subtitle sentences
  if (settings.syncSubtitleGaps && segments.length >= 2) {
    const sortedSegs = [...segments].sort((a, b) => a.sourceStart - b.sourceStart);
    for (let i = 0; i < sortedSegs.length - 1; i++) {
      const a = sortedSegs[i];
      const b = sortedSegs[i + 1];
      const gapStart = a.sourceEnd;
      const gapEnd = b.sourceStart;
      const gapDur = gapEnd - gapStart;
      if (gapDur < minDurSec) continue;

      const cutStart = Math.round((gapStart + preRollSec) * 1000) / 1000;
      const cutEnd = Math.round((gapEnd - postRollSec) * 1000) / 1000;
      if (cutEnd <= cutStart + 0.08) continue;

      const alreadyCovered = cuts.some((c) =>
        overlapsRange(c.cutStart, c.cutEnd, cutStart, cutEnd)
      );
      if (alreadyCovered) continue;

      cuts.push({
        id: `cut-${crypto.randomBytes(4).toString('hex')}`,
        sourceStart: Math.round(gapStart * 1000) / 1000,
        sourceEnd: Math.round(gapEnd * 1000) / 1000,
        cutStart,
        cutEnd,
        duration: Math.round((cutEnd - cutStart) * 1000) / 1000,
        avgDb: threshold,
        peakDb: threshold + 2,
        classification: 'dead_silence',
        reason: `Long pause between subtitles (${Math.round(gapDur * 1000)}ms)`,
        transcriptContext: `${a.text.slice(-24)} → ${b.text.slice(0, 24)}`,
        approved: true,
        applied: false,
      });
    }
  }

  // 4. Add Filler Word cuts from speech analysis if enabled
  if (settings.fillerWordDetection && speechAnalysis?.fillerInstances?.length) {
    for (const filler of speechAnalysis.fillerInstances) {
      const dur = filler.end - filler.start;
      if (dur < 0.08) continue;
      const alreadyCovered = cuts.some(
        (c) =>
          c.approved &&
          overlapsRange(c.sourceStart, c.sourceEnd, filler.start, filler.end)
      );
      if (alreadyCovered) continue;

      const cutStart = Math.max(0, Math.round((filler.start + Math.min(0.03, preRollSec * 0.3)) * 1000) / 1000);
      const cutEnd = Math.min(duration, Math.round((filler.end - Math.min(0.03, postRollSec * 0.3)) * 1000) / 1000);
      if (cutEnd <= cutStart + 0.06) continue;

      cuts.push({
        id: `cut-${crypto.randomBytes(4).toString('hex')}`,
        sourceStart: filler.start,
        sourceEnd: filler.end,
        cutStart,
        cutEnd,
        duration: Math.round((cutEnd - cutStart) * 1000) / 1000,
        avgDb: -22,
        peakDb: -12,
        classification: 'filler_word',
        reason: `Filler word "${filler.word}" detected`,
        transcriptContext: filler.context,
        approved: settings.mode !== 'gentle',
        applied: false,
      });
    }
  }

  // 5. Add Repeated Speech / False Start cuts if enabled
  if (settings.repeatedSpeechDetection && speechAnalysis?.repeatedInstances?.length) {
    for (const rep of speechAnalysis.repeatedInstances) {
      const dur = rep.end - rep.start;
      if (dur < 0.15) continue;
      const cutStart = Math.max(0, Math.round(rep.start * 1000) / 1000);
      const cutEnd = Math.min(duration, Math.round(rep.end * 1000) / 1000);
      cuts.push({
        id: `cut-${crypto.randomBytes(4).toString('hex')}`,
        sourceStart: rep.start,
        sourceEnd: rep.end,
        cutStart,
        cutEnd,
        duration: Math.round((cutEnd - cutStart) * 1000) / 1000,
        avgDb: -20,
        peakDb: -10,
        classification: 'repeated_speech',
        reason: `Repeated phrase / false start: "${rep.phrase}"`,
        transcriptContext: rep.reason,
        approved: true,
        applied: false,
      });
    }
  }

  return cuts.sort((a, b) => a.sourceStart - b.sourceStart);
}

function getCanvasDimensions(aspectRatio: AspectRatio, resolution: '720p' | '1080p'): { w: number; h: number } {
  const longSide = resolution === '1080p' ? 1920 : 1280;
  const shortSide = resolution === '1080p' ? 1080 : 720;
  if (aspectRatio === '9:16') return { w: shortSide, h: longSide };
  if (aspectRatio === '16:9') return { w: longSide, h: shortSide };
  return { w: shortSide, h: shortSide };
}

function buildZoomCropFilter(
  keyframes: ZoomKeyframe[],
  clipDuration: number,
  w: number,
  h: number
): string | null {
  if (!keyframes || keyframes.length === 0) return null;
  const sorted = [...keyframes]
    .map((k) => ({ ...k, time: Math.max(0, Math.min(clipDuration, k.time)) }))
    .sort((a, b) => a.time - b.time);

  if (sorted.length === 1) {
    const k = sorted[0];
    if (k.scale <= 1.01) return null;
    const z = k.scale.toFixed(3);
    const xFrac = Math.max(0, Math.min(1, k.x / 100)).toFixed(3);
    const yFrac = Math.max(0, Math.min(1, k.y / 100)).toFixed(3);
    return `crop=w='iw/${z}':h='ih/${z}':x='(iw-ow)*${xFrac}':y='(ih-oh)*${yFrac}',scale=${w}:${h}:flags=bilinear`;
  }

  // Piecewise linear scale/x/y expressions with FFmpeg `if(between(t,...))`
  let scaleExpr = sorted[sorted.length - 1].scale.toFixed(3);
  let xExpr = (sorted[sorted.length - 1].x / 100).toFixed(3);
  let yExpr = (sorted[sorted.length - 1].y / 100).toFixed(3);

  for (let i = sorted.length - 2; i >= 0; i--) {
    const a = sorted[i];
    const b = sorted[i + 1];
    const dt = Math.max(0.01, b.time - a.time);
    const t0 = a.time.toFixed(3);
    const t1 = b.time.toFixed(3);
    const prog = `((t-${t0})/${dt.toFixed(3)})`;
    const sSeg = `${a.scale.toFixed(3)}+(${(b.scale - a.scale).toFixed(3)})*${prog}`;
    const xSeg = `${(a.x / 100).toFixed(3)}+(${((b.x - a.x) / 100).toFixed(3)})*${prog}`;
    const ySeg = `${(a.y / 100).toFixed(3)}+(${((b.y - a.y) / 100).toFixed(3)})*${prog}`;
    scaleExpr = `if(between(t,${t0},${t1}),${sSeg},${scaleExpr})`;
    xExpr = `if(between(t,${t0},${t1}),${xSeg},${xExpr})`;
    yExpr = `if(between(t,${t0},${t1}),${ySeg},${yExpr})`;
  }
  const first = sorted[0];
  scaleExpr = `if(lt(t,${first.time.toFixed(3)}),${first.scale.toFixed(3)},${scaleExpr})`;
  xExpr = `if(lt(t,${first.time.toFixed(3)}),${(first.x / 100).toFixed(3)},${xExpr})`;
  yExpr = `if(lt(t,${first.time.toFixed(3)}),${(first.y / 100).toFixed(3)},${yExpr})`;

  // Upscale 2x slightly or crop from source canvas then scale back to W:H
  return `crop=w='iw/(${scaleExpr})':h='ih/(${scaleExpr})':x='(iw-ow)*(${xExpr})':y='(ih-oh)*(${yExpr})',scale=${w}:${h}:flags=bilinear`;
}

function formatAssTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToAssColor(hex: string, alpha = 0): string {
  const clean = (hex || '#FFFFFF').replace('#', '');
  if (clean.length !== 6) return `&H${alpha.toString(16).padStart(2, '0').toUpperCase()}FFFFFF`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  const a = Math.max(0, Math.min(255, alpha)).toString(16).padStart(2, '0').toUpperCase();
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

function buildKaraokeAssText(text: string, durationSec: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 1) return text.replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
  const totalCs = Math.max(20, Math.round(durationSec * 100));
  const totalChars = Math.max(1, words.reduce((acc, w) => acc + w.length, 0));
  return words
    .map((word) => {
      const cleanWord = word.replace(/[{}]/g, '');
      const cs = Math.max(8, Math.round((word.length / totalChars) * totalCs));
      return `{\\kf${cs}}${cleanWord}`;
    })
    .join(' ');
}

function generateAssFile(
  project: ProjectData,
  burnSubtitles: boolean,
  w: number,
  h: number,
  outPath: string
): void {
  const style = project.subtitleStyle;
  const fontSize = Math.round(style.fontSize * (h / 720));
  const alignment = style.position === 'top' ? 8 : style.position === 'center' ? 5 : 2;
  const marginV =
    style.position === 'center' ? 20 : style.position === 'top' ? Math.round(h * 0.1) : Math.round(h * 0.12);

  const preset = style.preset ?? 'classic';
  const isKaraoke = preset === 'karaoke' || Boolean(style.wordHighlight);
  const primaryColor = isKaraoke
    ? hexToAssColor(style.highlightColor || '#FACC15', 0)
    : preset === 'box'
      ? '&H00000000'
      : hexToAssColor(style.color, 0);
  const secondaryColor = isKaraoke
    ? hexToAssColor(style.color, 0)
    : hexToAssColor(style.highlightColor || '#3B82F6', 0);

  const outlineColor =
    preset === 'neon'
      ? hexToAssColor(style.highlightColor || '#3B82F6', 0)
      : '&H00000000';
  const bgAlpha = Math.round((1 - Math.max(0, Math.min(1, style.bgOpacity))) * 255);
  const backColor =
    preset === 'box'
      ? hexToAssColor(style.highlightColor || '#FACC15', 15)
      : `&H${bgAlpha.toString(16).padStart(2, '0').toUpperCase()}0B0D12`;
  const borderStyle = preset === 'box' || style.bgOpacity > 0.15 ? 3 : 1;
  const outlineW = style.outlineWidth ?? (preset === 'neon' ? 3 : 2.5);
  const shadowW = style.shadow ?? (preset === 'neon' ? 3 : 1);

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,${fontSize},${primaryColor},${secondaryColor},${outlineColor},${backColor},1,0,0,0,100,100,0,0,${borderStyle},${outlineW},${shadowW},${alignment},40,40,${marginV},1
Style: OverlayText,DejaVu Sans,${Math.round(32 * (h / 720))},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,1,0,0,0,100,100,0,0,1,2,1,5,20,20,20,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const subLines =
    burnSubtitles && style.enabled
      ? project.subtitles
          .filter((s) => s.end > s.start && s.text.trim().length > 0)
          .map((s) => {
            const textBody = isKaraoke
              ? buildKaraokeAssText(s.text, s.end - s.start)
              : s.text.replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
            return `Dialogue: 0,${formatAssTime(s.start)},${formatAssTime(s.end)},Default,,0,0,0,,${textBody}`;
          })
      : [];

  const textOverlayLines = (project.textOverlays ?? [])
    .filter((item) => item.duration > 0.05 && item.text.trim().length > 0)
    .map((item) => {
      const px = Math.round((Math.max(5, Math.min(95, item.x)) / 100) * w);
      const py = Math.round((Math.max(5, Math.min(95, item.y)) / 100) * h);
      const fsPx = Math.max(16, Math.round(item.fontSize * (h / 720)));
      const fg = hexToAssColor(item.color || '#FFFFFF', 0);
      const bgAlphaOv = Math.round((1 - Math.max(0, Math.min(1, item.bgOpacity))) * 255);
      const bg = hexToAssColor(item.bgColor || '#0B0D12', bgAlphaOv);
      const bord = item.outline ? 2 : 0;
      const animTag = item.animation === 'fade' ? '\\fad(200,200)' : item.animation === 'pop' ? '\\fad(120,120)' : '';
      const clean = item.text.replace(/\r?\n/g, '\\N').replace(/[{}]/g, '');
      const tags = `{\\pos(${px},${py})\\fs${fsPx}\\c${fg}\\4c${bg}\\bord${bord}${animTag}}`;
      return `Dialogue: 1,${formatAssTime(item.timelineStart)},${formatAssTime(item.timelineStart + item.duration)},OverlayText,,0,0,0,,${tags}${clean}`;
    });

  fs.writeFileSync(outPath, header + [...subLines, ...textOverlayLines].join('\n'), 'utf8');
}

function buildAtempoChain(speed: number): string {
  const s = Math.max(0.25, Math.min(4.0, speed));
  if (Math.abs(s - 1) < 0.01) return '';
  const parts: string[] = [];
  let rem = s;
  while (rem > 2.0) {
    parts.push('atempo=2.0');
    rem /= 2.0;
  }
  while (rem < 0.5) {
    parts.push('atempo=0.5');
    rem /= 0.5;
  }
  parts.push(`atempo=${rem.toFixed(4)}`);
  return parts.join(',');
}

export async function synthesizeStarterSounds(
  soundsDir: string
): Promise<Array<{ id: string; name: string; filename: string; category: string; mood: string; energy: 'low' | 'medium' | 'high'; tempo: string; useCase: string; characteristics: string; tags: string[] }>> {
  const specs = [
    {
      id: 'starter-pop-ding',
      name: 'Pop Ding (提示叮)',
      filename: 'starter_pop_ding.wav',
      category: 'Notification',
      mood: 'Bright & Playful',
      energy: 'medium' as const,
      tempo: 'One-shot',
      useCase: 'Key takeaways, prices, and on-screen callouts',
      characteristics: 'Crisp harmonic bell pop',
      tags: ['Pop', 'Ding', 'Callout', 'Built-in'],
      cmdArgs: ['-y', '-f', 'lavfi', '-i', 'sine=frequency=1180:duration=0.35', '-af', 'afade=t=in:d=0.01,afade=t=out:st=0.08:d=0.27,volume=0.65', '-ar', '44100', '-ac', '2'],
    },
    {
      id: 'starter-whoosh',
      name: 'Fast Whoosh (转场风声)',
      filename: 'starter_whoosh.wav',
      category: 'Whoosh',
      mood: 'Energetic',
      energy: 'high' as const,
      tempo: 'Fast',
      useCase: 'Zoom transitions, scene changes, and fast cuts',
      characteristics: 'Bandpass noise air sweep',
      tags: ['Whoosh', 'Transition', 'Zoom', 'Built-in'],
      cmdArgs: ['-y', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:duration=0.45', '-af', 'bandpass=f=900:w=800,afade=t=in:d=0.14,afade=t=out:st=0.22:d=0.23,volume=0.8', '-ar', '44100', '-ac', '2'],
    },
    {
      id: 'starter-chime',
      name: 'Sparkle Chime (高亮音效)',
      filename: 'starter_chime.wav',
      category: 'Pop',
      mood: 'Uplifting',
      energy: 'medium' as const,
      tempo: 'One-shot',
      useCase: 'Positive product results and Taglish hook reveals',
      characteristics: 'Warm dual-tone sparkle chime',
      tags: ['Chime', 'Sparkle', 'Positive', 'Built-in'],
      cmdArgs: ['-y', '-f', 'lavfi', '-i', 'sine=frequency=880:duration=0.55', '-f', 'lavfi', '-i', 'sine=frequency=1320:duration=0.55', '-filter_complex', '[0:a][1:a]amix=inputs=2:normalize=0,afade=t=in:d=0.02,afade=t=out:st=0.12:d=0.43,volume=0.55', '-ar', '44100', '-ac', '2'],
    },
    {
      id: 'starter-bass-hit',
      name: 'Bass Impact (重音提示)',
      filename: 'starter_bass_hit.wav',
      category: 'Impact',
      mood: 'Dramatic',
      energy: 'high' as const,
      tempo: 'Punchy',
      useCase: 'Surprise moments, bold statements, and hook drops',
      characteristics: 'Punchy sub-bass thump',
      tags: ['Bass', 'Dramatic', 'Impact', 'Built-in'],
      cmdArgs: ['-y', '-f', 'lavfi', '-i', 'sine=frequency=72:duration=0.45', '-af', 'afade=t=in:d=0.01,afade=t=out:st=0.06:d=0.39,volume=0.85', '-ar', '44100', '-ac', '2'],
    },
  ];

  const created: Array<{ id: string; name: string; filename: string; category: string; mood: string; energy: 'low' | 'medium' | 'high'; tempo: string; useCase: string; characteristics: string; tags: string[] }> = [];
  for (const s of specs) {
    const outPath = path.join(soundsDir, s.filename);
    if (!fs.existsSync(outPath)) {
      await execFileAsync(resolveFfmpegBin(), [...s.cmdArgs, outPath]);
    }
    created.push({
      id: s.id,
      name: s.name,
      filename: s.filename,
      category: s.category,
      mood: s.mood,
      energy: s.energy,
      tempo: s.tempo,
      useCase: s.useCase,
      characteristics: s.characteristics,
      tags: s.tags,
    });
  }
  return created;
}

export function cancelExportJob(jobId: string): boolean {
  const proc = activeRenderProcs.get(jobId);
  if (!proc) return false;
  proc.kill('SIGTERM');
  activeRenderProcs.delete(jobId);
  return true;
}

export async function renderProjectToMp4(
  jobId: string,
  project: ProjectData,
  settings: ExportSettings,
  onUpdate: (patch: Partial<ExportJobStatus>) => void
): Promise<ExportJobStatus['exportRecord']> {
  const clips = [...project.clips].sort((a, b) => a.timelineStart - b.timelineStart);
  if (clips.length === 0) {
    throw new Error('Timeline has no video clips to export.');
  }

  const { w, h } = getCanvasDimensions(settings.aspectRatio, settings.resolution);
  const totalDuration = clips.reduce((max, c) => {
    const speed = Math.max(0.5, Math.min(3, c.speed ?? 1));
    return Math.max(max, c.timelineStart + (c.sourceEnd - c.sourceStart) / speed);
  }, 0);
  if (totalDuration <= 0.05) {
    throw new Error('Timeline duration is too short to export.');
  }

  const args: string[] = ['-y'];
  const filterParts: string[] = [];

  // Map unique asset inputs
  const assetInputIndex = new Map<string, number>();
  let nextInputIdx = 0;

  for (const clip of clips) {
    const asset = project.assets.find((a) => a.id === clip.assetId);
    if (!asset) throw new Error(`Missing media asset for clip ${clip.label}`);
    const safePath = resolveSafeFile(UPLOADS_DIR, asset.storedFilename);
    if (!safePath || !fs.existsSync(safePath)) {
      throw new Error(`Source file missing on disk: ${asset.originalName}`);
    }
    if (!assetInputIndex.has(asset.id)) {
      assetInputIndex.set(asset.id, nextInputIdx++);
      args.push('-i', safePath);
    }
  }

  // Color grading & 9:16 Reframe filter chain
  const color = project.colorGrade;
  const reframeX = color?.reframeX ?? 0;
  const useSmartCrop = Math.abs(reframeX) > 0.5;
  const scalePad = useSmartCrop
    ? `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}:x='(iw-ow)*${((Math.max(-50, Math.min(50, reframeX)) + 50) / 100).toFixed(3)}':y='(ih-oh)/2',setsar=1,fps=${settings.fps},format=yuv420p`
    : `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=${settings.fps},format=yuv420p`;

  const colorFilters: string[] = [];
  if (color) {
    const br = Math.max(-0.3, Math.min(0.3, color.brightness ?? 0));
    const ct = Math.max(0.7, Math.min(1.5, color.contrast ?? 1));
    const sat = Math.max(0.5, Math.min(1.8, color.saturation ?? 1));
    if (Math.abs(br) > 0.01 || Math.abs(ct - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
      colorFilters.push(`eq=brightness=${br.toFixed(3)}:contrast=${ct.toFixed(3)}:saturation=${sat.toFixed(3)}`);
    }
    const warm = Math.max(-0.35, Math.min(0.35, color.warmth ?? 0));
    if (Math.abs(warm) > 0.01) {
      colorFilters.push(`colorbalance=rs=${warm.toFixed(3)}:bs=${(-warm).toFixed(3)}`);
    }
    if ((color.skinSmooth ?? 0) > 0.05) {
      const s = Math.min(1, color.skinSmooth);
      colorFilters.push(`hqdn3d=${(s * 5).toFixed(1)}:${(s * 3.5).toFixed(1)}:3:3`);
    }
    if ((color.sharpen ?? 0) > 0.05) {
      const sh = Math.min(1, color.sharpen) * 1.1;
      colorFilters.push(`unsharp=5:5:${sh.toFixed(2)}:5:5:0.0`);
    }
  }
  const colorStr = colorFilters.length > 0 ? ',' + colorFilters.join(',') : '';

  // Build per-clip video + audio segments
  const clipVLabels: string[] = [];
  const clipALabels: string[] = [];
  const clipDurations: number[] = [];

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const asset = project.assets.find((a) => a.id === clip.assetId)!;
    const inIdx = assetInputIndex.get(asset.id)!;
    const speed = Math.max(0.5, Math.min(3.0, clip.speed ?? 1.0));
    const dur = Math.max(0.05, (clip.sourceEnd - clip.sourceStart) / speed);
    clipDurations.push(dur);

    const vLabel = `cv${i}`;
    const aLabel = `ca${i}`;

    const zoomFilter = buildZoomCropFilter(clip.zoomKeyframes || [], dur, w, h);
    const ptsExpr = Math.abs(speed - 1) < 0.01 ? 'PTS-STARTPTS' : `(PTS-STARTPTS)/${speed.toFixed(4)}`;

    filterParts.push(
      `[${inIdx}:v]trim=start=${clip.sourceStart.toFixed(3)}:end=${clip.sourceEnd.toFixed(3)},setpts=${ptsExpr},${scalePad}${colorStr}${zoomFilter ? ',' + zoomFilter : ''}[${vLabel}]`
    );

    if (asset.hasAudio && !clip.muted) {
      const vol = Math.max(0, Math.min(2.5, clip.volume ?? 1));
      const atempo = buildAtempoChain(speed);
      const fades: string[] = [];
      if (clip.fadeIn > 0.02) {
        fades.push(`afade=t=in:st=0:d=${Math.min(dur / 2, clip.fadeIn).toFixed(3)}`);
      }
      if (clip.fadeOut > 0.02) {
        const st = Math.max(0, dur - Math.min(dur / 2, clip.fadeOut));
        fades.push(`afade=t=out:st=${st.toFixed(3)}:d=${Math.min(dur / 2, clip.fadeOut).toFixed(3)}`);
      }
      const extras = [atempo, `volume=${vol.toFixed(2)}`, ...fades].filter(Boolean).join(',');
      filterParts.push(
        `[${inIdx}:a]atrim=start=${clip.sourceStart.toFixed(3)}:end=${clip.sourceEnd.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,${extras}[${aLabel}]`
      );
    } else {
      filterParts.push(
        `anullsrc=channel_layout=stereo:sample_rate=44100,atrim=0:${dur.toFixed(3)},asetpts=PTS-STARTPTS[${aLabel}]`
      );
    }

    clipVLabels.push(vLabel);
    clipALabels.push(aLabel);
  }

  // Chain clips with native xfade transitions where placed at clip boundaries, or concat
  let mainV = clipVLabels[0];
  let mainA = clipALabels[0];

  if (clips.length > 1) {
    let runningDur = clipDurations[0];
    for (let i = 1; i < clips.length; i++) {
      const junctionTime = clips[i].timelineStart;
      const matchingTrans = project.transitionItems.find(
        (t) => t.kind === 'native' && t.xfadeName && Math.abs(t.timelineTime - junctionTime) < 0.6
      );
      const nextV = clipVLabels[i];
      const nextA = clipALabels[i];
      const outV = `mv${i}`;
      const outA = `ma${i}`;

      if (
        matchingTrans &&
        matchingTrans.xfadeName &&
        runningDur > matchingTrans.duration + 0.12 &&
        clipDurations[i] > matchingTrans.duration + 0.12
      ) {
        const td = Math.min(1.5, Math.max(0.15, matchingTrans.duration));
        const offset = Math.max(0.05, runningDur - td);
        filterParts.push(
          `[${mainV}][${nextV}]xfade=transition=${matchingTrans.xfadeName}:duration=${td.toFixed(3)}:offset=${offset.toFixed(3)}[${outV}]`
        );
        filterParts.push(
          `[${mainA}][${nextA}]acrossfade=d=${td.toFixed(3)}[${outA}]`
        );
        runningDur = runningDur + clipDurations[i] - td;
      } else {
        filterParts.push(`[${mainV}][${nextV}]concat=n=2:v=1:a=0[${outV}]`);
        filterParts.push(`[${mainA}][${nextA}]concat=n=2:v=0:a=1[${outA}]`);
        runningDur += clipDurations[i];
      }
      mainV = outV;
      mainA = outA;
    }
  }

  // Overlay items (images and overlay videos)
  for (let i = 0; i < (project.overlayItems?.length ?? 0); i++) {
    const ov = project.overlayItems[i];
    const ovAsset = project.assets.find((a) => a.id === ov.assetId);
    if (!ovAsset) continue;
    const safeOvPath = resolveSafeFile(UPLOADS_DIR, ovAsset.storedFilename);
    if (!safeOvPath || !fs.existsSync(safeOvPath)) continue;

    const ovInIdx = nextInputIdx++;
    if (ov.mediaType === 'image') {
      args.push('-loop', '1', '-t', ov.duration.toFixed(3), '-i', safeOvPath);
    } else {
      args.push('-i', safeOvPath);
    }

    const targetOvW = Math.max(32, Math.round(w * Math.max(0.1, Math.min(1.0, ov.scale))));
    const ovStart = Math.max(0, ov.timelineStart);
    const ovEnd = ovStart + Math.max(0.1, ov.duration);
    const ovPrep = `ovp${i}`;
    const ovOut = `ovo${i}`;
    const alpha = Math.max(0.05, Math.min(1, ov.opacity ?? 1)).toFixed(2);

    if (ov.mediaType === 'image') {
      filterParts.push(
        `[${ovInIdx}:v]scale=${targetOvW}:-2,format=rgba,colorchannelmixer=aa=${alpha},setpts=PTS-STARTPTS+${ovStart.toFixed(3)}/TB[${ovPrep}]`
      );
    } else {
      filterParts.push(
        `[${ovInIdx}:v]trim=start=${(ov.sourceStart || 0).toFixed(3)}:duration=${ov.duration.toFixed(3)},setpts=PTS-STARTPTS+${ovStart.toFixed(3)}/TB,scale=${targetOvW}:-2,format=rgba,colorchannelmixer=aa=${alpha}[${ovPrep}]`
      );
    }

    const xFrac = Math.max(0, Math.min(1, ov.x / 100)).toFixed(3);
    const yFrac = Math.max(0, Math.min(1, ov.y / 100)).toFixed(3);
    filterParts.push(
      `[${mainV}][${ovPrep}]overlay=x='(W-w)*${xFrac}':y='(H-h)*${yFrac}':enable='between(t,${ovStart.toFixed(3)},${ovEnd.toFixed(3)})':eof_action=pass[${ovOut}]`
    );
    mainV = ovOut;
  }

  // Video transition assets placed at timeline times
  for (let i = 0; i < (project.transitionItems?.length ?? 0); i++) {
    const tr = project.transitionItems[i];
    if (tr.kind !== 'video_asset' || !tr.assetUrl) continue;
    const trFilename = path.basename(tr.assetUrl);
    const safeTrPath = resolveSafeFile(TRANSITIONS_DIR, trFilename);
    if (!safeTrPath || !fs.existsSync(safeTrPath)) continue;

    const trIdx = nextInputIdx++;
    args.push('-i', safeTrPath);
    const trStart = Math.max(0, tr.timelineTime - tr.duration / 2);
    const trEnd = trStart + tr.duration;
    const trPrep = `trp${i}`;
    const trOut = `tro${i}`;
    filterParts.push(
      `[${trIdx}:v]trim=0:${tr.duration.toFixed(3)},setpts=PTS-STARTPTS+${trStart.toFixed(3)}/TB,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},format=rgba,colorchannelmixer=aa=0.75[${trPrep}]`
    );
    filterParts.push(
      `[${mainV}][${trPrep}]overlay=0:0:enable='between(t,${trStart.toFixed(3)},${trEnd.toFixed(3)})':eof_action=pass[${trOut}]`
    );
    mainV = trOut;
  }

  // Burn subtitles and/or floating text overlays via libass
  const tempAssPath = path.join(TEMP_DIR, `${jobId}.ass`);
  let createdAss = false;
  const hasSubsToBurn =
    settings.burnSubtitles && project.subtitleStyle.enabled && project.subtitles.length > 0;
  const hasTextOverlays = (project.textOverlays ?? []).some(
    (item) => item.duration > 0.05 && item.text.trim().length > 0
  );
  if (hasSubsToBurn || hasTextOverlays) {
    generateAssFile(project, hasSubsToBurn, w, h, tempAssPath);
    createdAss = true;
    const escapedAss = tempAssPath.replace(/\\/g, '/').replace(/:/g, '\\:');
    const subOut = 'vsub';
    filterParts.push(`[${mainV}]ass='${escapedAss}'[${subOut}]`);
    mainV = subOut;
  }

  // Voice Denoise & Clarity Enhancement
  if (project.audioEnhance?.denoiseEnabled || project.audioEnhance?.voiceClarity) {
    const voiceFilters: string[] = [];
    if (project.audioEnhance.denoiseEnabled) {
      const nr = Math.round(8 + Math.max(0.2, Math.min(1, project.audioEnhance.denoiseStrength ?? 0.6)) * 16);
      voiceFilters.push(`highpass=f=85,afftdn=nr=${nr}:nf=-25`);
    }
    if (project.audioEnhance.voiceClarity) {
      voiceFilters.push('treble=g=2.5:f=3500');
    }
    const enhOut = 'aenh';
    filterParts.push(`[${mainA}]${voiceFilters.join(',')}[${enhOut}]`);
    mainA = enhOut;
  }

  // BGM Background Music Track + Sidechain Auto-Ducking
  if (project.bgmTrack && project.bgmTrack.url) {
    const bgmFile = path.basename(project.bgmTrack.url);
    const safeBgmPath =
      resolveSafeFile(UPLOADS_DIR, bgmFile) ?? resolveSafeFile(SOUNDS_DIR, bgmFile);
    if (safeBgmPath && fs.existsSync(safeBgmPath)) {
      const bgmIdx = nextInputIdx++;
      if (project.bgmTrack.loop) {
        args.push('-stream_loop', '-1');
      }
      args.push('-i', safeBgmPath);
      const bgmVol = Math.max(0.02, Math.min(1.5, project.bgmTrack.volume ?? 0.35));
      const bgmFades: string[] = [];
      if ((project.bgmTrack.fadeIn ?? 0) > 0.05) {
        bgmFades.push(`afade=t=in:st=0:d=${Math.min(3, project.bgmTrack.fadeIn).toFixed(2)}`);
      }
      if ((project.bgmTrack.fadeOut ?? 0) > 0.05) {
        const st = Math.max(0, totalDuration - Math.min(3, project.bgmTrack.fadeOut));
        bgmFades.push(`afade=t=out:st=${st.toFixed(2)}:d=${Math.min(3, project.bgmTrack.fadeOut).toFixed(2)}`);
      }
      const fadeChain = bgmFades.length > 0 ? ',' + bgmFades.join(',') : '';
      filterParts.push(
        `[${bgmIdx}:a]atrim=0:${totalDuration.toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,volume=${bgmVol.toFixed(2)}${fadeChain}[abgmRaw]`
      );

      if (project.bgmTrack.duckingEnabled) {
        const ratio = Math.max(2, Math.min(12, Math.round(2 + (project.bgmTrack.duckingAmount ?? 0.6) * 10)));
        filterParts.push(`[${mainA}]asplit=2[avoice][avoiceSc]`);
        filterParts.push(
          `[abgmRaw][avoiceSc]sidechaincompress=threshold=0.035:ratio=${ratio}:attack=60:release=450[abgmDuck]`
        );
        filterParts.push(
          `[avoice][abgmDuck]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aWithBgm]`
        );
      } else {
        filterParts.push(
          `[${mainA}][abgmRaw]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aWithBgm]`
        );
      }
      mainA = 'aWithBgm';
    }
  }

  // Sound effects mixing
  const sfxLabels: string[] = [];
  for (let i = 0; i < (project.soundItems?.length ?? 0); i++) {
    const sItem = project.soundItems[i];
    const sFilename = path.basename(sItem.url);
    const safeSoundPath = resolveSafeFile(SOUNDS_DIR, sFilename);
    if (!safeSoundPath || !fs.existsSync(safeSoundPath)) continue;

    const sIdx = nextInputIdx++;
    args.push('-i', safeSoundPath);
    const sLabel = `sfx${i}`;
    const delayMs = Math.max(0, Math.round(sItem.timelineStart * 1000));
    const vol = Math.max(0, Math.min(2.0, sItem.volume ?? 0.8));
    filterParts.push(
      `[${sIdx}:a]atrim=0:${Math.max(0.1, sItem.duration).toFixed(3)},asetpts=PTS-STARTPTS,aformat=sample_rates=44100:channel_layouts=stereo,volume=${vol.toFixed(2)},adelay=${delayMs}|${delayMs}[${sLabel}]`
    );
    sfxLabels.push(sLabel);
  }

  if (sfxLabels.length > 0) {
    const mixInputs = [`[${mainA}]`, ...sfxLabels.map((l) => `[${l}]`)].join('');
    const mixedOut = 'amixed';
    const weights = ['1', ...sfxLabels.map(() => '1')].join(' ');
    filterParts.push(
      `${mixInputs}amix=inputs=${1 + sfxLabels.length}:duration=first:dropout_transition=0:weights='${weights}':normalize=0[${mixedOut}]`
    );
    mainA = mixedOut;
  }

  if (settings.normalizeAudio) {
    const normOut = 'anorm';
    filterParts.push(`[${mainA}]loudnorm=I=-14:TP=-1.5:LRA=11[${normOut}]`);
    mainA = normOut;
  }

  const outFilename = `phtalk_${project.id}_${Date.now()}.mp4`;
  const outPath = path.join(EXPORTS_DIR, outFilename);

  args.push(
    '-filter_complex',
    filterParts.join(';'),
    '-map',
    `[${mainV}]`,
    '-map',
    `[${mainA}]`,
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    outPath
  );

  onUpdate({ status: 'rendering', progress: 5, stage: 'Encoding video & mixing audio tracks' });

  try {
    await new Promise<void>((resolve, reject) => {
      const proc = spawn(resolveFfmpegBin(), args, { stdio: ['ignore', 'pipe', 'pipe'] });
      activeRenderProcs.set(jobId, proc);

      let stderrTail = '';
      let progressBuf = '';

      proc.stdout.on('data', (chunk: Buffer) => {
        progressBuf += chunk.toString();
        const lines = progressBuf.split(/\r?\n/);
        progressBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('out_time_us=')) {
            const us = Number(line.slice('out_time_us='.length));
            if (Number.isFinite(us) && totalDuration > 0) {
              const sec = us / 1_000_000;
              const pct = Math.min(97, Math.max(5, Math.round((sec / totalDuration) * 95)));
              onUpdate({ progress: pct, stage: `Rendering ${sec.toFixed(1)}s / ${totalDuration.toFixed(1)}s` });
            }
          }
        }
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        stderrTail = (stderrTail + chunk.toString()).slice(-1500);
      });

      proc.on('close', (code, signal) => {
        activeRenderProcs.delete(jobId);
        if (signal === 'SIGTERM') {
          reject(new Error('EXPORT_CANCELLED'));
        } else if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg render exited with code ${code}: ${stderrTail.slice(-400)}`));
        }
      });

      proc.on('error', (err) => {
        activeRenderProcs.delete(jobId);
        reject(err);
      });
    });

    const stat = fs.statSync(outPath);
    return {
      id: jobId,
      filename: outFilename,
      url: `/api/exports/file/${outFilename}`,
      settings,
      createdAt: new Date().toISOString(),
      sizeBytes: stat.size,
    };
  } finally {
    if (createdAss && fs.existsSync(tempAssPath)) {
      fs.unlinkSync(tempAssPath);
    }
  }
}
