import { ExternalLink, History, RefreshCw, Trash2, Tv2 } from 'lucide-react';
import type { SyncHistoryEntry, ViewingHistoryEntry } from '../types/viewsync.ts';

interface HistoryPageProps {
  viewingHistory: ViewingHistoryEntry[];
  syncHistory: SyncHistoryEntry[];
  onReplayVideo: (entry: ViewingHistoryEntry) => void;
  onClearHistory: () => Promise<void>;
}

function formatTs(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString();
  }
  return 'Recently';
}

export function HistoryPage({
  viewingHistory,
  syncHistory,
  onReplayVideo,
  onClearHistory,
}: HistoryPageProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Viewing &amp; Sync History</h1>
          <p className="text-xs text-slate-400 mt-1">
            Playback sessions launched in Multi-View Studio and recent YouTube channel synchronization logs.
          </p>
        </div>
        {viewingHistory.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="px-3.5 py-2 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-300 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Viewing History
          </button>
        )}
      </div>

      {/* Viewing History */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#162340] flex items-center gap-2">
          <History className="w-4 h-4 text-cyan-400" />
          <h2 className="text-sm font-semibold text-white">Recent Multi-View Playback</h2>
        </div>

        {viewingHistory.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No playback history recorded yet. Start playing videos inside Multi-View Studio to populate your timeline.
          </div>
        ) : (
          <div className="divide-y divide-[#15213E]">
            {viewingHistory.map((item) => (
              <div key={item.id} className="px-5 py-3 flex items-center gap-3.5 hover:bg-[#0F1B38]">
                <img
                  src={item.thumbnailUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-20 h-12 rounded-lg object-cover shrink-0 bg-slate-900"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{item.title}</div>
                  <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 mt-0.5">
                    <span>{item.channelTitle || 'YouTube'}</span>
                    <span>·</span>
                    <span>Layout: {item.layoutUsed || '4'}-up</span>
                    <span>·</span>
                    <span className="font-mono-num">{formatTs(item.watchedAt)}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onReplayVideo(item)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Tv2 className="w-3.5 h-3.5" />
                    Reopen
                  </button>
                  <a
                    href={`https://www.youtube.com/watch?v=${item.youtubeId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] text-slate-300"
                    title="Open on YouTube"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sync History */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#162340] flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-blue-400" />
          <h2 className="text-sm font-semibold text-white">Channel Synchronization Log</h2>
        </div>

        {syncHistory.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-400">
            No channel synchronizations recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-[#15213E]">
            {syncHistory.map((s) => (
              <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-white truncate">
                    {s.channelTitle || s.channelId}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
                    Fetched {s.videosFetched} · Added {s.newVideosAdded} new · {formatTs(s.syncedAt)}
                  </div>
                  {s.errorMessage && (
                    <div className="text-[11px] text-red-400 mt-0.5">{s.errorMessage}</div>
                  )}
                </div>
                <span
                  className={`font-medium shrink-0 ${
                    s.status === 'success'
                      ? 'text-emerald-400'
                      : s.status === 'partial'
                        ? 'text-amber-400'
                        : 'text-red-400'
                  }`}
                >
                  {s.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
