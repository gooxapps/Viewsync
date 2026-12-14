import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Cpu,
  Gauge,
  Maximize2,
  PauseCircle,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { NetworkMonitorController } from '../lib/useNetworkMonitor.ts';
import { formatYouTubeQualityLabel } from '../lib/youtubePlayerApi.ts';
import type { PlayerRuntimeState } from '../types/viewsync.ts';

interface LiveNetworkMonitorStripProps {
  monitor: NetworkMonitorController;
  runtimeStates: PlayerRuntimeState[];
  totalSlots: number;
  activeMountedCount: number;
  effectiveLimit: number;
  protectedCount: number;
  followNetworkRules: boolean;
  onToggleFollowRules: (enabled: boolean) => void;
  onPauseInactive: () => void;
  onResumeProtected: () => void;
  onOpenFullMonitor: () => void;
}

export function LiveNetworkMonitorStrip({
  monitor,
  runtimeStates,
  totalSlots,
  activeMountedCount,
  effectiveLimit,
  protectedCount,
  followNetworkRules,
  onToggleFollowRules,
  onPauseInactive,
  onResumeProtected,
  onOpenFullMonitor,
}: LiveNetworkMonitorStripProps) {
  const {
    config,
    sysResources,
    speedTestResult,
    speedTestProgress,
    isTesting,
    startSpeedTest,
    cancelSpeedTest,
    latestPingMs,
    recentJitterMs,
    recentProbeLossPercent,
    history,
    health,
    manualOverride,
    setManualOverride,
  } = monitor;

  const recentSamples = history.slice(-24);
  const sparkPoints = (() => {
    if (recentSamples.length < 2) return '';
    const W = 160;
    const H = 26;
    const vals = recentSamples.map((s) => s.latencyMs ?? 0);
    const maxV = Math.max(40, ...vals);
    return vals
      .map((v, i) => {
        const x = (i / Math.max(1, vals.length - 1)) * W;
        const y = H - 2 - (Math.min(v, maxV) / maxV) * (H - 4);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  const usageSparkPoints = (() => {
    if (recentSamples.length < 2) return '';
    const W = 160;
    const H = 26;
    const vals = recentSamples.map((s) => s.estimatedUsageMbps);
    const capVals = recentSamples.map((s) => s.capacityMbps ?? 0);
    const maxV = Math.max(5, ...vals, ...capVals);
    return vals
      .map((v, i) => {
        const x = (i / Math.max(1, vals.length - 1)) * W;
        const y = H - 2 - (Math.min(v, maxV) / maxV) * (H - 4);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  })();

  const observedQualities = runtimeStates
    .filter((r) => r.status === 'playing' || r.status === 'buffering' || r.status === 'ready')
    .map((r) => r.playbackQuality)
    .filter((q): q is string => Boolean(q && q !== 'unknown'));

  const dominantQuality = (() => {
    if (observedQualities.length === 0) {
      return config.preferredQuality === 'auto'
        ? 'Auto'
        : formatYouTubeQualityLabel(config.preferredQuality).split(' ')[0];
    }
    const counts = new Map<string, number>();
    for (const q of observedQualities) {
      counts.set(q, (counts.get(q) || 0) + 1);
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
    return top ? formatYouTubeQualityLabel(top).split(' ')[0] : 'Auto';
  })();

  const downloadDisplay =
    speedTestResult?.downloadMbps !== null && speedTestResult?.downloadMbps !== undefined
      ? `${speedTestResult.downloadMbps.toFixed(1)} Mbps`
      : sysResources.downlinkMbps !== null
        ? `~${sysResources.downlinkMbps.toFixed(1)} Mbps`
        : 'Untested';

  const uploadDisplay =
    speedTestResult?.uploadMbps !== null && speedTestResult?.uploadMbps !== undefined
      ? `${speedTestResult.uploadMbps.toFixed(1)} Mbps`
      : '—';

  const usagePct =
    health.usagePercentOfAvailable !== null
      ? Math.max(3, Math.min(100, health.usagePercentOfAvailable))
      : health.playingPlayersCount > 0
        ? Math.min(100, Math.max(8, health.playingPlayersCount * 12))
        : 0;

  const isPlayingAny = health.playingPlayersCount > 0 || health.bufferingPlayersCount > 0;

  return (
    <div
      className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
        followNetworkRules &&
        (health.stabilityStatus === 'disconnected' || health.stabilityStatus === 'congested')
          ? 'bg-[#120D1E] border-red-500/40'
          : followNetworkRules && health.congestionDetected
            ? 'bg-[#121224] border-amber-500/40'
            : isPlayingAny
              ? 'bg-[#071128] border-cyan-500/35'
              : 'bg-[#070D1D] border-[#1A2744]'
      }`}
    >
      {/* Top Row: Live Status + Follow Network Rules Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            {sysResources.online ? (
              <Wifi
                className={`w-3.5 h-3.5 shrink-0 ${
                  !followNetworkRules
                    ? 'text-cyan-400'
                    : health.stabilityStatus === 'stable'
                      ? 'text-emerald-400'
                      : health.stabilityStatus === 'fair'
                        ? 'text-amber-400'
                        : 'text-red-400'
                }`}
              />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-red-400 shrink-0" />
            )}
            <span className="text-xs font-semibold text-white">Live Monitor</span>
          </div>

          <span
            className={`text-[11px] font-medium ${
              !followNetworkRules
                ? 'text-cyan-300'
                : health.stabilityStatus === 'stable'
                  ? 'text-emerald-400'
                  : health.stabilityStatus === 'fair'
                    ? 'text-amber-400'
                    : 'text-red-400'
            }`}
          >
            {followNetworkRules ? health.stabilityLabel : 'Unrestricted Playback'}
          </span>

          <span className="text-[11px] text-slate-400 hidden sm:inline font-mono-num">
            · {isPlayingAny ? `${health.playingPlayersCount} playing` : `${totalSlots} views`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Master Toggle: Follow Network Rules */}
          <button
            type="button"
            onClick={() => onToggleFollowRules(!followNetworkRules)}
            className={`h-7 px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              followNetworkRules
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B1328] hover:bg-[#132040] border-[#1E2E52] text-slate-300'
            }`}
            title="Turn ON to enforce network player limits, lazy loading, and auto-protection. Turn OFF for unrestricted normal playback."
          >
            {followNetworkRules ? (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <ShieldOff className="w-3.5 h-3.5 text-slate-400" />
            )}
            Network Rules: {followNetworkRules ? 'On' : 'Off'}
          </button>

          {followNetworkRules && (
            <button
              type="button"
              onClick={() => setManualOverride(!manualOverride)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                manualOverride
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#0B1328] border-[#1E2E52] text-slate-300 hover:text-white'
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {manualOverride ? 'Override On' : 'Override'}
            </button>
          )}

          {isTesting ? (
            <button
              type="button"
              onClick={cancelSpeedTest}
              className="h-7 px-2.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <RefreshCw className="w-3 h-3 animate-spin" />
              Stop ({speedTestProgress.percent}%)
            </button>
          ) : (
            <button
              type="button"
              onClick={startSpeedTest}
              className="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Gauge className="w-3.5 h-3.5" />
              Speed Test
            </button>
          )}

          <button
            type="button"
            onClick={onOpenFullMonitor}
            className="h-7 px-2 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#1E2E52] text-[11px] font-medium text-cyan-300 inline-flex items-center gap-1 whitespace-nowrap"
            title="Open full Network Monitor"
          >
            <Maximize2 className="w-3 h-3" />
            Full View
          </button>
        </div>
      </div>

      {/* Compact Visual Grid: 4 Live Instruments */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {/* 1. Speed & Bandwidth Load */}
        <div className="px-2.5 py-2 rounded-lg bg-[#0B1328] border border-[#172442] space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <ArrowDownToLine className="w-3 h-3 text-cyan-400" />
              Speed
            </span>
            <span className="font-mono-num text-cyan-300">{downloadDisplay}</span>
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-num">
            <span className="text-white font-semibold">
              ~{health.estimatedUsageMbps.toFixed(1)} Mbps
            </span>
            <span className="text-slate-400 inline-flex items-center gap-0.5">
              <ArrowUpFromLine className="w-3 h-3 text-blue-400" />
              {uploadDisplay}
            </span>
          </div>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="w-full h-1 rounded-full overflow-hidden bg-[#070D1D]"
            aria-label="Live bandwidth usage gauge"
          >
            <rect
              x="0"
              y="0"
              width={usagePct}
              height="4"
              fill={usagePct >= 90 ? '#EF4444' : usagePct >= 65 ? '#F59E0B' : '#38BDF8'}
            />
          </svg>
        </div>

        {/* 2. Live Latency & Jitter Sparkline */}
        <div className="px-2.5 py-2 rounded-lg bg-[#0B1328] border border-[#172442] space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Activity className="w-3 h-3 text-emerald-400" />
              Ping / Jitter
            </span>
            <span className="font-mono-num text-white font-semibold">
              {latestPingMs !== null ? `${Math.round(latestPingMs)}ms` : '—'}{' '}
              <span className="text-slate-400 font-normal">
                / {recentJitterMs !== null ? `${recentJitterMs.toFixed(0)}ms` : '—'}
              </span>
            </span>
          </div>
          {sparkPoints ? (
            <svg viewBox="0 0 160 26" className="w-full h-6" aria-label="Live latency sparkline">
              <polyline fill="none" stroke="#38BDF8" strokeWidth="1.75" points={sparkPoints} />
            </svg>
          ) : (
            <div className="h-6 flex items-center text-[10px] text-slate-500">
              Sampling... ({recentProbeLossPercent.toFixed(0)}% loss)
            </div>
          )}
        </div>

        {/* 3. Live Stream Demand & Quality */}
        <div className="px-2.5 py-2 rounded-lg bg-[#0B1328] border border-[#172442] space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span>Demand / Quality</span>
            <span className="font-mono-num text-cyan-300 font-semibold">{dominantQuality}</span>
          </div>
          {usageSparkPoints ? (
            <svg
              viewBox="0 0 160 26"
              className="w-full h-6"
              aria-label="Live stream demand sparkline"
            >
              <polyline fill="none" stroke="#3B82F6" strokeWidth="1.75" points={usageSparkPoints} />
            </svg>
          ) : (
            <div className="h-6 flex items-center text-[10px] text-slate-500 font-mono-num">
              Playing: {health.playingPlayersCount} · Buffering: {health.bufferingPlayersCount}
            </div>
          )}
        </div>

        {/* 4. Active Views & Memory / Rules Controls */}
        <div className="px-2.5 py-2 rounded-lg bg-[#0B1328] border border-[#172442] space-y-1">
          <div className="flex items-center justify-between text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Cpu className="w-3 h-3 text-blue-400" />
              Active Views
            </span>
            <span className="font-mono-num text-white font-semibold">
              {followNetworkRules
                ? `${activeMountedCount} / ${effectiveLimit}`
                : `${activeMountedCount} / ${totalSlots || 0}`}
            </span>
          </div>
          <div className="text-[10px] font-mono-num flex items-center justify-between text-slate-300">
            <span>
              {sysResources.usedHeapMb !== null
                ? `Heap: ${sysResources.usedHeapMb} MB (${sysResources.heapPercent ?? 0}%)`
                : sysResources.deviceMemoryGb !== null
                  ? `RAM: ${sysResources.deviceMemoryGb} GB`
                  : followNetworkRules
                    ? 'Rules Active'
                    : 'No Restrictions'}
            </span>
            <span className={health.bufferingPlayersCount > 0 ? 'text-amber-300' : 'text-slate-400'}>
              Buf: {health.bufferingPlayersCount}
            </span>
          </div>
          {followNetworkRules && (
            <div className="flex items-center gap-1 pt-0.5">
              <button
                type="button"
                onClick={onPauseInactive}
                disabled={totalSlots === 0}
                className="flex-1 h-5 px-1.5 rounded bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-[10px] font-medium text-amber-300 inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <PauseCircle className="w-2.5 h-2.5" />
                Unload Idle
              </button>
              {protectedCount > 0 && (
                <button
                  type="button"
                  onClick={onResumeProtected}
                  className="flex-1 h-5 px-1.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300 inline-flex items-center justify-center gap-1 whitespace-nowrap"
                >
                  <Play className="w-2.5 h-2.5" />
                  Resume ({protectedCount})
                </button>
              )}
            </div>
          )}
          {health.diagnostics.youtube.severity !== 'ok' && (
            <div className="text-[10px] text-amber-300 flex items-center gap-1 truncate">
              <AlertTriangle className="w-3 h-3 shrink-0" />
              <span className="truncate">{health.diagnostics.youtube.summary}</span>
            </div>
          )}
        </div>
      </div>

      {/* Inline Speed Test Progress when active */}
      {isTesting && (
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px] text-cyan-300">
            <span>{speedTestProgress.message}</span>
            <span className="font-mono-num">{speedTestProgress.percent}%</span>
          </div>
          <svg
            viewBox="0 0 100 3"
            preserveAspectRatio="none"
            className="w-full h-1 rounded-full overflow-hidden bg-[#0B1328]"
          >
            <rect
              x="0"
              y="0"
              width={Math.max(2, Math.min(100, speedTestProgress.percent))}
              height="3"
              fill="#38BDF8"
            />
          </svg>
        </div>
      )}
    </div>
  );
}
