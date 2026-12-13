import { GoogleGenAI, Type } from '@google/genai';
import crypto from 'crypto';
import fs from 'fs';
import type {
  AISoundRecommendation,
  AITransitionRecommendation,
  MediaAsset,
  SoundLibraryAsset,
  SpeechAnalysisResult,
  SpeechLanguage,
  SubtitleSegment,
  TransitionLibraryAsset,
} from '../src/types/editor.ts';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function normalizeLanguage(lang: string | undefined): SpeechLanguage {
  const val = (lang ?? '').toLowerCase();
  if (val.includes('taglish')) return 'Taglish';
  if (val.includes('tagalog') || val.includes('filipino')) return 'Tagalog';
  if (val.includes('philippine') || val.includes('english')) return 'Philippine English';
  if (val.includes('mix')) return 'Mixed';
  return 'Taglish';
}

export async function transcribeAndAnalyzeFilipinoSpeech(
  audioMp3Path: string,
  durationSec: number
): Promise<SpeechAnalysisResult> {
  const ai = getAiClient();
  const audioBytes = fs.readFileSync(audioMp3Path);
  const base64Audio = audioBytes.toString('base64');
  const audioPart = {
    inlineData: {
      mimeType: 'audio/mp3',
      data: base64Audio,
    },
  };

  // Step 1: Verbatim ASR using gemini-3.5-transcribe
  const asrResponse = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        audioPart,
        {
          text: 'Transcribe this audio verbatim. The speaker may speak Tagalog, Taglish (code-switching between Tagalog and English), or Philippine English. Preserve all spoken filler words (uhm, ah, ano, kumbaga, parang, ba, like, you know), false starts, and repeated phrases exactly as spoken with natural punctuation.',
        },
      ],
    },
  });

  const verbatimTranscript = (asrResponse.text ?? '').trim();
  if (!verbatimTranscript) {
    throw new Error('No speech could be transcribed from the uploaded video audio.');
  }

  // Step 2: Contextual alignment, timestamps, language breakdown, fillers, and repetitions via gemini-4-hydrogen
  const structuredResponse = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        audioPart,
        {
          text: `Analyze this Filipino talking-head audio (total duration ${durationSec.toFixed(2)} seconds).
Verified verbatim transcript:
"""
${verbatimTranscript}
"""

Instructions:
1. Break the speech into accurate subtitle segments with precise start and end timestamps in seconds (0 to ${durationSec.toFixed(2)}). Keep segments crisp for short-form video (3 to 10 words per segment).
2. Detect the primary speech language: "Tagalog", "Taglish", or "Philippine English" (handle code-switching accurately).
3. Estimate tagalogPct and englishPct (summing to 100) and speakingPaceWpm.
4. Mark hasSentenceEnd=true if a segment ends a complete sentence (., ?, !).
5. Identify every filler word instance (e.g. "uhm", "ah", "ano", "kumbaga", "parang", "so yeah", "like", "you know") with exact start/end timestamps in seconds.
6. Identify any repeated speech or false starts (where the speaker restarts or repeats a phrase) with exact start/end timestamps.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedLanguage: { type: Type.STRING },
          languageConfidence: { type: Type.NUMBER },
          tagalogPct: { type: Type.NUMBER },
          englishPct: { type: Type.NUMBER },
          languageNotes: { type: Type.STRING },
          speakingPaceWpm: { type: Type.NUMBER },
          segments: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                start: { type: Type.NUMBER },
                end: { type: Type.NUMBER },
                text: { type: Type.STRING },
                language: { type: Type.STRING },
                isFiller: { type: Type.BOOLEAN },
                isRepeated: { type: Type.BOOLEAN },
                hasSentenceEnd: { type: Type.BOOLEAN },
                confidence: { type: Type.NUMBER },
              },
              required: ['start', 'end', 'text', 'language', 'hasSentenceEnd'],
            },
          },
          fillerInstances: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                word: { type: Type.STRING },
                start: { type: Type.NUMBER },
                end: { type: Type.NUMBER },
                context: { type: Type.STRING },
              },
              required: ['word', 'start', 'end', 'context'],
            },
          },
          repeatedInstances: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phrase: { type: Type.STRING },
                start: { type: Type.NUMBER },
                end: { type: Type.NUMBER },
                reason: { type: Type.STRING },
              },
              required: ['phrase', 'start', 'end', 'reason'],
            },
          },
        },
        required: [
          'detectedLanguage',
          'languageConfidence',
          'tagalogPct',
          'englishPct',
          'speakingPaceWpm',
          'segments',
          'fillerInstances',
          'repeatedInstances',
        ],
      },
    },
  });

  const parsed = JSON.parse((structuredResponse.text ?? '{}').trim()) as {
    detectedLanguage?: string;
    languageConfidence?: number;
    tagalogPct?: number;
    englishPct?: number;
    languageNotes?: string;
    speakingPaceWpm?: number;
    segments?: Array<{
      start: number;
      end: number;
      text: string;
      language?: string;
      isFiller?: boolean;
      isRepeated?: boolean;
      hasSentenceEnd?: boolean;
      confidence?: number;
    }>;
    fillerInstances?: Array<{
      word: string;
      start: number;
      end: number;
      context: string;
    }>;
    repeatedInstances?: Array<{
      phrase: string;
      start: number;
      end: number;
      reason: string;
    }>;
  };

  const segments: SubtitleSegment[] = (parsed.segments ?? [])
    .map((s) => {
      const start = Math.max(0, Math.min(durationSec, Number(s.start) || 0));
      const end = Math.max(start + 0.15, Math.min(durationSec, Number(s.end) || start + 0.5));
      return {
        id: `sub-${crypto.randomBytes(4).toString('hex')}`,
        start: Math.round(start * 1000) / 1000,
        end: Math.round(end * 1000) / 1000,
        sourceStart: Math.round(start * 1000) / 1000,
        sourceEnd: Math.round(end * 1000) / 1000,
        text: (s.text ?? '').trim(),
        language: normalizeLanguage(s.language || parsed.detectedLanguage),
        isFiller: Boolean(s.isFiller),
        isRepeated: Boolean(s.isRepeated),
        hasSentenceEnd: Boolean(s.hasSentenceEnd),
        confidence: typeof s.confidence === 'number' ? s.confidence : 0.9,
      };
    })
    .filter((s) => s.text.length > 0);

  return {
    detectedLanguage: normalizeLanguage(parsed.detectedLanguage),
    languageConfidence: Math.max(0, Math.min(1, Number(parsed.languageConfidence) || 0.85)),
    languageBreakdown: {
      tagalogPct: Math.round(Number(parsed.tagalogPct) || 50),
      englishPct: Math.round(Number(parsed.englishPct) || 50),
      notes: parsed.languageNotes || `Verbatim transcript: "${verbatimTranscript.slice(0, 140)}"`,
    },
    segments,
    fillerInstances: (parsed.fillerInstances ?? []).map((f) => ({
      id: `fil-${crypto.randomBytes(3).toString('hex')}`,
      word: f.word,
      start: Math.max(0, Math.min(durationSec, Number(f.start) || 0)),
      end: Math.max(0, Math.min(durationSec, Number(f.end) || 0)),
      context: f.context || '',
    })),
    repeatedInstances: (parsed.repeatedInstances ?? []).map((r) => ({
      id: `rep-${crypto.randomBytes(3).toString('hex')}`,
      phrase: r.phrase,
      start: Math.max(0, Math.min(durationSec, Number(r.start) || 0)),
      end: Math.max(0, Math.min(durationSec, Number(r.end) || 0)),
      reason: r.reason || '',
    })),
    speakingPaceWpm: Math.round(Number(parsed.speakingPaceWpm) || 130),
    analyzedAt: new Date().toISOString(),
  };
}

export async function classifySoundAssetWithGemini(
  audioPath: string,
  mimeType: string,
  originalName: string,
  duration: number,
  loudnessDb: number
): Promise<{
  category: string;
  mood: string;
  energy: 'low' | 'medium' | 'high';
  tempo: string;
  useCase: string;
  characteristics: string;
  tags: string[];
}> {
  const ai = getAiClient();
  const base64Audio = fs.readFileSync(audioPath).toString('base64');
  const safeMime = mimeType.startsWith('audio/') ? mimeType : 'audio/mp3';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: safeMime,
            data: base64Audio,
          },
        },
        {
          text: `Listen to this uploaded sound effect/audio file ("${originalName}", duration ${duration.toFixed(2)}s, loudness ${loudnessDb.toFixed(1)} dB).
Classify it accurately for a Filipino talking-head video editor.
Choose category and tags from common creator categories: Funny, Comedy, Surprise, Pop, Whoosh, Dramatic, Applause, Emotional, Cinematic, Impact, Notification, Click, Background Music, Transition Sound.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: { type: Type.STRING },
          mood: { type: Type.STRING },
          energy: { type: Type.STRING },
          tempo: { type: Type.STRING },
          useCase: { type: Type.STRING },
          characteristics: { type: Type.STRING },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'category',
          'mood',
          'energy',
          'tempo',
          'useCase',
          'characteristics',
          'tags',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    category?: string;
    mood?: string;
    energy?: string;
    tempo?: string;
    useCase?: string;
    characteristics?: string;
    tags?: string[];
  };

  const e = (parsed.energy ?? '').toLowerCase();
  const energy: 'low' | 'medium' | 'high' =
    e === 'high' ? 'high' : e === 'low' ? 'low' : 'medium';

  return {
    category: parsed.category || 'Transition Sound',
    mood: parsed.mood || 'Neutral',
    energy,
    tempo: parsed.tempo || (duration < 1.5 ? 'One-shot' : 'Steady'),
    useCase: parsed.useCase || 'Scene emphasis and talking-head highlights',
    characteristics: parsed.characteristics || 'Uploaded audio asset',
    tags: (parsed.tags ?? []).slice(0, 8),
  };
}

export async function classifyTransitionAssetWithGemini(
  thumbnailJpgPath: string,
  originalName: string,
  duration: number
): Promise<{
  transitionType: string;
  motionDirection: string;
  visualStyle: string;
  bestUsage: string;
  tags: string[];
}> {
  const ai = getAiClient();
  const base64Img = fs.readFileSync(thumbnailJpgPath).toString('base64');

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: 'image/jpeg',
            data: base64Img,
          },
        },
        {
          text: `Inspect this frame from an uploaded video transition asset ("${originalName}", duration ${duration.toFixed(2)}s).
Classify its transitionType (Fade, Flash, Zoom, Push, Blur, Spin, Glitch, Wipe, Slide, or Cinematic), motionDirection, visualStyle, bestUsage for talking-head creators, and searchable tags.`,
        },
      ],
    },
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          transitionType: { type: Type.STRING },
          motionDirection: { type: Type.STRING },
          visualStyle: { type: Type.STRING },
          bestUsage: { type: Type.STRING },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'transitionType',
          'motionDirection',
          'visualStyle',
          'bestUsage',
          'tags',
        ],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    transitionType?: string;
    motionDirection?: string;
    visualStyle?: string;
    bestUsage?: string;
    tags?: string[];
  };

  return {
    transitionType: parsed.transitionType || 'Cinematic',
    motionDirection: parsed.motionDirection || 'Dynamic',
    visualStyle: parsed.visualStyle || 'Uploaded transition overlay',
    bestUsage: parsed.bestUsage || 'Topic changes and high-energy cuts',
    tags: (parsed.tags ?? []).slice(0, 8),
  };
}

export async function generateAIRecommendations(params: {
  subtitles: SubtitleSegment[];
  clipBoundaries: number[];
  sounds: SoundLibraryAsset[];
  transitions: TransitionLibraryAsset[];
}): Promise<{
  soundRecommendations: AISoundRecommendation[];
  transitionRecommendations: AITransitionRecommendation[];
}> {
  const ai = getAiClient();
  const { subtitles, clipBoundaries, sounds, transitions } = params;

  const transcriptLines = subtitles
    .map((s) => `[${s.start.toFixed(2)}s - ${s.end.toFixed(2)}s] ${s.text}`)
    .join('\n');

  const soundCatalog = sounds.map((s) => ({
    id: s.id,
    name: s.name,
    category: s.category,
    mood: s.mood,
    useCase: s.useCase,
    tags: s.tags,
    duration: s.duration,
  }));

  const transitionCatalog = transitions.map((t) => ({
    id: t.id,
    name: t.name,
    kind: t.kind,
    transitionType: t.transitionType,
    bestUsage: t.bestUsage,
    tags: t.tags,
    duration: t.duration,
  }));

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are an expert Filipino video editor (Tagalog, Taglish, Philippine English) recommending sound effects and transitions.

Video Timeline Transcript:
${transcriptLines || '(No transcript segments yet)'}

Clip Cut Boundaries (in seconds): ${JSON.stringify(clipBoundaries)}

Available User Sound Library (ONLY choose IDs from this list; if empty, return empty soundRecommendations):
${JSON.stringify(soundCatalog)}

Available Transition Library (prioritize kind="video_asset" user uploads when fitting, otherwise native presets):
${JSON.stringify(transitionCatalog)}

Rules:
- Do NOT insert sound effects randomly. Recommend at most 4 sound effects at meaningful moments (important statements, questions, funny/surprising lines, topic shifts).
- Recommend transitions only at actual clip cut boundaries or major topic changes.
- Only use exact soundAssetId and transitionId values from the lists above.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          soundRecommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                soundAssetId: { type: Type.STRING },
                timelineTime: { type: Type.NUMBER },
                volume: { type: Type.NUMBER },
                reason: { type: Type.STRING },
                matchedContext: { type: Type.STRING },
              },
              required: ['soundAssetId', 'timelineTime', 'volume', 'reason', 'matchedContext'],
            },
          },
          transitionRecommendations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                transitionId: { type: Type.STRING },
                timelineTime: { type: Type.NUMBER },
                reason: { type: Type.STRING },
                matchedContext: { type: Type.STRING },
              },
              required: ['transitionId', 'timelineTime', 'reason', 'matchedContext'],
            },
          },
        },
        required: ['soundRecommendations', 'transitionRecommendations'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    soundRecommendations?: Array<{
      soundAssetId: string;
      timelineTime: number;
      volume: number;
      reason: string;
      matchedContext: string;
    }>;
    transitionRecommendations?: Array<{
      transitionId: string;
      timelineTime: number;
      reason: string;
      matchedContext: string;
    }>;
  };

  const soundMap = new Map(sounds.map((s) => [s.id, s]));
  const transMap = new Map(transitions.map((t) => [t.id, t]));

  const soundRecommendations: AISoundRecommendation[] = [];
  for (const r of parsed.soundRecommendations ?? []) {
    const asset = soundMap.get(r.soundAssetId);
    if (!asset) continue;
    soundRecommendations.push({
      id: `srec-${crypto.randomBytes(4).toString('hex')}`,
      soundAssetId: asset.id,
      soundName: asset.name,
      soundUrl: asset.url,
      timelineTime: Math.max(0, Math.round(r.timelineTime * 100) / 100),
      duration: asset.duration,
      volume: Math.max(0.1, Math.min(1.5, Number(r.volume) || 0.75)),
      reason: r.reason,
      matchedContext: r.matchedContext,
      status: 'pending',
    });
  }

  const transitionRecommendations: AITransitionRecommendation[] = [];
  for (const r of parsed.transitionRecommendations ?? []) {
    const tr = transMap.get(r.transitionId);
    if (!tr) continue;
    transitionRecommendations.push({
      id: `trec-${crypto.randomBytes(4).toString('hex')}`,
      transitionId: tr.id,
      transitionName: tr.name,
      kind: tr.kind,
      xfadeName: tr.xfadeName,
      timelineTime: Math.max(0, Math.round(r.timelineTime * 100) / 100),
      duration: tr.duration,
      reason: r.reason,
      matchedContext: r.matchedContext,
      status: 'pending',
    });
  }

  return { soundRecommendations, transitionRecommendations };
}

export async function naturalLanguageAssetSearch(params: {
  query: string;
  sounds: SoundLibraryAsset[];
  transitions: TransitionLibraryAsset[];
  mediaAssets: MediaAsset[];
}): Promise<{ matchedIds: string[]; explanation: string }> {
  const ai = getAiClient();
  const catalog = [
    ...params.sounds.map((s) => ({
      id: s.id,
      type: 'sound',
      name: s.name,
      category: s.category,
      mood: s.mood,
      useCase: s.useCase,
      tags: s.tags,
    })),
    ...params.transitions.map((t) => ({
      id: t.id,
      type: 'transition',
      name: t.name,
      transitionType: t.transitionType,
      visualStyle: t.visualStyle,
      bestUsage: t.bestUsage,
      tags: t.tags,
    })),
    ...params.mediaAssets.map((m) => ({
      id: m.id,
      type: m.mediaType,
      name: m.originalName,
    })),
  ];

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `User search query: "${params.query}"
Available assets:
${JSON.stringify(catalog)}

Return the IDs of assets that match the user's natural-language request, ranked best-first, and a concise 1-sentence explanation.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          matchedIds: { type: Type.ARRAY, items: { type: Type.STRING } },
          explanation: { type: Type.STRING },
        },
        required: ['matchedIds', 'explanation'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    matchedIds?: string[];
    explanation?: string;
  };
  return {
    matchedIds: parsed.matchedIds ?? [],
    explanation: parsed.explanation ?? 'Matched assets from your library.',
  };
}

export async function generateSocialCopyWithGemini(params: {
  subtitles: SubtitleSegment[];
  projectName: string;
}): Promise<{
  hooks: string[];
  titles: string[];
  hashtags: string[];
  bestHookTimeSec: number;
  generatedAt: string;
}> {
  const ai = getAiClient();
  const transcript = params.subtitles
    .map((s) => `[${s.start.toFixed(2)}s] ${s.text}`)
    .join('\n');

  if (!transcript.trim()) {
    throw new Error('Analyze speech or add subtitles first before generating viral hooks and titles.');
  }

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `You are a viral Filipino short-form video strategist (TikTok PH, FB Reels, YouTube Shorts).
Project: "${params.projectName}"
Transcript with timestamps:
${transcript}

Generate:
1. 3 punchy Taglish opening hooks (1 short scroll-stopping sentence each)
2. 3 engaging video titles tailored for Filipino viewers
3. 8 relevant hashtags (mix of #fyp #budol #taglish #philippines and topic-specific tags)
4. bestHookTimeSec: the timestamp in seconds of the most compelling line in the transcript to spotlight or put at the intro.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          hooks: { type: Type.ARRAY, items: { type: Type.STRING } },
          titles: { type: Type.ARRAY, items: { type: Type.STRING } },
          hashtags: { type: Type.ARRAY, items: { type: Type.STRING } },
          bestHookTimeSec: { type: Type.NUMBER },
        },
        required: ['hooks', 'titles', 'hashtags', 'bestHookTimeSec'],
      },
    },
  });

  const parsed = JSON.parse((response.text ?? '{}').trim()) as {
    hooks?: string[];
    titles?: string[];
    hashtags?: string[];
    bestHookTimeSec?: number;
  };

  return {
    hooks: (parsed.hooks ?? []).slice(0, 5),
    titles: (parsed.titles ?? []).slice(0, 5),
    hashtags: (parsed.hashtags ?? []).slice(0, 12),
    bestHookTimeSec: Math.max(0, Number(parsed.bestHookTimeSec) || 0),
    generatedAt: new Date().toISOString(),
  };
}
