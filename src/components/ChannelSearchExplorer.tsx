import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CopyPlus,
  Library,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Tv2,
  Users,
  Youtube,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import type { LibraryVideo } from '../types/viewsync.ts';

export interface ChannelSearchHit {
  channelId: string;
  title: string;
  handle: string;
  description: string;
  thumbnailUrl: string;
  subscriberText: string;
  videoCountText: string;
  url: string;
}

type ChannelVideoPayload = Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>;

interface ChannelSearchExplorerProps {
  initialQuery?: string;
  libraryVideos: LibraryVideo[];
  onImportVideos: (
    videos: ChannelVideoPayload[],
  ) => Promise<{ added: number; updated: number }>;
  onStartWatching: (videos: LibraryVideo[], switchToStudio?: boolean) => void;
  onDuplicateVideo?: (video: LibraryVideo) => void;
  onOpenLibrary?: () => void;
  onClose?: () => void;
}

export function ChannelSearchExplorer({
  initialQuery = '',
  libraryVideos,
  onImportVideos,
  onStartWatching,
  onDuplicateVideo,
  onOpenLibrary,
  onClose,
}: ChannelSearchExplorerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [channelHits, setChannelHits] = useState<ChannelSearchHit[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  const [selectedChannel, setSelectedChannel] = useState<ChannelSearchHit | null>(null);
  const [channelVideos, setChannelVideos] = useState<ChannelVideoPayload[]>([]);
  const [nextContinuation, setNextContinuation] = useState<string | null>(null);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [videosError, setVideosError] = useState<string | null>(null);

  const [selectedVideoIds, setSelectedVideoIds] = useState<Set<string>>(new Set());
  const [videoFilter, setVideoFilter] = useState('');
  const [copying, setCopying] = useState(false);
  const [copySummary, setCopySummary] = useState<{
    added: number;
    total: number;
    copiedVideos: LibraryVideo[];
  } | null>(null);

  const existingLibraryIds = useMemo(
    () => new Set(libraryVideos.map((v) => v.youtubeId)),
    [libraryVideos],
  );

  const openChannelVideos = useCallback(async (channel: ChannelSearchHit) => {
    setSelectedChannel(channel);
    setChannelVideos([]);
    setNextContinuation(null);
    setVideosError(null);
    setCopySummary(null);
    setSelectedVideoIds(new Set());
    setVideoFilter('');
    setLoadingVideos(true);

    try {
      const resp = await authFetch('/api/youtube/channels/videos', {
        method: 'POST',
        body: JSON.stringify({
          channelId: channel.channelId,
          handle: channel.handle || undefined,
          maxPages: 3,
        }),
      });
      const data = await readJsonResponse<{
        channel?: ChannelSearchHit | null;
        videos?: Array<
          Omit<ChannelVideoPayload, 'source'> & { source?: 'channel' | 'external' }
        >;
        nextContinuation?: string | null;
        error?: string;
      }>(resp);

      if (!resp.ok || !data.videos) {
        throw new Error(data.error || 'Could not load videos for this channel.');
      }

      if (data.channel) {
        setSelectedChannel((prev) => ({
          ...(prev || channel),
          ...data.channel!,
          subscriberText: data.channel!.subscriberText || prev?.subscriberText || '',
          videoCountText: data.channel!.videoCountText || prev?.videoCountText || '',
        }));
      }

      const normalized: ChannelVideoPayload[] = data.videos.map((v) => ({
        ...v,
        source: 'external',
      }));
      setChannelVideos(normalized);
      setNextContinuation(data.nextContinuation ?? null);
    } catch (err) {
      setVideosError(
        err instanceof Error ? err.message : 'Failed to load channel videos.',
      );
    } finally {
      setLoadingVideos(false);
    }
  }, []);

  const handleLoadMoreVideos = async () => {
    if (!selectedChannel || !nextContinuation || loadingMore) return;
    setLoadingMore(true);
    setVideosError(null);
    try {
      const resp = await authFetch('/api/youtube/channels/videos', {
        method: 'POST',
        body: JSON.stringify({
          channelId: selectedChannel.channelId,
          handle: selectedChannel.handle || undefined,
          continuation: nextContinuation,
          maxPages: 3,
        }),
      });
      const data = await readJsonResponse<{
        videos?: Array<Omit<ChannelVideoPayload, 'source'>>;
        nextContinuation?: string | null;
        error?: string;
      }>(resp);
      if (!resp.ok || !data.videos) {
        throw new Error(data.error || 'Failed to load additional videos.');
      }

      const incoming: ChannelVideoPayload[] = data.videos.map((v) => ({
        ...v,
        source: 'external',
      }));
      setChannelVideos((prev) => {
        const seen = new Set(prev.map((p) => p.youtubeId));
        const merged = [...prev];
        for (const v of incoming) {
          if (!seen.has(v.youtubeId)) {
            seen.add(v.youtubeId);
            merged.push(v);
          }
        }
        return merged;
      });
      setNextContinuation(data.nextContinuation ?? null);
    } catch (err) {
      setVideosError(
        err instanceof Error ? err.message : 'Failed to load more channel videos.',
      );
    } finally {
      setLoadingMore(false);
    }
  };

  const runChannelSearch = useCallback(
    async (rawTerm: string) => {
      const trimmed = rawTerm.trim();
      if (!trimmed) {
        setSearchError('Enter a YouTube channel name, @handle, or channel link.');
        return;
      }

      setSearching(true);
      setSearchError(null);
      setSelectedChannel(null);
      setChannelVideos([]);
      setCopySummary(null);
      setHasSearched(true);

      try {
        const resp = await authFetch(
          `/api/youtube/channels/search?q=${encodeURIComponent(trimmed)}`,
        );
        const data = await readJsonResponse<{
          channels?: ChannelSearchHit[];
          error?: string;
        }>(resp);
        if (!resp.ok || !data.channels) {
          throw new Error(data.error || 'Channel search failed.');
        }

        setChannelHits(data.channels);

        // If the search directly resolved a single exact handle/URL or single hit, open it automatically
        if (
          data.channels.length === 1 ||
          (data.channels.length > 0 &&
            (trimmed.startsWith('@') ||
              trimmed.startsWith('UC') ||
              trimmed.includes('youtube.com/')))
        ) {
          await openChannelVideos(data.channels[0]);
        }
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Channel search failed.');
      } finally {
        setSearching(false);
      }
    },
    [openChannelVideos],
  );

  useEffect(() => {
    if (initialQuery.trim()) {
      setQuery(initialQuery);
      void runChannelSearch(initialQuery);
    }
  }, [initialQuery, runChannelSearch]);

  const filteredVideos = useMemo(() => {
    const q = videoFilter.trim().toLowerCase();
    if (!q) return channelVideos;
    return channelVideos.filter((v) => v.title.toLowerCase().includes(q));
  }, [channelVideos, videoFilter]);

  const selectedVideosList = useMemo(
    () => channelVideos.filter((v) => selectedVideoIds.has(v.youtubeId)),
    [channelVideos, selectedVideoIds],
  );

  const toggleVideoSelect = (youtubeId: string) => {
    setSelectedVideoIds((prev) => {
      const next = new Set(prev);
      if (next.has(youtubeId)) next.delete(youtubeId);
      else next.add(youtubeId);
      return next;
    });
  };

  const handleCopyVideosToLibrary = async (
    targetVideos: ChannelVideoPayload[],
    startWatchingAfter = false,
  ) => {
    if (targetVideos.length === 0 || copying) return;
    setCopying(true);
    setVideosError(null);
    try {
      const { added } = await onImportVideos(targetVideos);
      const asLibraryVideos: LibraryVideo[] = targetVideos.map((v) => ({
        ...v,
        ownerId: 'local_workspace',
      }));
      setCopySummary({
        added,
        total: targetVideos.length,
        copiedVideos: asLibraryVideos,
      });

      if (startWatchingAfter) {
        onStartWatching(asLibraryVideos, true);
        onClose?.();
      }
    } catch (err) {
      setVideosError(
        err instanceof Error ? err.message : 'Failed to save channel videos to library.',
      );
    } finally {
      setCopying(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Channel Search Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runChannelSearch(query);
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search channel name, @handle, or YouTube channel link..."
            aria-label="Search YouTube channel name"
            className="w-full h-11 pl-10 pr-4 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white placeholder-slate-400 focus:outline-none focus:border-blue-500"
          />
        </div>
        <button
          type="submit"
          disabled={searching}
          className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors"
        >
          {searching ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Youtube className="w-4 h-4" />
          )}
          {searching ? 'Searching...' : 'Search Channel'}
        </button>
      </form>

      {searchError && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{searchError}</span>
        </div>
      )}

      {/* Channel Picker List (shown when not yet inside a channel's videos) */}
      {!selectedChannel && (
        <div className="space-y-2.5">
          {searching ? (
            <div className="p-8 rounded-2xl bg-[#070D1D] border border-[#182544] text-center space-y-2">
              <Loader2 className="w-6 h-6 text-cyan-400 animate-spin mx-auto" />
              <div className="text-xs text-slate-300">
                Searching YouTube for &ldquo;{query.trim()}&rdquo;...
              </div>
            </div>
          ) : hasSearched && channelHits.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#070D1D] border border-[#182544] text-center space-y-2">
              <Youtube className="w-7 h-7 text-slate-500 mx-auto" />
              <div className="text-sm font-medium text-white">No matching YouTube channels found</div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Try the exact channel name, its <span className="text-cyan-300">@handle</span>, or paste the channel&apos;s YouTube link directly.
              </p>
            </div>
          ) : channelHits.length > 0 ? (
            <>
              <div className="text-xs text-slate-400">
                Found <span className="font-mono-num text-white font-semibold">{channelHits.length}</span> channel(s) — pick a channel to view and copy its videos:
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto pr-1">
                {channelHits.map((ch) => (
                  <button
                    key={ch.channelId}
                    type="button"
                    onClick={() => void openChannelVideos(ch)}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-[#070D1D] hover:bg-[#0E1A36] border border-[#1A2744] hover:border-blue-500/50 text-left transition-colors group"
                  >
                    {ch.thumbnailUrl ? (
                      <img
                        src={ch.thumbnailUrl}
                        alt={ch.title}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover border border-[#24396B] shrink-0 bg-slate-900"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300 font-bold shrink-0">
                        {ch.title.slice(0, 1).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white group-hover:text-cyan-300 truncate transition-colors">
                        {ch.title}
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-1.5 mt-0.5 truncate">
                        {ch.handle && <span className="text-cyan-400">{ch.handle}</span>}
                        {ch.handle && ch.subscriberText && <span>·</span>}
                        {ch.subscriberText && (
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3 h-3" />
                            {ch.subscriberText}
                          </span>
                        )}
                        {ch.videoCountText && (
                          <>
                            <span>·</span>
                            <span>{ch.videoCountText}</span>
                          </>
                        )}
                      </div>
                      {ch.description && (
                        <p className="text-[11px] text-slate-500 line-clamp-1 mt-1">
                          {ch.description}
                        </p>
                      )}
                    </div>
                    <span className="px-3 py-1.5 rounded-lg bg-blue-600 group-hover:bg-blue-500 text-white text-xs font-semibold shrink-0">
                      Open
                    </span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="p-6 rounded-2xl bg-[#070D1D] border border-[#182544] text-center space-y-2">
              <Youtube className="w-7 h-7 text-red-400 mx-auto" />
              <div className="text-sm font-semibold text-white">
                Search Any YouTube Channel by Name
              </div>
              <p className="text-xs text-slate-400 max-w-lg mx-auto">
                Type your channel name or <span className="text-cyan-300">@handle</span> above. ViewSync will bring up the channel&apos;s videos and ask if you want to copy all or selected videos straight into your library so you can start watching right away.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Selected Channel Videos & "Copy All to Library?" Prompt */}
      {selectedChannel && (
        <div className="space-y-3.5">
          {/* Channel Header + Back to results */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-[#070D1D] border border-[#1B2A4A]">
            <div className="flex items-center gap-3 min-w-0">
              {channelHits.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedChannel(null);
                    setChannelVideos([]);
                    setCopySummary(null);
                  }}
                  className="p-2 rounded-xl bg-[#0B1328] hover:bg-[#142244] border border-[#1E2E52] text-slate-300 hover:text-white shrink-0"
                  title="Back to channel results"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              {selectedChannel.thumbnailUrl ? (
                <img
                  src={selectedChannel.thumbnailUrl}
                  alt={selectedChannel.title}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-[#24396B] shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-blue-600/20 flex items-center justify-center text-blue-300 font-bold shrink-0">
                  {selectedChannel.title.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-bold text-white truncate">
                  {selectedChannel.title}
                </div>
                <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 font-mono-num">
                  {selectedChannel.handle && (
                    <span className="text-cyan-400">{selectedChannel.handle}</span>
                  )}
                  {selectedChannel.subscriberText && <span>{selectedChannel.subscriberText}</span>}
                  <span>·</span>
                  <span className="text-white font-semibold">
                    {loadingVideos
                      ? 'Loading videos...'
                      : `${channelVideos.length} video(s) loaded`}
                  </span>
                </div>
              </div>
            </div>

            {nextContinuation && (
              <button
                type="button"
                onClick={() => void handleLoadMoreVideos()}
                disabled={loadingMore}
                className="px-3 py-1.5 rounded-xl bg-[#0B1328] hover:bg-[#142244] border border-[#24396B] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMore ? 'animate-spin' : ''}`} />
                {loadingMore ? 'Loading more...' : 'Load More Videos'}
              </button>
            )}
          </div>

          {videosError && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{videosError}</span>
            </div>
          )}

          {loadingVideos ? (
            <div className="p-10 rounded-2xl bg-[#070D1D] border border-[#182544] text-center space-y-2.5">
              <Loader2 className="w-7 h-7 text-cyan-400 animate-spin mx-auto" />
              <div className="text-xs text-slate-300">
                Bringing up videos from <span className="text-white font-semibold">{selectedChannel.title}</span>...
              </div>
            </div>
          ) : channelVideos.length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#070D1D] border border-[#182544] text-center text-xs text-slate-400">
              No public videos were found on this channel.
            </div>
          ) : (
            <>
              {/* Direct Prompt: Copy All Videos or Watch Now */}
              <div className="p-4 rounded-2xl bg-[#0A1633] border border-cyan-500/40 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-white">
                      Do you want to copy all {channelVideos.length} videos from{' '}
                      <span className="text-cyan-300">{selectedChannel.title}</span> to your library?
                    </div>
                    <p className="text-xs text-slate-300">
                      Copy the full channel list into My YouTube Library with one click, or pick individual videos below.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={copying}
                      onClick={() => void handleCopyVideosToLibrary(channelVideos, false)}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      {copying ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      Yes, Copy All {channelVideos.length} to Library
                    </button>

                    <button
                      type="button"
                      disabled={copying}
                      onClick={() => void handleCopyVideosToLibrary(channelVideos, true)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                    >
                      <Tv2 className="w-3.5 h-3.5" />
                      Copy All &amp; Start Watching
                    </button>
                  </div>
                </div>

                {/* Post-copy confirmation & direct Watch / Library buttons */}
                {copySummary && (
                  <div className="pt-3 border-t border-cyan-500/25 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 text-xs text-emerald-300 font-medium">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>
                        Saved {copySummary.total} video(s) to your library ({copySummary.added} new). Ready to watch!
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onStartWatching(copySummary.copiedVideos, true);
                          onClose?.();
                        }}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Watch in Multi-View Studio
                      </button>
                      {onOpenLibrary && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenLibrary();
                            onClose?.();
                          }}
                          className="px-3.5 py-1.5 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#23355E] text-cyan-300 text-xs font-medium inline-flex items-center gap-1.5"
                        >
                          <Library className="w-3.5 h-3.5" />
                          Open My YouTube Library
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Filter & Selective Copy Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={videoFilter}
                    onChange={(e) => setVideoFilter(e.target.value)}
                    placeholder="Filter loaded channel videos..."
                    className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedVideoIds.size === filteredVideos.length) {
                        setSelectedVideoIds(new Set());
                      } else {
                        setSelectedVideoIds(new Set(filteredVideos.map((v) => v.youtubeId)));
                      }
                    }}
                    className="h-9 px-3 rounded-xl bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-xs text-slate-200 whitespace-nowrap"
                  >
                    {selectedVideoIds.size === filteredVideos.length && filteredVideos.length > 0
                      ? 'Deselect All'
                      : `Select All (${filteredVideos.length})`}
                  </button>

                  {selectedVideosList.length > 0 && (
                    <>
                      <button
                        type="button"
                        disabled={copying}
                        onClick={() => void handleCopyVideosToLibrary(selectedVideosList, false)}
                        className="h-9 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Selected ({selectedVideosList.length}) to Library
                      </button>
                      <button
                        type="button"
                        disabled={copying}
                        onClick={() => void handleCopyVideosToLibrary(selectedVideosList, true)}
                        className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Watch Selected ({selectedVideosList.length})
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Channel Videos List */}
              <div className="max-h-[380px] overflow-y-auto space-y-2 pr-1">
                {filteredVideos.map((v) => {
                  const isSel = selectedVideoIds.has(v.youtubeId);
                  const inLibrary = existingLibraryIds.has(v.youtubeId);
                  const asLibVideo: LibraryVideo = {
                    ...v,
                    ownerId: 'local_workspace',
                  };

                  return (
                    <div
                      key={v.youtubeId}
                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 p-2.5 rounded-xl border transition-colors ${
                        isSel
                          ? 'bg-blue-600/15 border-blue-500/50'
                          : 'bg-[#070D1D] border-[#162340] hover:border-[#24396B]'
                      }`}
                    >
                      <div
                        onClick={() => toggleVideoSelect(v.youtubeId)}
                        className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                      >
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleVideoSelect(v.youtubeId);
                          }}
                          aria-label={`Select ${v.title}`}
                          className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                            isSel
                              ? 'bg-blue-600 border-blue-400 text-white'
                              : 'border-slate-600 text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </button>

                        <div className="relative w-24 h-14 rounded-lg overflow-hidden bg-slate-900 shrink-0">
                          <img
                            src={v.thumbnailUrl}
                            alt={v.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                          {v.duration && (
                            <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/80 text-[10px] font-mono-num text-white">
                              {v.duration}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-white line-clamp-2">
                            {v.title}
                          </div>
                          <div className="text-[11px] text-slate-400 flex items-center gap-2 mt-0.5 truncate">
                            {v.description && <span className="truncate">{v.description}</span>}
                            {inLibrary && (
                              <span className="text-emerald-400 font-medium shrink-0">
                                · Already in Library
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 pl-8 sm:pl-0">
                        {!inLibrary && (
                          <button
                            type="button"
                            disabled={copying}
                            onClick={() => void handleCopyVideosToLibrary([v], false)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#23355E] text-cyan-300 text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <Plus className="w-3 h-3" />
                            Add to Library
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (onDuplicateVideo) {
                              if (!inLibrary) {
                                void onImportVideos([v]);
                              }
                              onDuplicateVideo(asLibVideo);
                              onClose?.();
                            } else {
                              void handleCopyVideosToLibrary([v], true);
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                          title="Save to library and pick how many copies to watch"
                        >
                          <CopyPlus className="w-3 h-3" />
                          Watch
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
