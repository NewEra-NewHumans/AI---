import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Loader2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SoundLibraryAsset } from '../types/editor';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface SoundLibraryViewProps {
  sounds: SoundLibraryAsset[];
  hasActiveProject: boolean;
  onSoundsChange: (sounds: SoundLibraryAsset[]) => void;
  onInsertSound: (sound: SoundLibraryAsset) => void;
}

export const SoundLibraryView: React.FC<SoundLibraryViewProps> = ({
  sounds,
  hasActiveProject,
  onSoundsChange,
  onInsertSound,
}) => {
  const { lang, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('__ALL__');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [isSearchingAi, setIsSearchingAi] = useState(false);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const categories = useMemo(() => {
    const set = new Set<string>(['__ALL__']);
    for (const s of sounds) if (s.category) set.add(s.category);
    return [...set];
  }, [sounds]);

  const filtered = useMemo(() => {
    return sounds.filter((s) => {
      if (favoritesOnly && !s.favorite) return false;
      if (categoryFilter !== '__ALL__' && s.category !== categoryFilter) return false;
      if (aiMatchedIds) return aiMatchedIds.includes(s.id);
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q) ||
        s.mood.toLowerCase().includes(q) ||
        s.useCase.toLowerCase().includes(q) ||
        s.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [sounds, favoritesOnly, categoryFilter, aiMatchedIds, query]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await api.uploadSounds(Array.from(files));
      onSoundsChange(res.sounds);
      const msgs: string[] = [];
      if (res.added.length > 0) {
        msgs.push(
          lang === 'zh'
            ? `已上传并分析 ${res.added.length} 个音效。`
            : `Uploaded & analyzed ${res.added.length} sound(s).`
        );
      }
      if (res.duplicates.length > 0) {
        msgs.push(
          lang === 'zh'
            ? `已跳过重复文件：${res.duplicates.join(', ')}。`
            : `Skipped duplicate(s): ${res.duplicates.join(', ')}.`
        );
      }
      if (res.warnings.length > 0) setErrorMessage(res.warnings.join(' | '));
      setStatusMessage(msgs.join(' ') || null);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : lang === 'zh' ? '音效上传失败。' : 'Sound upload failed.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const togglePlay = (sound: SoundLibraryAsset) => {
    if (playingId === sound.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (audioRef.current) audioRef.current.pause();
    const a = new Audio(sound.url);
    audioRef.current = a;
    a.onended = () => setPlayingId(null);
    a.play().catch(() => setPlayingId(null));
    setPlayingId(sound.id);
  };

  const handleAiSearch = async () => {
    if (!query.trim()) {
      setAiMatchedIds(null);
      setAiExplanation(null);
      return;
    }
    setIsSearchingAi(true);
    setErrorMessage(null);
    try {
      const res = await api.searchAssets(query);
      setAiMatchedIds(res.matchedIds);
      setAiExplanation(res.explanation);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'AI search failed.');
    } finally {
      setIsSearchingAi(false);
    }
  };

  const commitRename = async (id: string) => {
    if (!editingName.trim()) {
      setEditingId(null);
      return;
    }
    const res = await api.updateSound(id, { name: editingName.trim() });
    onSoundsChange(res.sounds);
    setEditingId(null);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    const next = await api.batchDeleteSounds([...selectedIds]);
    onSoundsChange(next);
    setSelectedIds(new Set());
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      {/* Header & Dropzone */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">{t.soundLibTitle}</h1>
          <p className="text-xs text-slate-400 mt-1">
            {t.soundLibSub}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={handleBatchDelete}
              className="px-3.5 py-2 rounded-lg bg-rose-950/60 hover:bg-rose-900/60 border border-rose-500/40 text-xs font-medium text-rose-200 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t.deleteSelected} ({selectedIds.size})</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-2 transition-colors"
          >
            {isUploading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t.analyzingAudio}</span>
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                <span>{t.uploadSoundsBatch}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Drop Area */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handleFiles(e.dataTransfer.files);
        }}
        className="border border-dashed border-slate-700/80 rounded-xl bg-[#11151E] px-6 py-4 flex items-center justify-between text-xs text-slate-400"
      >
        <span>{t.soundDropHint}</span>
        <span className="font-mono tabular-nums text-slate-500">{sounds.length} {t.soundsStoredUnit}</span>
      </div>

      {statusMessage && (
        <div className="px-4 py-2.5 rounded-lg bg-blue-950/50 border border-blue-500/40 text-xs text-blue-200">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div className="px-4 py-2.5 rounded-lg bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200">
          {errorMessage}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[260px] flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value.trim()) {
                  setAiMatchedIds(null);
                  setAiExplanation(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAiSearch();
              }}
              placeholder={t.searchSoundPlaceholder}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#121620] border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="button"
            onClick={handleAiSearch}
            disabled={isSearchingAi || !query.trim()}
            className="px-3.5 py-2 rounded-lg bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 disabled:opacity-40 text-xs font-medium text-slate-200 flex items-center gap-1.5 whitespace-nowrap"
          >
            {isSearchingAi ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-blue-400" />}
            <span>{t.aiSearchBtn}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                categoryFilter === cat
                  ? 'bg-blue-600 text-white'
                  : 'bg-[#121620] text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {cat === '__ALL__' ? t.catAll : cat}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFavoritesOnly((f) => !f)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap border ${
              favoritesOnly
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                : 'bg-[#121620] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            <Star className="w-3 h-3" />
            <span>{t.favoritesBtn}</span>
          </button>
        </div>
      </div>

      {aiExplanation && (
        <div className="flex items-center justify-between px-3.5 py-2 rounded-lg bg-[#141926] border border-blue-500/30 text-xs text-slate-300">
          <span>{aiExplanation}</span>
          <button
            type="button"
            onClick={() => {
              setAiMatchedIds(null);
              setAiExplanation(null);
            }}
            className="text-blue-400 hover:text-blue-300 ml-3 whitespace-nowrap"
          >
            {t.clearAiFilter}
          </button>
        </div>
      )}

      {/* Sound Items List */}
      {filtered.length === 0 ? (
        <div className="border border-slate-800/80 rounded-xl bg-[#11151E] py-14 text-center space-y-2">
          <Music className="w-8 h-8 text-slate-600 mx-auto" />
          <p className="text-sm font-medium text-slate-300">
            {sounds.length === 0 ? t.soundLibEmpty : t.soundLibNoMatch}
          </p>
          <p className="text-xs text-slate-500">
            {t.soundLibEmptySub}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/80 border border-slate-800/80 rounded-xl bg-[#11151E] overflow-hidden">
          {filtered.map((s) => (
            <div
              key={s.id}
              className="px-4 py-3 flex flex-wrap md:flex-nowrap items-center justify-between gap-4 hover:bg-[#151A26] transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <input
                  type="checkbox"
                  checked={selectedIds.has(s.id)}
                  onChange={() => toggleSelect(s.id)}
                  className="accent-blue-600 rounded cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => togglePlay(s)}
                  className="w-8 h-8 rounded-full bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white flex items-center justify-center shrink-0 transition-colors"
                >
                  {playingId === s.id ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    {editingId === s.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(s.id);
                          }}
                          autoFocus
                          className="px-2 py-0.5 rounded bg-[#0B0D12] border border-blue-500 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(s.id)}
                          className="text-emerald-400 p-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-sm font-medium text-slate-100 truncate">{s.name}</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(s.id);
                        setEditingName(s.name);
                      }}
                      className="text-slate-500 hover:text-slate-300"
                      title="Rename sound"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Clean zero-pill metadata line */}
                  <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span className="text-blue-300 font-medium">{s.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{s.duration.toFixed(2)}s</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{s.loudnessDb} dB</span>
                    <span aria-hidden="true">·</span>
                    <span>{s.mood}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500">{s.tags.join(', ')}</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5 truncate">{s.useCase}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api.updateSound(s.id, { favorite: !s.favorite });
                    onSoundsChange(res.sounds);
                  }}
                  className={`p-1.5 rounded-md hover:bg-slate-800 ${
                    s.favorite ? 'text-amber-400' : 'text-slate-500 hover:text-slate-300'
                  }`}
                  title="Toggle favorite"
                >
                  <Star className="w-4 h-4" fill={s.favorite ? 'currentColor' : 'none'} />
                </button>

                {hasActiveProject && (
                  <button
                    type="button"
                    onClick={() => onInsertSound(s)}
                    className="px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.insertAtPlayhead}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    const next = await api.deleteSound(s.id);
                    onSoundsChange(next);
                  }}
                  className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-slate-800"
                  title={t.deleteBtn}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
