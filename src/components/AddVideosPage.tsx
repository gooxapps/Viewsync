import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  CopyPlus,
  FolderPlus,
  Link as LinkIcon,
  Play,
  Plus,
  RefreshCw,
  Search,
  Tv2,
  Youtube,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { extractYouTubeVideoId, parseLinkTokens } from '../lib/youtubeUrl.ts';
import type { LibraryVideo, VideoCollection } from '../types/viewsync.ts';
import { ChannelSearchExplorer } from './ChannelSearchExplorer.tsx';

interface ResolveApiItem {
  input: string;
  youtubeId: string | null;
  status: 'resolved' | 'invalid_url' | 'private_or_unavailable' | 'non_embeddable';
  reason?: string;
  video?: Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>;
}

interface ImportReportItem {
  input: string;
  youtubeId: string | null;
  outcome: 'imported' | 'duplicate' | 'invalid_url' | 'private' | 'non_embeddable';
  title?: string;
  message: string;
}

interface AddVideosPageProps {
  libraryVideos: LibraryVideo[];
  collections: VideoCollection[];
  channelConnected: boolean;
  syncingChannel: boolean;
  onImportResolvedVideos: (
    videos: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<{ added: number; updated: number }>;
  onSyncChannel: () => void;
  onConnectChannel: () => void;
  onAddToMultiView: (videos: LibraryVideo[]) => void;
  onLoadCollectionIntoStudio: (collectionId: string) => void;
  onRequestDuplicateUrl: (url: string) => void;
  onDuplicateVideo?: (video: LibraryVideo) => void;
  onOpenChannelSearch?: (initialQuery?: string) => void;
  onOpenLibrary?: () => void;
  compact?: boolean;
}

export function AddVideosPage({
  libraryVideos,
  collections,
  channelConnected,
  syncingChannel,
  onImportResolvedVideos,
  onSyncChannel,
  onConnectChannel,
  onAddToMultiView,
  onLoadCollectionIntoStudio,
  onRequestDuplicateUrl,
  onDuplicateVideo,
  onOpenChannelSearch,
  onOpenLibrary,
  compact = false,
}: AddVideosPageProps) {
  const [activeTab, setActiveTab] = useState<'paste' | 'search' | 'channel'>('paste');
  const [inputText, setInputText] = useState('');
  const [compactChannelQuery, setCompactChannelQuery] = useState('');
  const [duplicateLinkInput, setDuplicateLinkInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ImportReportItem[]>([]);
  const [autoSendToStudio, setAutoSendToStudio] = useState(false);

  const existingIds = useMemo(
    () => new Set(libraryVideos.map((v) => v.youtubeId)),
    [libraryVideos],
  );

  const channelVideos = useMemo(
    () => libraryVideos.filter((v) => v.source === 'channel').slice(0, compact ? 4 : 30),
    [libraryVideos, compact],
  );

  const handleImport = async () => {
    setError(null);
    const lines = parseLinkTokens(inputText);

    if (lines.length === 0) {
      setError('Paste one or more YouTube video URLs (watch, youtu.be, Shorts, or embed).');
      return;
    }

    if (lines.length === 1 && extractYouTubeVideoId(lines[0])) {
      onRequestDuplicateUrl(lines[0]);
      setInputText('');
      return;
    }

    setProcessing(true);
    try {
      const BATCH_LIMIT = 150;
      const allResolved: ResolveApiItem[] = [];
      for (let i = 0; i < lines.length; i += BATCH_LIMIT) {
        const chunk = lines.slice(i, i + BATCH_LIMIT);
        const resp = await authFetch('/api/videos/resolve', {
          method: 'POST',
          body: JSON.stringify({ urls: chunk }),
        });
        const data = await readJsonResponse<{ results?: ResolveApiItem[]; error?: string }>(resp);
        if (!resp.ok || !data.results) {
          throw new Error(data.error || 'Failed to validate YouTube links.');
        }
        allResolved.push(...data.results);
      }

      const toSave: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>> = [];
      const seenBatch = new Set<string>();
      const nextReport: ImportReportItem[] = [];

      for (const item of allResolved) {
        if (item.status === 'invalid_url' || !item.youtubeId) {
          nextReport.push({
            input: item.input,
            youtubeId: null,
            outcome: 'invalid_url',
            message: item.reason || 'Invalid YouTube URL.',
          });
          continue;
        }

        if (existingIds.has(item.youtubeId) || seenBatch.has(item.youtubeId)) {
          nextReport.push({
            input: item.input,
            youtubeId: item.youtubeId,
            outcome: 'duplicate',
            title: item.video?.title,
            message: 'Already exists in your ViewSync library.',
          });
          continue;
        }

        if (item.status === 'private_or_unavailable') {
          nextReport.push({
            input: item.input,
            youtubeId: item.youtubeId,
            outcome: 'private',
            message: item.reason || 'Video is private or deleted.',
          });
          continue;
        }

        if (item.status === 'non_embeddable' && item.video) {
          seenBatch.add(item.youtubeId);
          toSave.push({ ...item.video, source: 'external' });
          nextReport.push({
            input: item.input,
            youtubeId: item.youtubeId,
            outcome: 'non_embeddable',
            title: item.video.title,
            message: 'Saved to library, but embedding is disabled by owner.',
          });
          continue;
        }

        if (item.status === 'non_embeddable') {
          nextReport.push({
            input: item.input,
            youtubeId: item.youtubeId,
            outcome: 'non_embeddable',
            message: item.reason || 'Video cannot be embedded.',
          });
          continue;
        }

        if (item.video) {
          seenBatch.add(item.youtubeId);
          toSave.push({ ...item.video, source: 'external' });
          nextReport.push({
            input: item.input,
            youtubeId: item.youtubeId,
            outcome: 'imported',
            title: item.video.title,
            message: 'Imported successfully.',
          });
        }
      }

      if (toSave.length > 0) {
        await onImportResolvedVideos(toSave);
        if (autoSendToStudio) {
          const embeddableNew = toSave
            .filter((v) => v.embeddable)
            .map((v) => ({ ...v, ownerId: '' }) as LibraryVideo);
          if (embeddableNew.length > 0) {
            onAddToMultiView(embeddableNew);
          }
        }
      }

      setReport(nextReport);
      if (toSave.length > 0) {
        setInputText('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to import links.');
    } finally {
      setProcessing(false);
    }
  };

  const importedCount = report.filter((r) => r.outcome === 'imported').length;
  const duplicateCount = report.filter((r) => r.outcome === 'duplicate').length;
  const errorCount = report.filter(
    (r) => r.outcome === 'invalid_url' || r.outcome === 'private' || r.outcome === 'non_embeddable',
  ).length;

  return (
    <div
      className={
        compact
          ? 'bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 flex flex-col justify-between gap-3 h-full'
          : 'space-y-6'
      }
    >
      {!compact && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-white">Add Videos</h1>
            <p className="text-xs text-slate-400 mt-1">
              Paste unlimited YouTube links, import from your connected channel, or load saved collections.
            </p>
          </div>
          <div className="text-xs text-slate-400 font-mono-num">
            {libraryVideos.length.toLocaleString()} stored in library
          </div>
        </div>
      )}

      <div
        className={
          compact
            ? 'space-y-3'
            : 'bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-5'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">
              {compact ? 'Add YouTube Videos' : 'Video Importer'}
            </h2>
          </div>
        </div>

        {/* 4 Import Tabs */}
        <div className="flex items-center gap-1 border-b border-[#182544] pb-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'paste'
                ? 'bg-blue-600/20 text-cyan-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Paste Links
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('search')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'search'
                ? 'bg-blue-600/20 text-cyan-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Search Channel
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('channel')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'channel'
                ? 'bg-blue-600/20 text-cyan-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            From My Channel
          </button>
        </div>

        {activeTab === 'search' && (
          compact ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (onOpenChannelSearch) {
                  onOpenChannelSearch(compactChannelQuery.trim());
                }
              }}
              className="space-y-2.5"
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={compactChannelQuery}
                    onChange={(e) => setCompactChannelQuery(e.target.value)}
                    placeholder="Type channel name or @handle..."
                    className="w-full h-10 pl-8 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  Find Channel
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Search any YouTube channel name to inspect its videos and copy them straight into your library.
              </p>
            </form>
          ) : (
            <ChannelSearchExplorer
              libraryVideos={libraryVideos}
              onImportVideos={onImportResolvedVideos}
              onStartWatching={onAddToMultiView}
              onDuplicateVideo={onDuplicateVideo}
              onOpenLibrary={onOpenLibrary}
            />
          )
        )}

        {activeTab === 'paste' && (
          <div className="space-y-3">
            {compact ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text').trim();
                    const tokens = parseLinkTokens(pasted);
                    if (tokens.length === 1 && extractYouTubeVideoId(tokens[0])) {
                      e.preventDefault();
                      setInputText('');
                      onRequestDuplicateUrl(tokens[0]);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleImport();
                    }
                  }}
                  placeholder="Paste YouTube video link to duplicate..."
                  className="flex-1 h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={handleImport}
                  disabled={processing}
                  className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  {processing ? 'Adding...' : 'Add / Duplicate'}
                </button>
              </div>
            ) : (
              <>
                {/* Instant Single-Video Paste & Duplicate Strip */}
                <div className="p-4 rounded-xl bg-[#070D1D] border border-blue-500/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CopyPlus className="w-4 h-4 text-cyan-400" />
                      <span className="text-xs font-semibold text-white">
                        Instant Duplicate Link into Multi-View (1–250x)
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">Asks copy count immediately</span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={duplicateLinkInput}
                      onChange={(e) => setDuplicateLinkInput(e.target.value)}
                      onPaste={(e) => {
                        const pasted = e.clipboardData.getData('text').trim();
                        if (pasted && extractYouTubeVideoId(pasted)) {
                          e.preventDefault();
                          setDuplicateLinkInput('');
                          onRequestDuplicateUrl(pasted);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && duplicateLinkInput.trim()) {
                          e.preventDefault();
                          onRequestDuplicateUrl(duplicateLinkInput.trim());
                          setDuplicateLinkInput('');
                        }
                      }}
                      placeholder="Paste a YouTube video link here — select 4, 25, 100, 150 copies immediately..."
                      className="flex-1 h-10 px-3.5 rounded-xl bg-[#0B1328] border border-[#1E2E52] text-sm text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                    />
                    <button
                      type="button"
                      disabled={!duplicateLinkInput.trim()}
                      onClick={() => {
                        if (!duplicateLinkInput.trim()) return;
                        onRequestDuplicateUrl(duplicateLinkInput.trim());
                        setDuplicateLinkInput('');
                      }}
                      className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <CopyPlus className="w-3.5 h-3.5" />
                      Duplicate Link
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Or batch-import multiple YouTube URLs (one per line)
                  </label>
                  <textarea
                    rows={5}
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={`Paste multiple YouTube video URLs here...\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://youtu.be/jNQXAC9IVRw\nhttps://www.youtube.com/shorts/aqz-KE-bpKQ`}
                    className="w-full p-3.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white placeholder-slate-500 font-mono focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSendToStudio}
                      onChange={(e) => setAutoSendToStudio(e.target.checked)}
                      className="rounded border-slate-600 bg-[#070D1D] text-blue-600 focus:ring-blue-500"
                    />
                    Also add imported videos to Multi-View Studio
                  </label>
                  <button
                    type="button"
                    onClick={handleImport}
                    disabled={processing}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap"
                  >
                    {processing ? (
                      <RefreshCw className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    {processing ? 'Validating & Importing...' : 'Add Video(s)'}
                  </button>
                </div>
              </>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {report.length > 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-emerald-400 font-medium font-mono-num">
                    {importedCount} imported
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-amber-400 font-medium font-mono-num">
                    {duplicateCount} duplicates
                  </span>
                  <span className="text-slate-600">·</span>
                  <span className="text-red-400 font-medium font-mono-num">
                    {errorCount} issues
                  </span>
                </div>
                {!compact && (
                  <div className="max-h-60 overflow-y-auto divide-y divide-[#16223F] border border-[#182544] rounded-xl bg-[#070D1D]">
                    {report.map((item, idx) => (
                      <div key={`${item.input}-${idx}`} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="text-white font-medium truncate">
                            {item.title || item.input}
                          </div>
                          <div className="text-slate-400 truncate">{item.message}</div>
                        </div>
                        <span
                          className={`font-medium shrink-0 ${
                            item.outcome === 'imported'
                              ? 'text-emerald-400'
                              : item.outcome === 'duplicate'
                                ? 'text-amber-400'
                                : 'text-red-400'
                          }`}
                        >
                          {item.outcome === 'imported'
                            ? 'Imported'
                            : item.outcome === 'duplicate'
                              ? 'Duplicate'
                              : item.outcome === 'invalid_url'
                                ? 'Invalid URL'
                                : item.outcome === 'non_embeddable'
                                  ? 'No Embed'
                                  : 'Unavailable'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {activeTab === 'channel' && (
          <div className="space-y-3">
            {!channelConnected && channelVideos.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#070D1D] border border-[#182544] text-center space-y-2.5">
                <Youtube className="w-6 h-6 text-red-400 mx-auto" />
                <p className="text-xs text-slate-300">
                  Connect your YouTube channel to browse and send your uploaded videos directly to Multi-View.
                </p>
                <button
                  type="button"
                  onClick={onConnectChannel}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                >
                  Connect YouTube Channel
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-400">
                    Showing {channelVideos.length} channel video(s)
                  </span>
                  {channelConnected && (
                    <button
                      type="button"
                      onClick={onSyncChannel}
                      disabled={syncingChannel}
                      className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
                    >
                      <RefreshCw className={`w-3 h-3 ${syncingChannel ? 'animate-spin' : ''}`} />
                      Sync Latest
                    </button>
                  )}
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {channelVideos.map((v) => (
                    <button
                      key={v.youtubeId}
                      type="button"
                      onClick={() => (onDuplicateVideo ? onDuplicateVideo(v) : onAddToMultiView([v]))}
                      className="w-full flex items-center justify-between gap-2.5 p-2 rounded-xl bg-[#070D1D] hover:bg-[#0D1834] border border-[#16223F] hover:border-blue-500/40 text-left transition-colors group"
                    >
                      <img
                        src={v.thumbnailUrl}
                        alt={v.title}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="w-16 h-10 rounded-lg object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-white truncate group-hover:text-cyan-300 transition-colors">
                          {v.title}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono-num">
                          {v.duration || 'Video'}
                        </div>
                      </div>
                      <span className="px-2.5 py-1.5 rounded-lg bg-blue-600 group-hover:bg-blue-500 text-white text-[11px] font-medium inline-flex items-center gap-1 shrink-0">
                        <Play className="w-3 h-3" />
                        Load
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

      </div>

      {compact && report.length > 0 && (
        <div className="text-[11px] text-emerald-400 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">
            Added {importedCount} · {duplicateCount} duplicate · {errorCount} skipped
          </span>
        </div>
      )}
    </div>
  );
}
