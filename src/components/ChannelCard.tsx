import { CheckCircle2, Link2Off, RefreshCw, Search, Unplug, Youtube } from 'lucide-react';
import type { ConnectedChannel } from '../types/viewsync.ts';

interface ChannelCardProps {
  channel: ConnectedChannel | null;
  oauthSessionConnected: boolean;
  syncing: boolean;
  connecting: boolean;
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: () => void;
  onSearchChannel: () => void;
}

function formatDateValue(ts: unknown): string {
  if (!ts) return 'Never';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleString();
  }
  if (typeof ts === 'string' || typeof ts === 'number') {
    const d = new Date(ts);
    return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleString();
  }
  return 'Just now';
}

function formatCompactCount(n?: number): string {
  if (!n || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

export function ChannelCard({
  channel,
  oauthSessionConnected,
  syncing,
  connecting,
  onConnect,
  onSync,
  onDisconnect,
  onSearchChannel,
}: ChannelCardProps) {
  const isConnected = channel?.status === 'connected' && oauthSessionConnected;
  const needsReconnect = channel?.status === 'connected' && !oauthSessionConnected;

  return (
    <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400">
            <Youtube className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-sm font-semibold text-white">Your YouTube Channel</h3>
        </div>
        {channel && (
          <span
            className={`text-[11px] font-medium ${
              isConnected
                ? 'text-emerald-400'
                : needsReconnect
                  ? 'text-amber-400'
                  : 'text-slate-400'
            }`}
          >
            {isConnected ? 'Connected' : needsReconnect ? 'Session Expired' : 'Disconnected'}
          </span>
        )}
      </div>

      {channel ? (
        <div className="flex items-center gap-3.5">
          {channel.thumbnailUrl ? (
            <img
              src={channel.thumbnailUrl}
              alt={channel.title}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-full object-cover border border-[#24396B] shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-full bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-300 font-bold text-base shrink-0">
              {channel.title.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white truncate">{channel.title}</div>
            <div className="text-[11px] text-slate-400 font-mono truncate">
              ID: {channel.channelId}
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-300 mt-1 font-mono-num">
              <span>{formatCompactCount(channel.subscriberCount)} subscribers</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{channel.videoCount?.toLocaleString() ?? 0} uploads</span>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#162340] text-xs text-slate-400 leading-relaxed">
          Connect your Google account via YouTube OAuth 2.0 to automatically retrieve your channel profile and full paginated upload library.
        </div>
      )}

      {channel && (
        <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1 border-t border-[#15213E]">
          <span>Last sync</span>
          <span className="font-mono-num text-slate-300">{formatDateValue(channel.lastSyncAt)}</span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {isConnected ? (
          <button
            type="button"
            onClick={onSync}
            disabled={syncing}
            className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            {syncing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            {syncing ? 'Syncing...' : 'Sync Uploads'}
          </button>
        ) : (
          <button
            type="button"
            onClick={onConnect}
            disabled={connecting}
            className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Youtube className="w-3.5 h-3.5" />
            {connecting ? 'Connecting...' : needsReconnect ? 'Reconnect' : 'Connect Channel'}
          </button>
        )}

        <button
          type="button"
          onClick={onDisconnect}
          disabled={!channel || channel.status === 'disconnected'}
          className="px-3 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] disabled:opacity-40 border border-[#23355E] text-slate-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
        >
          {channel?.status === 'disconnected' ? (
            <Link2Off className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <Unplug className="w-3.5 h-3.5 text-slate-300" />
          )}
          Disconnect
        </button>
      </div>

      <button
        type="button"
        onClick={onSearchChannel}
        className="w-full px-3 py-2 rounded-xl bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] hover:border-cyan-500/40 text-xs font-semibold text-cyan-300 inline-flex items-center justify-center gap-2 transition-colors"
      >
        <Search className="w-3.5 h-3.5" />
        Search Channel by Name &amp; Copy Videos
      </button>
    </div>
  );
}
