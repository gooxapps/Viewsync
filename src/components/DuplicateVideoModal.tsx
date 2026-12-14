import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CopyPlus,
  Loader2,
  Play,
  Tv2,
  X,
} from 'lucide-react';
import { authFetch, readJsonResponse } from '../lib/firebase.ts';
import { extractYouTubeVideoId } from '../lib/youtubeUrl.ts';
import type { LibraryVideo } from '../types/viewsync.ts';

export interface DuplicateLaunchOptions {
  replaceExisting: boolean;
  autoplay: boolean;
  activateAll: boolean;
}

interface DuplicateVideoModalProps {
  open: boolean;
  rawInput: string | null;
  preResolvedVideo: LibraryVideo | null;
  libraryVideos: LibraryVideo[];
  currentSlotCount: number;
  onClose: () => void;
  onConfirm: (
    video: Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>,
    count: number,
    options: DuplicateLaunchOptions,
  ) => Promise<void> | void;
}

const PRESET_COUNTS = [1, 2, 4, 6, 9, 12, 20, 25, 50, 100, 150, 200] as const;

export function DuplicateVideoModal({
  open,
  rawInput,
  preResolvedVideo,
  libraryVideos,
  currentSlotCount,
  onClose,
  onConfirm,
}: DuplicateVideoModalProps) {
  const [resolving, setResolving] = useState(false);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [resolvedVideo, setResolvedVideo] = useState<Omit<
    LibraryVideo,
    'ownerId' | 'createdAt' | 'updatedAt'
  > | null>(null);
  const [customCount, setCustomCount] = useState('10');
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [autoplay, setAutoplay] = useState(true);
  const [activateAll, setActivateAll] = useState(true);
  const [launching, setLaunching] = useState(false);

  useEffect(() => {
    if (!open) {
      setResolving(false);
      setResolveError(null);
      setResolvedVideo(null);
      setLaunching(false);
      return;
    }

    setReplaceExisting(true);

    if (preResolvedVideo) {
      setResolvedVideo(preResolvedVideo);
      setResolveError(null);
      setResolving(false);
      return;
    }

    if (!rawInput) return;

    const extractedId = extractYouTubeVideoId(rawInput);
    if (extractedId) {
      const cached = libraryVideos.find((v) => v.youtubeId === extractedId);
      if (cached) {
        setResolvedVideo(cached);
        setResolveError(null);
        setResolving(false);
        return;
      }
    }

    let cancelled = false;
    setResolving(true);
    setResolveError(null);
    setResolvedVideo(null);

    authFetch('/api/videos/resolve', {
      method: 'POST',
      body: JSON.stringify({ urls: [rawInput] }),
    })
      .then(async (resp) => {
        const data = await readJsonResponse<{
          results?: Array<{
            status: string;
            reason?: string;
            video?: Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>;
          }>;
          error?: string;
        }>(resp);
        if (cancelled) return;
        if (!resp.ok || !data.results?.[0]) {
          throw new Error(data.error || 'Could not resolve this YouTube link.');
        }
        const item = data.results[0];
        if (!item.video) {
          throw new Error(item.reason || 'Video is unavailable, private, or invalid.');
        }
        setResolvedVideo({ ...item.video, source: 'external' });
      })
      .catch((err) => {
        if (cancelled) return;
        setResolveError(err instanceof Error ? err.message : 'Unable to load YouTube link.');
      })
      .finally(() => {
        if (!cancelled) setResolving(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, rawInput, preResolvedVideo, libraryVideos]);

  if (!open) return null;

  const launchCount = async (count: number) => {
    if (!resolvedVideo || launching) return;
    const clamped = Math.min(Math.max(Math.floor(count), 1), 250);
    setLaunching(true);
    try {
      await onConfirm(resolvedVideo, clamped, {
        replaceExisting,
        autoplay,
        activateAll,
      });
      onClose();
    } finally {
      setLaunching(false);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(customCount);
    if (!Number.isFinite(parsed) || parsed < 1) return;
    launchCount(parsed);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#0B1328] border border-[#243B73] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-[#081023] border-b border-[#1A294B] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-cyan-300">
              <CopyPlus className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">Load Video into Multi-View</h2>
              <p className="text-[11px] text-slate-400">
                Pick how many copies to load (1–250) — launches immediately when you click a number
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {resolving ? (
            <div className="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-7 h-7 text-cyan-400 animate-spin" />
              <div className="text-xs text-slate-300">Resolving YouTube video details...</div>
            </div>
          ) : resolveError ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/30 flex items-start gap-3 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold text-white mb-0.5">Could not load this video</div>
                  <div className="text-red-300">{resolveError}</div>
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-200"
                >
                  Close
                </button>
              </div>
            </div>
          ) : resolvedVideo ? (
            <>
              {/* Video Preview */}
              <div className="flex items-center gap-3.5 p-3 rounded-xl bg-[#070D1D] border border-[#192848]">
                <img
                  src={resolvedVideo.thumbnailUrl}
                  alt={resolvedVideo.title}
                  referrerPolicy="no-referrer"
                  className="w-24 h-14 rounded-lg object-cover shrink-0 bg-slate-900"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white line-clamp-2">
                    {resolvedVideo.title}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                    <span className="truncate">{resolvedVideo.channelTitle || 'YouTube'}</span>
                    {resolvedVideo.duration && (
                      <>
                        <span>·</span>
                        <span className="font-mono-num">{resolvedVideo.duration}</span>
                      </>
                    )}
                    {!resolvedVideo.embeddable && (
                      <span className="text-amber-400 font-medium">· Embedding restricted</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick Select Presets (One-click immediate launch) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-white">
                    Choose Duplicate Count (Click to Launch Immediately)
                  </label>
                  <span className="text-[11px] text-cyan-300 font-mono-num">1 – 250 copies</span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                  {PRESET_COUNTS.map((count) => (
                    <button
                      key={count}
                      type="button"
                      disabled={launching}
                      onClick={() => launchCount(count)}
                      className={`py-2.5 px-2 rounded-xl border text-center font-mono-num transition-all disabled:opacity-50 ${
                        count >= 100
                          ? 'bg-blue-600/20 hover:bg-blue-600 border-blue-500/50 hover:border-blue-400 text-cyan-200 hover:text-white font-bold'
                          : 'bg-[#070D1D] hover:bg-blue-600 border-[#1E2E52] hover:border-blue-400 text-white font-semibold'
                      }`}
                    >
                      <div className="text-sm leading-tight">{count}</div>
                      <div className="text-[10px] text-slate-400 font-sans">
                        {count === 1 ? 'Single' : 'Copies'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Count */}
              <form onSubmit={handleCustomSubmit} className="flex items-center gap-2">
                <div className="flex-1">
                  <label className="sr-only" htmlFor="custom-dup-count">
                    Custom duplicate count
                  </label>
                  <input
                    id="custom-dup-count"
                    type="number"
                    min={1}
                    max={250}
                    value={customCount}
                    onChange={(e) => setCustomCount(e.target.value)}
                    placeholder="Enter any count (e.g. 75, 100, 150)..."
                    className="w-full h-10 px-3.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm font-mono-num text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={launching || !customCount || Number(customCount) < 1}
                  className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Tv2 className="w-3.5 h-3.5" />
                  Duplicate &amp; Launch
                </button>
              </form>

              {/* Options */}
              <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340] space-y-2 text-xs text-slate-300">
                {currentSlotCount > 0 && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={replaceExisting}
                      onChange={(e) => setReplaceExisting(e.target.checked)}
                      className="rounded border-slate-600 bg-[#0B1328] text-blue-600"
                    />
                    <span>
                      Replace current {currentSlotCount} Multi-View slot(s) with these duplicates
                    </span>
                  </label>
                )}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoplay}
                    onChange={(e) => setAutoplay(e.target.checked)}
                    className="rounded border-slate-600 bg-[#0B1328] text-blue-600"
                  />
                  <span className="inline-flex items-center gap-1">
                    <Play className="w-3 h-3 text-cyan-400" />
                    Auto-play players as soon as ready (slots 2+ start muted)
                  </span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activateAll}
                    onChange={(e) => setActivateAll(e.target.checked)}
                    className="rounded border-slate-600 bg-[#0B1328] text-blue-600"
                  />
                  <span>
                    Mount all duplicate players automatically (staggered loading for 25–250 players)
                  </span>
                </label>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
