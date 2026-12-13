import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Film,
  Layers,
  Loader2,
  Pencil,
  Play,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { TransitionLibraryAsset } from '../types/editor';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface TransitionLibraryViewProps {
  transitions: TransitionLibraryAsset[];
  hasActiveProject: boolean;
  onTransitionsChange: (transitions: TransitionLibraryAsset[]) => void;
  onApplyAtPlayhead: (tr: TransitionLibraryAsset) => void;
  onApplyToAllCuts: (tr: TransitionLibraryAsset) => void;
}

export const TransitionLibraryView: React.FC<TransitionLibraryViewProps> = ({
  transitions,
  hasActiveProject,
  onTransitionsChange,
  onApplyAtPlayhead,
  onApplyToAllCuts,
}) => {
  const { lang, t } = useI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'native' | 'video_asset' | 'favorites'>('all');
  const [aiMatchedIds, setAiMatchedIds] = useState<string[] | null>(null);
  const [aiExplanation, setAiExplanation] = useState<string | null>(null);
  const [isSearchingAi, setIsSearchingAi] = useState(false);

  const [previewItem, setPreviewItem] = useState<TransitionLibraryAsset | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  const filtered = useMemo(() => {
    return transitions.filter((t) => {
      if (kindFilter === 'native' && t.kind !== 'native') return false;
      if (kindFilter === 'video_asset' && t.kind !== 'video_asset') return false;
      if (kindFilter === 'favorites' && !t.favorite) return false;
      if (aiMatchedIds) return aiMatchedIds.includes(t.id);
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        t.name.toLowerCase().includes(q) ||
        t.transitionType.toLowerCase().includes(q) ||
        t.visualStyle.toLowerCase().includes(q) ||
        t.bestUsage.toLowerCase().includes(q) ||
        t.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [transitions, kindFilter, aiMatchedIds, query]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsUploading(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await api.uploadTransitions(Array.from(files));
      onTransitionsChange(res.transitions);
      if (res.added.length > 0) {
        setStatusMessage(
          lang === 'zh'
            ? `已上传并分析 ${res.added.length} 个转场视频。`
            : `Uploaded & analyzed ${res.added.length} transition video(s).`
        );
      }
      if (res.warnings.length > 0) setErrorMessage(res.warnings.join(' | '));
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : lang === 'zh' ? '转场上传失败。' : 'Transition upload failed.'
      );
    } finally {
      setIsUploading(false);
    }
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
    const res = await api.updateTransition(id, { name: editingName.trim() });
    onTransitionsChange(res.transitions);
    setEditingId(null);
  };

  const handleBatchDelete = async () => {
    if (selectedIds.size === 0) return;
    const next = await api.batchDeleteTransitions([...selectedIds]);
    onTransitionsChange(next);
    setSelectedIds(new Set());
  };

  return (
    <div className="max-w-6xl mx-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-white">{t.transLibTitle}</h1>
          <p className="text-xs text-slate-400 mt-1">
            {t.transLibSub}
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
              <span>{t.deleteUploadedBatch} ({selectedIds.size})</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="video/*"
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
                <span>{t.analyzingVideo}</span>
              </>
            ) : (
              <>
                <Upload className="w-3.5 h-3.5" />
                <span>{t.uploadTransitionVideos}</span>
              </>
            )}
          </button>
        </div>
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

      {/* Search & Kind Tabs */}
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
              placeholder={t.searchTransPlaceholder}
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

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#121620] border border-slate-800">
          {[
            { id: 'all', label: t.filterAll },
            { id: 'native', label: t.filterNative },
            { id: 'video_asset', label: t.filterUploaded },
            { id: 'favorites', label: t.filterFavorites },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setKindFilter(tab.id as typeof kindFilter)}
              className={`px-3 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                kindFilter === tab.id
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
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
            className="text-blue-400 hover:text-blue-300 ml-3"
          >
            {t.clearAiFilter}
          </button>
        </div>
      )}

      {/* Grid of Transitions */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filtered.map((tr) => (
          <div
            key={tr.id}
            className="border border-slate-800/90 rounded-xl bg-[#11151E] overflow-hidden flex flex-col justify-between"
          >
            <div>
              {/* Visual Preview Area */}
              <div className="relative h-32 bg-[#090C11] border-b border-slate-800/80 flex items-center justify-center overflow-hidden">
                {tr.previewImageUrl ? (
                  <img
                    src={tr.previewImageUrl}
                    alt={tr.name}
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 text-slate-400">
                    <Layers className="w-6 h-6 text-blue-400" />
                    <span className="text-xs font-medium text-slate-300">{tr.transitionType} · {tr.motionDirection}</span>
                  </div>
                )}

                {tr.kind === 'video_asset' && (
                  <input
                    type="checkbox"
                    checked={selectedIds.has(tr.id)}
                    onChange={() =>
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(tr.id)) next.delete(tr.id);
                        else next.add(tr.id);
                        return next;
                      })
                    }
                    className="absolute top-2.5 left-2.5 accent-blue-600 cursor-pointer"
                  />
                )}

                <button
                  type="button"
                  onClick={() => setPreviewItem(tr)}
                  className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded bg-black/75 hover:bg-black text-[11px] font-medium text-white flex items-center gap-1"
                >
                  <Play className="w-3 h-3" />
                  <span>{t.previewBtn}</span>
                </button>
              </div>

              <div className="p-3.5 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {editingId === tr.id ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(tr.id);
                          }}
                          autoFocus
                          className="w-full px-2 py-0.5 rounded bg-[#0B0D12] border border-blue-500 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(tr.id)}
                          className="text-emerald-400 p-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">{tr.name}</h3>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(tr.id);
                            setEditingName(tr.name);
                          }}
                          className="text-slate-500 hover:text-slate-300"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      <span>{tr.kind === 'native' ? t.nativeEffectLabel : t.uploadedAssetLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="font-mono tabular-nums">{tr.duration.toFixed(2)}s</span>
                      <span aria-hidden="true"> · </span>
                      <span>{tr.transitionType}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={async () => {
                      const res = await api.updateTransition(tr.id, { favorite: !tr.favorite });
                      onTransitionsChange(res.transitions);
                    }}
                    className={`p-1 rounded hover:bg-slate-800 ${
                      tr.favorite ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  >
                    <Star className="w-4 h-4" fill={tr.favorite ? 'currentColor' : 'none'} />
                  </button>
                </div>

                <p className="text-[11px] text-slate-400 line-clamp-2">{tr.bestUsage}</p>
                <div className="text-[11px] text-slate-500 truncate">{tr.tags.join(', ')}</div>
              </div>
            </div>

            <div className="px-3.5 py-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 bg-[#0E121B]">
              <div className="flex items-center gap-1.5">
                {hasActiveProject && (
                  <>
                    <button
                      type="button"
                      onClick={() => onApplyAtPlayhead(tr)}
                      className="px-2.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-[11px] font-medium text-white whitespace-nowrap"
                    >
                      {t.applyAtPlayhead}
                    </button>
                    <button
                      type="button"
                      onClick={() => onApplyToAllCuts(tr)}
                      className="px-2.5 py-1.5 rounded bg-[#1A202E] hover:bg-[#232B3D] border border-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap"
                    >
                      {t.applyAllCutsShort}
                    </button>
                  </>
                )}
              </div>

              {tr.kind === 'video_asset' && (
                <button
                  type="button"
                  onClick={async () => {
                    const next = await api.deleteTransition(tr.id);
                    onTransitionsChange(next);
                  }}
                  className="p-1.5 rounded text-slate-500 hover:text-rose-400"
                  title={t.deleteBtn}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Transition Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#131722] border border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <span className="text-sm font-semibold text-white flex items-center gap-2">
                <Film className="w-4 h-4 text-blue-400" />
                <span>{previewItem.name}</span>
              </span>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              {previewItem.url ? (
                <video
                  src={previewItem.url}
                  controls
                  autoPlay
                  loop
                  className="w-full max-h-[260px] rounded-lg bg-black"
                />
              ) : (
                <div className="h-44 rounded-lg bg-[#090B0F] border border-slate-800 flex flex-col items-center justify-center gap-2 text-center px-4">
                  <Layers className="w-8 h-8 text-blue-400" />
                  <p className="text-xs font-medium text-slate-200">
                    {t.nativeEffectLabel} · {previewItem.transitionType} ({previewItem.xfadeName})
                  </p>
                  <p className="text-[11px] text-slate-400">{previewItem.visualStyle}</p>
                </div>
              )}
              <div className="text-xs text-slate-300">
                <div>{t.bestUsageLabel} {previewItem.bestUsage}</div>
                <div className="text-slate-400 mt-1">
                  {t.durationLabel}: {previewItem.duration}s · {t.motionLabel} {previewItem.motionDirection}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
