import type {
  DetectedCutSegment,
  ProjectData,
  SmartSilenceSettings,
  SoundTimelineItem,
  SubtitleSegment,
  TimelineClip,
  TransitionTimelineItem,
} from '../types/editor';
import type { TranslationKey } from './i18n';

export interface QuickEditPreset {
  id: string;
  labelKey: TranslationKey;
  descriptionKey: TranslationKey;
  silence: SmartSilenceSettings;
  addEmphasisZooms: boolean;
}

export const QUICK_EDIT_PRESETS: QuickEditPreset[] = [
  {
    id: 'filipino_natural',
    labelKey: 'presetNaturalName',
    descriptionKey: 'presetNaturalDesc',
    silence: {
      mode: 'gentle',
      minSilenceMs: 600,
      preRollMs: 130,
      postRollMs: 130,
      noiseThresholdDb: -40,
      breathPreservation: true,
      sentenceEndProtection: true,
      fillerWordDetection: false,
      repeatedSpeechDetection: true,
    },
    addEmphasisZooms: false,
  },
  {
    id: 'taglish_social',
    labelKey: 'presetTaglishName',
    descriptionKey: 'presetTaglishDesc',
    silence: {
      mode: 'standard',
      minSilenceMs: 360,
      preRollMs: 85,
      postRollMs: 85,
      noiseThresholdDb: -38,
      breathPreservation: true,
      sentenceEndProtection: true,
      fillerWordDetection: true,
      repeatedSpeechDetection: true,
    },
    addEmphasisZooms: true,
  },
  {
    id: 'fast_tiktok',
    labelKey: 'presetTiktokName',
    descriptionKey: 'presetTiktokDesc',
    silence: {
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
    addEmphasisZooms: true,
  },
  {
    id: 'pro_educational',
    labelKey: 'presetEduName',
    descriptionKey: 'presetEduDesc',
    silence: {
      mode: 'standard',
      minSilenceMs: 450,
      preRollMs: 110,
      postRollMs: 110,
      noiseThresholdDb: -39,
      breathPreservation: true,
      sentenceEndProtection: true,
      fillerWordDetection: true,
      repeatedSpeechDetection: true,
    },
    addEmphasisZooms: true,
  },
  {
    id: 'product_review',
    labelKey: 'presetReviewName',
    descriptionKey: 'presetReviewDesc',
    silence: {
      mode: 'standard',
      minSilenceMs: 340,
      preRollMs: 80,
      postRollMs: 80,
      noiseThresholdDb: -37,
      breathPreservation: true,
      sentenceEndProtection: true,
      fillerWordDetection: true,
      repeatedSpeechDetection: true,
    },
    addEmphasisZooms: true,
  },
];

export function remapSubtitlesToClips(
  subtitles: SubtitleSegment[],
  clips: TimelineClip[]
): SubtitleSegment[] {
  const sorted = [...clips].sort((a, b) => a.timelineStart - b.timelineStart);
  const remapped: SubtitleSegment[] = [];
  for (const sub of subtitles) {
    for (const c of sorted) {
      const spd = Math.max(0.25, c.speed ?? 1);
      const overlapStart = Math.max(sub.sourceStart, c.sourceStart);
      const overlapEnd = Math.min(sub.sourceEnd, c.sourceEnd);
      if (overlapEnd - overlapStart > 0.08) {
        remapped.push({
          ...sub,
          start: Math.round((c.timelineStart + (overlapStart - c.sourceStart) / spd) * 1000) / 1000,
          end: Math.round((c.timelineStart + (overlapEnd - c.sourceStart) / spd) * 1000) / 1000,
        });
        break;
      }
    }
  }
  return remapped;
}

export function applyCutsToProject(
  baseProject: ProjectData,
  cutsToApply: DetectedCutSegment[],
  addEmphasisZooms = false
): ProjectData {
  const sortedCuts = [...cutsToApply]
    .filter((c) => c.approved && !c.applied)
    .sort((a, b) => a.cutStart - b.cutStart);

  if (sortedCuts.length === 0) {
    if (!addEmphasisZooms) return baseProject;
    return {
      ...baseProject,
      clips: baseProject.clips.map((clip, idx) => {
        const spd = Math.max(0.25, clip.speed ?? 1);
        const dur = (clip.sourceEnd - clip.sourceStart) / spd;
        if (idx % 2 === 1 && (clip.zoomKeyframes ?? []).length === 0 && dur > 1.2) {
          return {
            ...clip,
            zoomKeyframes: [
              { id: `zk-${Date.now()}-${idx}-a`, time: 0, scale: 1.0, x: 50, y: 42, easing: 'ease-in-out' },
              {
                id: `zk-${Date.now()}-${idx}-b`,
                time: Math.min(0.4, dur * 0.4),
                scale: 1.12,
                x: 50,
                y: 40,
                easing: 'ease-in-out',
              },
            ],
          };
        }
        return clip;
      }),
    };
  }

  const newClips: TimelineClip[] = [];
  let timelineCursor = 0;

  for (const clip of [...baseProject.clips].sort((a, b) => a.timelineStart - b.timelineStart)) {
    const spd = Math.max(0.25, clip.speed ?? 1);
    let cursor = clip.sourceStart;
    for (const cut of sortedCuts) {
      if (cut.cutEnd <= cursor || cut.cutStart >= clip.sourceEnd) continue;
      if (cut.cutStart > cursor + 0.08) {
        const segDur = (cut.cutStart - cursor) / spd;
        newClips.push({
          ...clip,
          id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourceStart: Math.round(cursor * 1000) / 1000,
          sourceEnd: Math.round(cut.cutStart * 1000) / 1000,
          timelineStart: Math.round(timelineCursor * 1000) / 1000,
          zoomKeyframes:
            addEmphasisZooms && newClips.length % 3 === 1
              ? [
                  { id: `zk-${Date.now()}-a`, time: 0, scale: 1.0, x: 50, y: 42, easing: 'ease-in-out' },
                  {
                    id: `zk-${Date.now()}-b`,
                    time: Math.min(0.4, segDur * 0.4),
                    scale: 1.12,
                    x: 50,
                    y: 40,
                    easing: 'ease-in-out',
                  },
                ]
              : [],
        });
        timelineCursor += segDur;
      }
      cursor = Math.max(cursor, cut.cutEnd);
    }
    if (clip.sourceEnd > cursor + 0.08) {
      const segDur = (clip.sourceEnd - cursor) / spd;
      newClips.push({
        ...clip,
        id: `clip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sourceStart: Math.round(cursor * 1000) / 1000,
        sourceEnd: Math.round(clip.sourceEnd * 1000) / 1000,
        timelineStart: Math.round(timelineCursor * 1000) / 1000,
        zoomKeyframes:
          addEmphasisZooms && newClips.length % 3 === 1
            ? [
                { id: `zk-${Date.now()}-a`, time: 0, scale: 1.0, x: 50, y: 42, easing: 'ease-in-out' },
                {
                  id: `zk-${Date.now()}-b`,
                  time: Math.min(0.4, segDur * 0.4),
                  scale: 1.12,
                  x: 50,
                  y: 40,
                  easing: 'ease-in-out',
                },
              ]
            : [],
      });
      timelineCursor += segDur;
    }
  }

  const appliedIds = new Set(sortedCuts.map((c) => c.id));
  const remappedSubs = remapSubtitlesToClips(baseProject.subtitles, newClips);

  return {
    ...baseProject,
    clips: newClips,
    subtitles: remappedSubs,
    detectedCuts: baseProject.detectedCuts.map((c) =>
      appliedIds.has(c.id) ? { ...c, applied: true } : c
    ),
  };
}

export function applyAllRecommendations(proj: ProjectData): ProjectData {
  const newSounds: SoundTimelineItem[] = proj.soundRecommendations
    .filter((r) => r.status === 'pending')
    .map((r) => ({
      id: `sitem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      soundAssetId: r.soundAssetId,
      name: r.soundName,
      url: r.soundUrl,
      timelineStart: r.timelineTime,
      duration: r.duration,
      volume: r.volume,
      reason: r.reason,
      source: 'ai_auto',
    }));

  const newTransitions: TransitionTimelineItem[] = proj.transitionRecommendations
    .filter((r) => r.status === 'pending')
    .map((r) => ({
      id: `titem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      transitionId: r.transitionId,
      name: r.transitionName,
      kind: r.kind,
      xfadeName: r.xfadeName,
      timelineTime: r.timelineTime,
      duration: r.duration,
      reason: r.reason,
      source: 'ai_auto',
    }));

  return {
    ...proj,
    soundItems: [...(proj.soundItems ?? []), ...newSounds],
    transitionItems: [...(proj.transitionItems ?? []), ...newTransitions],
    soundRecommendations: proj.soundRecommendations.map((r) => ({ ...r, status: 'accepted' })),
    transitionRecommendations: proj.transitionRecommendations.map((r) => ({
      ...r,
      status: 'accepted',
    })),
  };
}
