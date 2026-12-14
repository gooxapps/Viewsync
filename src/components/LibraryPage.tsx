import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  CopyPlus,
  ExternalLink,
  FolderPlus,
  LayoutGrid,
  List as ListIcon,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Tv2,
  Youtube,
} from 'lucide-react';
import type { LibraryVideo, UserSettings, VideoCollection } from '../types/viewsync.ts';
import { getThumbnailForQuality } from '../lib/youtubePlayerApi.ts';

interface LibraryPageProps {
  videos: LibraryVideo[];
  collections: VideoCollection[];
  settings: UserSettings;
  loading: boolean;
  globalSearch: string;
  onRefresh: () => void;
  onAddToMultiView: (videos: LibraryVideo[]) => void;
  onDuplicateVideo: (video: LibraryVideo) => void;
  onCreateCollection: (name: string, videos: LibraryVideo[]) => Promise<void>;
  onAddToCollection: (collectionId: string, videos: LibraryVideo[]) => Promise<void>;
  onDeleteVideos: (youtubeIds: string[]) => Promise<void>;
  onNavigateToAdd: () => void;
  onOpenChannelSearch: (initialQuery?: string) => void;
}

const PAGE_SIZE = 48;

export function LibraryPage({
  videos,
  collections,
  settings,
  loading,
  globalSearch,
  onRefresh,
  onAddToMultiView,
  onDuplicateVideo,
  onCreateCollection,
  onAddToCollection,
  onDeleteVideos,
  onNavigateToAdd,
  onOpenChannelSearch,
}: LibraryPageProps) {
  const [localSearch, setLocalSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'video' | 'short' | 'live'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'channel' | 'external'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'alpha'>('newest');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [collectionModalOpen, setCollectionModalOpen] = useState(false);
  const [targetCollectionId, setTargetCollectionId] = useState<string>('new');
  const [newCollectionName, setNewCollectionName] = useState('');
  const [savingCollection, setSavingCollection] = useState(false);

  const searchTerm = (localSearch || globalSearch).trim().toLowerCase();

  const filteredVideos = useMemo(() => {
    const list = videos.filter((v) => {
      if (typeFilter !== 'all' && v.videoType !== typeFilter) return false;
      if (sourceFilter !== 'all' && v.source !== sourceFilter) return false;
      if (searchTerm) {
        const hay = `${v.title} ${v.channelTitle || ''} ${v.youtubeId}`.toLowerCase();
        if (!hay.includes(searchTerm)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'alpha') {
        return a.title.localeCompare(b.title);
      }
      const dateA = a.publishedAt ? Date.parse(a.publishedAt) : 0;
      const dateB = b.publishedAt ? Date.parse(b.publishedAt) : 0;
      return sortBy === 'oldest' ? dateA - dateB : dateB - dateA;
    });

    return list;
  }, [videos, typeFilter, sourceFilter, searchTerm, sortBy]);

  const visibleVideos = useMemo(
    () => filteredVideos.slice(0, visibleCount),
    [filteredVideos, visibleCount],
  );

  const selectedVideos = useMemo(
    () => filteredVideos.filter((v) => selectedIds.has(v.youtubeId)),
    [filteredVideos, selectedIds],
  );

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredVideos.map((v) => v.youtubeId)));
  };

  const deselectAll = () => {
    setSelectedIds(new Set());
  };

  const handleCopyLink = async (video: LibraryVideo) => {
    try {
      await navigator.clipboard.writeText(video.url);
      setCopiedId(video.youtubeId);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleConfirmCollection = async () => {
    const items = selectedVideos.length > 0 ? selectedVideos : filteredVideos;
    if (items.length === 0) return;
    setSavingCollection(true);
    try {
      if (targetCollectionId === 'new') {
        if (!newCollectionName.trim()) return;
        await onCreateCollection(newCollectionName.trim(), items);
      } else {
        await onAddToCollection(targetCollectionId, items);
      }
      setCollectionModalOpen(false);
      setNewCollectionName('');
    } finally {
      setSavingCollection(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">My YouTube Library</h1>
          <p className="text-xs text-slate-400 mt-1">
            Metadata-only Layer 1 index (<span className="font-mono-num text-slate-300">{videos.length.toLocaleString()}</span> records stored — zero iframe players loaded here).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-3.5 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Library
          </button>
          <button
            type="button"
            onClick={() => onOpenChannelSearch(localSearch.trim() || globalSearch.trim())}
            className="px-3.5 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-cyan-500/40 text-xs font-semibold text-cyan-300 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Youtube className="w-3.5 h-3.5 text-red-400" />
            Search Channel &amp; Copy
          </button>
          <button
            type="button"
            onClick={onNavigateToAdd}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Videos
          </button>
        </div>
      </div>

      {/* Filter & Sort Toolbar */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={localSearch}
              onChange={(e) => {
                setLocalSearch(e.target.value);
                setVisibleCount(PAGE_SIZE);
              }}
              placeholder="Filter by title, channel, or video ID..."
              className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Video Type Tabs */}
            <div className="flex items-center p-0.5 rounded-xl bg-[#070D1D] border border-[#1A2744]">
              {(['all', 'video', 'short', 'live'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setTypeFilter(t);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    typeFilter === t ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {t === 'all' ? 'All' : t === 'video' ? 'Videos' : t === 'short' ? 'Shorts' : 'Live'}
                </button>
              ))}
            </div>

            {/* Source Filter */}
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as 'all' | 'channel' | 'external');
                setVisibleCount(PAGE_SIZE);
              }}
              aria-label="Filter by source"
              className="h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="all">All Sources</option>
              <option value="channel">My Channel</option>
              <option value="external">External Links</option>
            </select>

            {/* Sort */}
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'alpha')}
              aria-label="Sort videos"
              className="h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="newest">Sort: Newest</option>
              <option value="oldest">Sort: Oldest</option>
              <option value="alpha">Sort: A–Z</option>
            </select>

            {/* Grid/List Toggle */}
            <div className="flex items-center p-0.5 rounded-xl bg-[#070D1D] border border-[#1A2744]">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg ${
                  viewMode === 'grid' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                aria-label="Grid view"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-lg ${
                  viewMode === 'list' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
                aria-label="List view"
              >
                <ListIcon className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Batch Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#15213E]">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <button
              type="button"
              onClick={selectAllFiltered}
              className="px-2.5 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#111C38] border border-[#1E2E52] text-slate-200 inline-flex items-center gap-1.5"
            >
              <CheckSquare className="w-3.5 h-3.5 text-cyan-400" />
              Select All ({filteredVideos.length})
            </button>
            {selectedIds.size > 0 && (
              <button
                type="button"
                onClick={deselectAll}
                className="px-2.5 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#111C38] border border-[#1E2E52] text-slate-300 inline-flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                Deselect All
              </button>
            )}
            <span className="text-slate-400 font-mono-num">
              {selectedVideos.length} selected
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (selectedVideos.length > 0) onAddToMultiView(selectedVideos);
              }}
              disabled={selectedVideos.length === 0}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Tv2 className="w-3.5 h-3.5" />
              Add Selected to Multi-View
            </button>

            {selectedVideos.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  await onDeleteVideos(selectedVideos.map((v) => v.youtubeId));
                  deselectAll();
                }}
                className="px-3 py-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Empty State */}
      {filteredVideos.length === 0 ? (
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-medium text-white">No videos found in your library</p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {videos.length === 0
              ? 'Connect your YouTube channel to import your uploads or paste external YouTube links.'
              : 'Try clearing your search query or switching filters.'}
          </p>
          {videos.length === 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => onOpenChannelSearch('')}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Youtube className="w-3.5 h-3.5" />
                Search Channel &amp; Copy Videos
              </button>
              <button
                type="button"
                onClick={onNavigateToAdd}
                className="px-4 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#23355E] text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                Paste YouTube Links
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {visibleVideos.map((video) => {
            const isSelected = selectedIds.has(video.youtubeId);
            const thumbSrc = getThumbnailForQuality(
              video.youtubeId,
              settings.thumbnailQuality,
              video.thumbnailUrl,
            );
            return (
              <div
                key={video.youtubeId}
                className={`group rounded-2xl bg-[#0B1328] border transition-colors overflow-hidden flex flex-col ${
                  isSelected
                    ? 'border-blue-500 ring-1 ring-blue-500/40'
                    : 'border-[#1B2A4A] hover:border-[#2C4377]'
                }`}
              >
                <div
                  onClick={() => onDuplicateVideo(video)}
                  className="relative aspect-video bg-[#070D1D] cursor-pointer overflow-hidden"
                  title="Click to pick how many copies to load into Multi-View"
                >
                  <img
                    src={thumbSrc}
                    alt={video.title}
                    loading={settings.lazyLoading ? 'lazy' : 'eager'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/30" />

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSelect(video.youtubeId);
                    }}
                    aria-label={`Select ${video.title}`}
                    className={`absolute top-2.5 left-2.5 w-6 h-6 rounded-md border flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-black/60 border-white/30 text-transparent hover:border-white'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>

                  {video.duration && (
                    <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/80 text-[11px] font-mono-num text-white">
                      {video.duration}
                    </span>
                  )}
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div
                    onClick={() => onDuplicateVideo(video)}
                    className="cursor-pointer"
                    title="Click to pick how many copies to load"
                  >
                    <h3 className="text-xs font-semibold text-white line-clamp-2 leading-snug hover:text-cyan-300 transition-colors">
                      {video.title}
                    </h3>
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-1.5 truncate">
                      <span className="truncate">{video.channelTitle || 'YouTube'}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          video.availability === 'available'
                            ? 'text-emerald-400'
                            : 'text-amber-400'
                        }
                      >
                        {video.availability === 'available'
                          ? 'Available'
                          : video.availability === 'non_embeddable'
                            ? 'No Embed'
                            : video.availability}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-[#15213E]">
                    <button
                      type="button"
                      onClick={() => onDuplicateVideo(video)}
                      className="flex-1 py-1.5 px-2.5 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors"
                    >
                      <Tv2 className="w-3 h-3" />
                      Load Multi-View
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyLink(video)}
                      title="Copy Video Link"
                      className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] text-slate-300 transition-colors"
                    >
                      {copiedId === video.youtubeId ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <a
                      href={video.url}
                      target="_blank"
                      rel="noreferrer"
                      title="Open on YouTube"
                      className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] text-slate-300 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden divide-y divide-[#15213E]">
          {visibleVideos.map((video) => {
            const isSelected = selectedIds.has(video.youtubeId);
            return (
              <div
                key={video.youtubeId}
                className={`px-4 py-2.5 flex items-center gap-3 hover:bg-[#0F1B38] transition-colors ${
                  isSelected ? 'bg-blue-600/10' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleSelect(video.youtubeId)}
                  aria-label={`Select ${video.title}`}
                  className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'bg-blue-600 border-blue-400 text-white'
                      : 'border-slate-600 text-transparent'
                  }`}
                >
                  <Check className="w-3 h-3" />
                </button>
                <div
                  onClick={() => onDuplicateVideo(video)}
                  className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                  title="Click to pick how many copies to load"
                >
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="w-16 h-10 rounded-lg object-cover shrink-0 bg-slate-900"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-white hover:text-cyan-300 truncate transition-colors">
                      {video.title}
                    </div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5">
                      <span className="truncate">{video.channelTitle || 'YouTube'}</span>
                      <span>·</span>
                      <span className="font-mono-num">{video.duration || '—'}</span>
                      <span>·</span>
                      <span>
                        {video.publishedAt ? new Date(video.publishedAt).toLocaleDateString() : 'External'}
                      </span>
                    </div>
                  </div>
                </div>
                <span
                  className={`hidden sm:inline text-[11px] font-medium ${
                    video.availability === 'available' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {video.availability}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onDuplicateVideo(video)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium inline-flex items-center gap-1"
                  >
                    <CopyPlus className="w-3 h-3" />
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyLink(video)}
                    className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] text-slate-300"
                    title="Copy Video Link"
                  >
                    {copiedId === video.youtubeId ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <a
                    href={video.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] text-slate-300"
                    title="Open on YouTube"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Load More Pagination */}
      {visibleCount < filteredVideos.length && (
        <div className="flex items-center justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            className="px-5 py-2.5 rounded-xl bg-[#0B1328] hover:bg-[#142244] border border-[#1E2E52] text-xs font-semibold text-white transition-colors"
          >
            Load More Videos ({filteredVideos.length - visibleCount} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
