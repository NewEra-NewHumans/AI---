import type {
  AISoundRecommendation,
  AITransitionRecommendation,
  DetectedCutSegment,
  ExportJobStatus,
  ExportSettings,
  MediaAsset,
  ProjectData,
  SmartSilenceSettings,
  SoundLibraryAsset,
  SpeechAnalysisResult,
  SubtitleSegment,
  TransitionLibraryAsset,
} from '../types/editor';

async function handleJson<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatTimecode(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(s / 60);
  const remSec = Math.floor(s % 60);
  const cs = Math.floor((s - Math.floor(s)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(remSec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function formatSrtTime(sec: number): string {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const whole = Math.floor(s % 60);
  const ms = Math.round((s - Math.floor(s)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function exportSubtitlesToSrt(subtitles: SubtitleSegment[]): string {
  return subtitles
    .map(
      (s, i) =>
        `${i + 1}\n${formatSrtTime(s.start)} --> ${formatSrtTime(s.end)}\n${s.text.trim()}\n`
    )
    .join('\n');
}

function parseSrtTime(str: string): number {
  const m = str.trim().match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return (
    Number(m[1]) * 3600 +
    Number(m[2]) * 60 +
    Number(m[3]) +
    Number(m[4].padEnd(3, '0').slice(0, 3)) / 1000
  );
}

export function parseSrtToSubtitles(srtText: string): SubtitleSegment[] {
  const blocks = srtText.trim().split(/\r?\n\r?\n+/);
  const result: SubtitleSegment[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split(/\r?\n/).filter(Boolean);
    const timeLineIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeLineIdx < 0) continue;
    const [startStr, endStr] = lines[timeLineIdx].split('-->');
    const start = parseSrtTime(startStr);
    const end = Math.max(start + 0.2, parseSrtTime(endStr));
    const text = lines.slice(timeLineIdx + 1).join(' ').trim();
    if (!text) continue;
    result.push({
      id: `srt-${Date.now()}-${i}`,
      start,
      end,
      sourceStart: start,
      sourceEnd: end,
      text,
      language: 'Taglish',
      hasSentenceEnd: /[.?!]$/.test(text),
    });
  }
  return result;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const api = {
  async health(): Promise<{ ok: boolean; geminiConfigured: boolean }> {
    return handleJson(await fetch('/api/health'));
  },
  async listProjects(): Promise<ProjectData[]> {
    const data = await handleJson<{ projects: ProjectData[] }>(await fetch('/api/projects'));
    return data.projects;
  },
  async createProject(name: string, aspectRatio: ProjectData['aspectRatio']): Promise<ProjectData> {
    const data = await handleJson<{ project: ProjectData }>(
      await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, aspectRatio }),
      })
    );
    return data.project;
  },
  async getProject(id: string): Promise<ProjectData> {
    const data = await handleJson<{ project: ProjectData }>(await fetch(`/api/projects/${id}`));
    return data.project;
  },
  async saveProject(project: ProjectData): Promise<ProjectData> {
    const data = await handleJson<{ project: ProjectData }>(
      await fetch(`/api/projects/${project.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(project),
      })
    );
    return data.project;
  },
  async duplicateProject(id: string): Promise<ProjectData> {
    const data = await handleJson<{ project: ProjectData }>(
      await fetch(`/api/projects/${id}/duplicate`, { method: 'POST' })
    );
    return data.project;
  },
  async deleteProject(id: string): Promise<void> {
    await handleJson(await fetch(`/api/projects/${id}`, { method: 'DELETE' }));
  },
  uploadMedia(
    projectId: string,
    file: File,
    role: 'main' | 'overlay' | 'auto',
    onProgress?: (pct: number) => void
  ): Promise<{ asset: MediaAsset; project: ProjectData }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/projects/${projectId}/media`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        try {
          const json = JSON.parse(xhr.responseText);
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(json as { asset: MediaAsset; project: ProjectData });
          } else {
            reject(new Error(json.error || `Upload failed (${xhr.status})`));
          }
        } catch {
          reject(new Error('Invalid server response during upload.'));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading media.'));
      const form = new FormData();
      form.append('role', role);
      form.append('file', file);
      xhr.send(form);
    });
  },
  async analyzeSpeech(
    projectId: string,
    assetId?: string
  ): Promise<{ speechAnalysis: SpeechAnalysisResult; subtitles: SubtitleSegment[]; project: ProjectData }> {
    return handleJson(
      await fetch(`/api/projects/${projectId}/analyze-speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetId }),
      })
    );
  },
  async detectSilence(
    projectId: string,
    settings: SmartSilenceSettings,
    assetId?: string
  ): Promise<{
    detectedCuts: DetectedCutSegment[];
    loudnessDb: number;
    peakDb: number;
    project: ProjectData;
  }> {
    return handleJson(
      await fetch(`/api/projects/${projectId}/detect-silence`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ settings, assetId }),
      })
    );
  },
  async listSounds(): Promise<SoundLibraryAsset[]> {
    const data = await handleJson<{ sounds: SoundLibraryAsset[] }>(await fetch('/api/sounds'));
    return data.sounds;
  },
  async uploadSounds(files: File[]): Promise<{
    added: SoundLibraryAsset[];
    duplicates: string[];
    warnings: string[];
    sounds: SoundLibraryAsset[];
  }> {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    return handleJson(await fetch('/api/sounds', { method: 'POST', body: form }));
  },
  async updateSound(
    id: string,
    patch: Partial<Pick<SoundLibraryAsset, 'name' | 'favorite' | 'category' | 'tags'>>
  ): Promise<{ sound: SoundLibraryAsset; sounds: SoundLibraryAsset[] }> {
    return handleJson(
      await fetch(`/api/sounds/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    );
  },
  async deleteSound(id: string): Promise<SoundLibraryAsset[]> {
    const data = await handleJson<{ sounds: SoundLibraryAsset[] }>(
      await fetch(`/api/sounds/${id}`, { method: 'DELETE' })
    );
    return data.sounds;
  },
  async batchDeleteSounds(ids: string[]): Promise<SoundLibraryAsset[]> {
    const data = await handleJson<{ sounds: SoundLibraryAsset[] }>(
      await fetch('/api/sounds/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
    );
    return data.sounds;
  },
  async listTransitions(): Promise<TransitionLibraryAsset[]> {
    const data = await handleJson<{ transitions: TransitionLibraryAsset[] }>(
      await fetch('/api/transitions')
    );
    return data.transitions;
  },
  async uploadTransitions(files: File[]): Promise<{
    added: TransitionLibraryAsset[];
    warnings: string[];
    transitions: TransitionLibraryAsset[];
  }> {
    const form = new FormData();
    for (const f of files) form.append('files', f);
    return handleJson(await fetch('/api/transitions', { method: 'POST', body: form }));
  },
  async updateTransition(
    id: string,
    patch: Partial<Pick<TransitionLibraryAsset, 'name' | 'favorite' | 'duration' | 'tags'>>
  ): Promise<{ transition: TransitionLibraryAsset; transitions: TransitionLibraryAsset[] }> {
    return handleJson(
      await fetch(`/api/transitions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      })
    );
  },
  async deleteTransition(id: string): Promise<TransitionLibraryAsset[]> {
    const data = await handleJson<{ transitions: TransitionLibraryAsset[] }>(
      await fetch(`/api/transitions/${id}`, { method: 'DELETE' })
    );
    return data.transitions;
  },
  async batchDeleteTransitions(ids: string[]): Promise<TransitionLibraryAsset[]> {
    const data = await handleJson<{ transitions: TransitionLibraryAsset[] }>(
      await fetch('/api/transitions/batch-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      })
    );
    return data.transitions;
  },
  async recommendAssets(projectId: string): Promise<{
    soundRecommendations: AISoundRecommendation[];
    transitionRecommendations: AITransitionRecommendation[];
    project: ProjectData;
  }> {
    return handleJson(
      await fetch(`/api/projects/${projectId}/recommend-assets`, { method: 'POST' })
    );
  },
  async searchAssets(query: string, projectId?: string): Promise<{
    matchedIds: string[];
    explanation: string;
  }> {
    return handleJson(
      await fetch('/api/assets/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, projectId }),
      })
    );
  },
  async startExport(projectId: string, settings: ExportSettings): Promise<ExportJobStatus> {
    const data = await handleJson<{ job: ExportJobStatus }>(
      await fetch(`/api/projects/${projectId}/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
    );
    return data.job;
  },
  async getExportStatus(jobId: string): Promise<ExportJobStatus> {
    const data = await handleJson<{ job: ExportJobStatus }>(
      await fetch(`/api/exports/jobs/${jobId}`)
    );
    return data.job;
  },
  async cancelExport(jobId: string): Promise<void> {
    await handleJson(await fetch(`/api/exports/jobs/${jobId}/cancel`, { method: 'POST' }));
  },
  async generateSocialCopy(projectId: string): Promise<{
    socialCopy: NonNullable<ProjectData['socialCopy']>;
    project: ProjectData;
  }> {
    return handleJson(
      await fetch(`/api/projects/${projectId}/generate-social-copy`, { method: 'POST' })
    );
  },
};
