import { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Gauge,
  Layers,
  PauseCircle,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Trash2,
  Tv2,
  Wifi,
  WifiOff,
  Youtube,
} from 'lucide-react';
import type { NetworkMonitorController } from '../lib/useNetworkMonitor.ts';
import type { NetworkHistorySample } from '../lib/networkManager.ts';
import {
  formatSeconds,
  formatYouTubeQualityLabel,
  YOUTUBE_QUALITY_PRESETS,
} from '../lib/youtubePlayerApi.ts';
import type { PlayerRuntimeState, WorkspaceSlot } from '../types/viewsync.ts';

interface NetworkMonitorPageProps {
  monitor: NetworkMonitorController;
  slots: WorkspaceSlot[];
  runtimeStates: PlayerRuntimeState[];
  activePlayerLimit: number;
  protectionPausedIds: Record<string, string>;
  onActiveLimitChange: (limit: number) => void;
  onUpdateSlot: (slotId: string, patch: Partial<WorkspaceSlot>) => void;
  onPauseInactivePlayers: () => number;
  onResumeProtectedPlayers: () => void;
  onToggleSlotUnloaded: (slotId: string, unload: boolean) => void;
  onOpenStudio: () => void;
}

function formatTimeShort(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function LatencyJitterChart({ samples }: { samples: NetworkHistorySample[] }) {
  const valid = samples.slice(-30);
  if (valid.length < 2) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-slate-400 border border-dashed border-[#1E2E52] rounded-xl">
        Collecting network heartbeat samples — chart will populate after 2 intervals.
      </div>
    );
  }

  const W = 520;
  const H = 160;
  const padX = 36;
  const padY = 18;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;

  const latValues = valid.map((s) => s.latencyMs ?? 0);
  const jitValues = valid.map((s) => s.jitterMs ?? 0);
  const maxVal = Math.max(50, ...latValues, ...jitValues);

  const toPoints = (vals: number[]) =>
    vals
      .map((v, idx) => {
        const x = padX + (idx / Math.max(1, vals.length - 1)) * innerW;
        const y = padY + innerH - (Math.min(v, maxVal) / maxVal) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const latencyLine = toPoints(latValues);
  const jitterLine = toPoints(jitValues);
  const firstPt = `${padX},${padY + innerH}`;
  const lastPt = `${padX + innerW},${padY + innerH}`;
  const latencyArea = `${firstPt} ${latencyLine} ${lastPt}`;

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44" role="img" aria-label="Latency and Jitter History">
        <defs>
          <linearGradient id="latencyFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padY + innerH * frac;
          const labelVal = Math.round(maxVal * (1 - frac));
          return (
            <g key={frac}>
              <line x1={padX} y1={y} x2={W - padX} y2={y} stroke="#172442" strokeWidth="1" />
              <text x={padX - 6} y={y + 3} textAnchor="end" fill="#64748B" fontSize="9">
                {labelVal}
              </text>
            </g>
          );
        })}
        <polygon points={latencyArea} fill="url(#latencyFill)" />
        <polyline fill="none" stroke="#38BDF8" strokeWidth="2" points={latencyLine} />
        <polyline fill="none" stroke="#F59E0B" strokeWidth="1.75" strokeDasharray="4 3" points={jitterLine} />
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-cyan-400 inline-block" />
            Latency (ms)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-amber-400 inline-block" />
            Jitter (ms)
          </span>
        </div>
        <span className="font-mono-num">
          {formatTimeShort(valid[0].timestamp)} – {formatTimeShort(valid[valid.length - 1].timestamp)}
        </span>
      </div>
    </div>
  );
}

function BandwidthAndBufferingChart({ samples }: { samples: NetworkHistorySample[] }) {
  const valid = samples.slice(-30);
  if (valid.length < 2) {
    return (
      <div className="h-44 flex items-center justify-center text-xs text-slate-400 border border-dashed border-[#1E2E52] rounded-xl">
        Waiting for throughput and player health samples...
      </div>
    );
  }

  const W = 520;
  const H = 160;
  const padX = 36;
  const padY = 18;
  const innerW = W - padX * 2;
  const innerH = H - padY * 2;

  const usageVals = valid.map((s) => s.estimatedUsageMbps);
  const capVals = valid.map((s) => s.capacityMbps ?? 0);
  const maxMbps = Math.max(10, ...usageVals, ...capVals);

  const toPoints = (vals: number[]) =>
    vals
      .map((v, idx) => {
        const x = padX + (idx / Math.max(1, vals.length - 1)) * innerW;
        const y = padY + innerH - (Math.min(v, maxMbps) / maxMbps) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const capLine = toPoints(capVals);
  const usageLine = toPoints(usageVals);
  const firstPt = `${padX},${padY + innerH}`;
  const lastPt = `${padX + innerW},${padY + innerH}`;
  const usageArea = `${firstPt} ${usageLine} ${lastPt}`;

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-44" role="img" aria-label="Bandwidth Usage and Capacity History">
        <defs>
          <linearGradient id="usageFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padY + innerH * frac;
          const labelVal = Math.round(maxMbps * (1 - frac));
          return (
            <g key={frac}>
              <line x1={padX} y1={y} x2={W - padX} y2={y} stroke="#172442" strokeWidth="1" />
              <text x={padX - 6} y={y + 3} textAnchor="end" fill="#64748B" fontSize="9">
                {labelVal}
              </text>
            </g>
          );
        })}
        {/* Buffering incident vertical markers */}
        {valid.map((s, idx) => {
          if (s.bufferingPlayers === 0 && s.stalledPlayers === 0) return null;
          const x = padX + (idx / Math.max(1, valid.length - 1)) * innerW;
          const barH = Math.min(innerH, (s.bufferingPlayers + s.stalledPlayers) * 18);
          return (
            <rect
              key={`${s.timestamp}-${idx}`}
              x={x - 3}
              y={padY + innerH - barH}
              width="6"
              height={barH}
              rx="2"
              fill={s.stalledPlayers > 0 ? '#EF4444' : '#F59E0B'}
              opacity="0.6"
            />
          );
        })}
        <polygon points={usageArea} fill="url(#usageFill)" />
        <polyline fill="none" stroke="#10B981" strokeWidth="1.75" strokeDasharray="5 3" points={capLine} />
        <polyline fill="none" stroke="#3B82F6" strokeWidth="2.2" points={usageLine} />
      </svg>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-400 inline-block" />
            Capacity (Mbps)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-blue-500 inline-block" />
            Est. Usage (Mbps)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-amber-500/80 inline-block" />
            Buffering Events
          </span>
        </div>
        <span className="font-mono-num">{valid.length} samples</span>
      </div>
    </div>
  );
}

export function NetworkMonitorPage({
  monitor,
  slots,
  runtimeStates,
  activePlayerLimit,
  protectionPausedIds,
  onActiveLimitChange,
  onUpdateSlot,
  onPauseInactivePlayers,
  onResumeProtectedPlayers,
  onToggleSlotUnloaded,
  onOpenStudio,
}: NetworkMonitorPageProps) {
  const {
    config,
    updateConfig,
    resetConfig,
    sysResources,
    speedTestResult,
    speedTestProgress,
    speedTestError,
    isTesting,
    startSpeedTest,
    cancelSpeedTest,
    latestPingMs,
    recentJitterMs,
    recentProbeLossPercent,
    connectionInterruptions,
    history,
    clearHistory,
    health,
    manualOverride,
    setManualOverride,
  } = monitor;

  const runtimeBySlot = useMemo(() => {
    const map = new Map<string, PlayerRuntimeState>();
    for (const r of runtimeStates) map.set(r.slotId, r);
    return map;
  }, [runtimeStates]);

  const qualitySummary = useMemo(() => {
    const activeQualities = runtimeStates
      .filter((r) => r.status === 'playing' || r.status === 'buffering' || r.status === 'ready')
      .map((r) => r.playbackQuality)
      .filter((q): q is string => Boolean(q && q !== 'unknown'));

    if (activeQualities.length === 0) {
      return config.preferredQuality === 'auto'
        ? 'Auto (Adaptive)'
        : `Pref: ${formatYouTubeQualityLabel(config.preferredQuality)}`;
    }
    const counts = new Map<string, number>();
    for (const q of activeQualities) {
      counts.set(q, (counts.get(q) || 0) + 1);
    }
    const top = Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0];
    return top ? formatYouTubeQualityLabel(top) : 'Auto (Adaptive)';
  }, [runtimeStates, config.preferredQuality]);

  const protectedCount = Object.keys(protectionPausedIds).length;

  const displayedDownload =
    speedTestResult?.downloadMbps !== null && speedTestResult?.downloadMbps !== undefined
      ? `${speedTestResult.downloadMbps.toFixed(1)} Mbps`
      : sysResources.downlinkMbps !== null
        ? `~${sysResources.downlinkMbps.toFixed(1)} Mbps`
        : 'Not tested';

  const downloadSublabel =
    speedTestResult?.downloadMbps !== null && speedTestResult?.downloadMbps !== undefined
      ? `Measured ${formatTimeShort(speedTestResult.timestamp)}`
      : sysResources.downlinkMbps !== null
        ? 'Browser Network API estimate'
        : 'Click Start Network Test';

  const displayedUpload =
    speedTestResult?.uploadMbps !== null && speedTestResult?.uploadMbps !== undefined
      ? `${speedTestResult.uploadMbps.toFixed(1)} Mbps`
      : 'Not tested';

  const displayedLatency =
    latestPingMs !== null
      ? `${Math.round(latestPingMs)} ms`
      : speedTestResult?.latencyMs !== null && speedTestResult?.latencyMs !== undefined
        ? `${Math.round(speedTestResult.latencyMs)} ms`
        : '—';

  const displayedJitter =
    recentJitterMs !== null
      ? `${recentJitterMs.toFixed(1)} ms`
      : speedTestResult?.jitterMs !== null && speedTestResult?.jitterMs !== undefined
        ? `${speedTestResult.jitterMs.toFixed(1)} ms`
        : '—';

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Network &amp; Bandwidth Monitor</h1>
          <p className="text-xs text-slate-400 mt-1">
            Monitor connection throughput, player buffering health, YouTube quality levels, and automatic congestion protection.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Automatic Network Protection Quick Toggle */}
          <button
            type="button"
            onClick={() => updateConfig({ protectionEnabled: !config.protectionEnabled })}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
              config.protectionEnabled
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : 'bg-[#0B1328] border-[#1E2E52] text-slate-300 hover:border-[#2C4275]'
            }`}
          >
            {config.protectionEnabled ? (
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
            ) : (
              <ShieldOff className="w-4 h-4 text-slate-400" />
            )}
            Auto Protection: {config.protectionEnabled ? 'On' : 'Off'}
          </button>

          {config.protectionEnabled && (
            <button
              type="button"
              onClick={() => setManualOverride(!manualOverride)}
              className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                manualOverride
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#0B1328] border-[#1E2E52] text-slate-300 hover:text-white'
              }`}
              title="Manual override prevents automatic player pausing/unloading while keeping monitoring active"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              {manualOverride ? 'Override Active (Restore Auto)' : 'Manual Override'}
            </button>
          )}

          {isTesting ? (
            <button
              type="button"
              onClick={cancelSpeedTest}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              Cancel Test
            </button>
          ) : (
            <button
              type="button"
              onClick={startSpeedTest}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Gauge className="w-4 h-4" />
              Start Network Test
            </button>
          )}
        </div>
      </div>

      {/* Live Speed Test Progress Bar */}
      {(isTesting || speedTestError || speedTestProgress.phase === 'complete') && (
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-white font-medium">
              <RefreshCw className={`w-3.5 h-3.5 text-cyan-400 ${isTesting ? 'animate-spin' : ''}`} />
              <span>{speedTestProgress.message}</span>
            </div>
            <span className="font-mono-num text-cyan-300">{speedTestProgress.percent}%</span>
          </div>
          <svg
            viewBox="0 0 100 4"
            preserveAspectRatio="none"
            className="w-full h-1.5 rounded-full overflow-hidden bg-[#070D1D]"
            aria-label="Network speed test progress"
          >
            <rect
              x="0"
              y="0"
              width={Math.max(0, Math.min(100, speedTestProgress.percent))}
              height="4"
              fill={speedTestError ? '#EF4444' : '#38BDF8'}
            />
          </svg>
          {speedTestError && (
            <div className="text-xs text-red-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>{speedTestError}</span>
            </div>
          )}
        </div>
      )}

      {/* Active Congestion / Offline Warning Banner */}
      {health.congestionDetected && (
        <div
          className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
            health.stabilityStatus === 'disconnected' || health.stabilityStatus === 'congested'
              ? 'bg-red-500/10 border-red-500/35 text-red-200'
              : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold">
              {health.stabilityStatus === 'disconnected' ? (
                <WifiOff className="w-4 h-4 text-red-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span>{health.stabilityLabel} Detected</span>
            </div>
            <p className="text-xs opacity-90">{health.congestionReasons.join(' ')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onPauseInactivePlayers()}
              className="px-3 py-1.5 rounded-lg bg-[#0B1328] hover:bg-[#132040] border border-[#24396B] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
              Pause/Unload Inactive
            </button>
            <button
              type="button"
              onClick={onOpenStudio}
              className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Tv2 className="w-3.5 h-3.5" />
              Open Studio
            </button>
          </div>
        </div>
      )}

      {/* 10 Core Dashboard Metrics */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#162340]">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">Live Network &amp; Stream Telemetry</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>
              Status:{' '}
              <strong
                className={
                  health.stabilityStatus === 'stable'
                    ? 'text-emerald-400'
                    : health.stabilityStatus === 'fair'
                      ? 'text-amber-400'
                      : 'text-red-400'
                }
              >
                {health.stabilityLabel}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {sysResources.effectiveType !== 'unknown'
                ? `Link: ${sysResources.effectiveType.toUpperCase()}`
                : 'Link: Standard Browser Connection'}
            </span>
            {sysResources.saveData && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300">Data Saver On</span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <ArrowDownToLine className="w-3.5 h-3.5 text-cyan-400" />
              <span>Download Speed</span>
            </div>
            <div className="text-lg font-bold text-white font-mono-num">{displayedDownload}</div>
            <div className="text-[11px] text-slate-500">{downloadSublabel}</div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <ArrowUpFromLine className="w-3.5 h-3.5 text-blue-400" />
              <span>Upload Speed</span>
            </div>
            <div className="text-lg font-bold text-white font-mono-num">{displayedUpload}</div>
            <div className="text-[11px] text-slate-500">
              {speedTestResult ? 'Measured HTTP upload' : 'Run test to measure'}
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Wifi className="w-3.5 h-3.5 text-emerald-400" />
              <span>Latency / Jitter</span>
            </div>
            <div className="text-lg font-bold text-white font-mono-num">
              {displayedLatency}{' '}
              <span className="text-xs font-normal text-slate-400">/ {displayedJitter}</span>
            </div>
            <div className="text-[11px] text-slate-500">Server HTTP round-trip</div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
              <span>Probe Loss / Drops</span>
            </div>
            <div className="text-lg font-bold text-white font-mono-num">
              {recentProbeLossPercent.toFixed(1)}%{' '}
              <span className="text-xs font-normal text-slate-400">/ {connectionInterruptions}</span>
            </div>
            <div className="text-[11px] text-slate-500">HTTP probe loss (non-ICMP)</div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs text-slate-400">
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
              <span>Active / Buffering</span>
            </div>
            <div className="text-lg font-bold text-white font-mono-num">
              {health.activePlayersCount}{' '}
              <span className="text-xs font-normal text-slate-400">
                / {health.bufferingPlayersCount} buf
              </span>
            </div>
            <div className="text-[11px] text-slate-500">
              {health.totalBufferingIncidents} total buffering incident(s)
            </div>
          </div>
        </div>

        {/* Bandwidth Usage & Shared-Network Headroom Bar */}
        <div className="pt-3 border-t border-[#162340] grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
          <div className="md:col-span-2 space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300 font-medium">
                Estimated Stream Demand vs. Shared Headroom
              </span>
              <span className="font-mono-num text-slate-300">
                ~{health.estimatedUsageMbps.toFixed(1)} Mbps used
                {health.availableCapacityMbps !== null
                  ? ` · ${health.availableCapacityMbps.toFixed(1)} Mbps usable (after ${config.sharedNetworkReservePercent}% shared reserve)`
                  : ' · Run speed test for capacity estimate'}
              </span>
            </div>
            <svg
              viewBox="0 0 100 4"
              preserveAspectRatio="none"
              className="w-full h-2 rounded-full overflow-hidden bg-[#070D1D]"
              aria-label="Estimated bandwidth usage vs available headroom"
            >
              <rect
                x="0"
                y="0"
                width={Math.max(2, Math.min(100, health.usagePercentOfAvailable ?? 0))}
                height="4"
                fill={
                  (health.usagePercentOfAvailable ?? 0) >= 95
                    ? '#EF4444'
                    : (health.usagePercentOfAvailable ?? 0) >= 70
                      ? '#F59E0B'
                      : '#3B82F6'
                }
              />
            </svg>
          </div>

          <div className="text-xs space-y-0.5 md:text-right">
            <div className="text-slate-400">Observed Playback Quality</div>
            <div className="text-sm font-semibold text-cyan-300 font-mono-num">{qualitySummary}</div>
          </div>
        </div>

        <p className="text-[11px] text-slate-500 leading-relaxed">
          {speedTestResult?.methodologyNote ||
            'Measurements reflect browser-observed throughput and HTTP round-trip latency against the ViewSync server while sharing bandwidth with other apps and devices. Speed tests do not guarantee a fixed number of simultaneous YouTube streams.'}
        </p>
      </div>

      {/* Historical Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Latency &amp; Jitter History</h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={clearHistory}
                className="text-[11px] text-slate-400 hover:text-white inline-flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>
          <LatencyJitterChart samples={history} />
        </section>

        <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">
              Bandwidth Usage &amp; Buffering History
            </h2>
            <span className="text-[11px] text-slate-400 font-mono-num">
              Every {config.monitoringIntervalSec}s
            </span>
          </div>
          <BandwidthAndBufferingChart samples={history} />
        </section>
      </div>

      {/* Root-Cause Separation & Stability Recommendations */}
      <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#162340]">
          <h2 className="text-sm font-semibold text-white">
            Root-Cause Diagnostics &amp; Stability Recommendations
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {protectedCount > 0 && (
              <button
                type="button"
                onClick={onResumeProtectedPlayers}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                Resume Protected ({protectedCount})
              </button>
            )}
            <button
              type="button"
              onClick={() => onPauseInactivePlayers()}
              disabled={slots.length === 0}
              className="px-3 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
            >
              <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
              Pause / Unload Inactive Players
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            { key: 'network', icon: Wifi, diag: health.diagnostics.network },
            { key: 'memory', icon: Cpu, diag: health.diagnostics.memory },
            { key: 'youtube', icon: Youtube, diag: health.diagnostics.youtube },
          ].map(({ key, icon: Icon, diag }) => (
            <div key={key} className="p-4 rounded-xl bg-[#070D1D] border border-[#162340] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Icon className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>{diag.title}</span>
                </div>
                <span
                  className={`text-[11px] font-medium inline-flex items-center gap-1 ${
                    diag.severity === 'ok'
                      ? 'text-emerald-400'
                      : diag.severity === 'warning'
                        ? 'text-amber-400'
                        : 'text-red-400'
                  }`}
                >
                  {diag.severity === 'ok' ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  {diag.severity === 'ok'
                    ? 'Healthy'
                    : diag.severity === 'warning'
                      ? 'Watch'
                      : 'Constrained'}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{diag.summary}</p>
            </div>
          ))}
        </div>

        <div className="pt-2 space-y-1.5">
          <div className="text-xs font-medium text-slate-300">Recommended Actions:</div>
          <ul className="space-y-1 text-xs text-slate-400 list-disc list-inside">
            {health.recommendations.map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ul>
        </div>
      </section>

      {/* Active Players Video Quality & Health Table */}
      <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#162340]">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Player Quality &amp; Buffering Inspector ({slots.length} slot{slots.length === 1 ? '' : 's'})
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Inspect current YouTube playback quality, available quality tiers, and buffering health. YouTube manages adaptive bitrate automatically and may not honor fixed resolution requests.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenStudio}
            className="px-3 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
          >
            <Tv2 className="w-3.5 h-3.5" />
            Go to Multi-View Studio
          </button>
        </div>

        {slots.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No video slots loaded in Multi-View Studio yet. Add videos from your library to inspect per-player quality and buffering.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#162340] text-slate-400">
                  <th className="py-2.5 pr-3 font-medium">Player</th>
                  <th className="py-2.5 px-3 font-medium">Health</th>
                  <th className="py-2.5 px-3 font-medium">Current Quality</th>
                  <th className="py-2.5 px-3 font-medium">Available Levels</th>
                  <th className="py-2.5 px-3 font-medium">Select Quality</th>
                  <th className="py-2.5 px-3 font-medium text-right">Buffer / Incidents</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#131F3B]">
                {slots.slice(0, 50).map((slot, idx) => {
                  const rt = runtimeBySlot.get(slot.slotId);
                  const isProtected = Boolean(protectionPausedIds[slot.slotId]);
                  const avail = (rt?.availableQualities || []).filter((q) => q !== 'auto');
                  const choices =
                    avail.length > 0
                      ? avail
                      : ['hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];
                  const selected = slot.preferredQuality || config.preferredQuality || 'auto';
                  const isUnloaded = rt?.status === 'unloaded' || isProtected;

                  return (
                    <tr key={slot.slotId} className="hover:bg-[#0E1833]/60">
                      <td className="py-2.5 pr-3 max-w-[240px]">
                        <div className="font-medium text-white truncate">
                          #{idx + 1} · {slot.title}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-num">
                          {slot.resumeAt ? `Resume ${formatSeconds(slot.resumeAt)}` : slot.youtubeId}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`font-medium ${
                            rt?.stalled || rt?.status === 'error'
                              ? 'text-red-400'
                              : rt?.status === 'buffering'
                                ? 'text-amber-400'
                                : rt?.status === 'playing'
                                  ? 'text-emerald-400'
                                  : isProtected
                                    ? 'text-amber-300'
                                    : 'text-slate-300'
                          }`}
                        >
                          {isProtected
                            ? 'Protected (Paused)'
                            : rt?.stalled
                              ? 'Stalled'
                              : rt?.status === 'buffering'
                                ? 'Buffering'
                                : rt?.status === 'error'
                                  ? rt.errorCategory === 'youtube_restriction'
                                    ? 'YT Restricted'
                                    : 'Error'
                                  : rt?.status || 'Queued'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-cyan-300 whitespace-nowrap">
                        {rt?.playbackQuality
                          ? formatYouTubeQualityLabel(rt.playbackQuality)
                          : 'Auto / Unreported'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-400 max-w-[200px] truncate">
                        {avail.length > 0
                          ? avail.map((q) => formatYouTubeQualityLabel(q).split(' ')[0]).join(', ')
                          : 'Reported once active'}
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          value={selected}
                          onChange={(e) =>
                            onUpdateSlot(slot.slotId, { preferredQuality: e.target.value })
                          }
                          aria-label={`Select quality for slot ${idx + 1}`}
                          className="h-7 px-2 rounded-lg bg-[#070D1D] border border-[#1E2E52] text-xs font-mono-num text-slate-200"
                        >
                          <option value="auto">Auto</option>
                          {choices.map((q) => (
                            <option key={q} value={q}>
                              {formatYouTubeQualityLabel(q)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-slate-300 whitespace-nowrap">
                        {rt?.loadedFraction !== undefined
                          ? `${Math.round(rt.loadedFraction * 100)}%`
                          : '—'}{' '}
                        · {rt?.bufferingCount || 0}x
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {rt?.errorCategory === 'youtube_restriction' ? (
                            <a
                              href={slot.url}
                              target="_blank"
                              rel="noreferrer"
                              className="px-2.5 py-1 rounded-lg bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-cyan-300 inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              YouTube
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onToggleSlotUnloaded(slot.slotId, !isUnloaded)}
                              className="px-2.5 py-1 rounded-lg bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-slate-200"
                            >
                              {isUnloaded ? 'Resume' : 'Unload'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {slots.length > 50 && (
              <p className="text-[11px] text-slate-500 pt-2">
                Showing first 50 of {slots.length} workspace slots.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Network Configuration */}
      <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#162340]">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Network &amp; Protection Configuration</h2>
          </div>
          <button
            type="button"
            onClick={resetConfig}
            className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">
              Preferred Playback Quality (Where Supported)
            </label>
            <select
              value={config.preferredQuality}
              onChange={(e) => updateConfig({ preferredQuality: e.target.value })}
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
            >
              {YOUTUBE_QUALITY_PRESETS.map((q) => (
                <option key={q.value} value={q.value}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Buffering Warning Threshold</label>
            <select
              value={config.bufferingWarningThreshold}
              onChange={(e) =>
                updateConfig({ bufferingWarningThreshold: Number(e.target.value) })
              }
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
            >
              {[1, 2, 3, 4, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n} buffering player{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Network Monitoring Interval</label>
            <select
              value={config.monitoringIntervalSec}
              onChange={(e) => updateConfig({ monitoringIntervalSec: Number(e.target.value) })}
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
            >
              <option value={5}>Every 5 seconds</option>
              <option value={10}>Every 10 seconds</option>
              <option value={15}>Every 15 seconds</option>
              <option value={30}>Every 30 seconds</option>
              <option value={60}>Every 60 seconds</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Maximum Active Player Limit</label>
            <select
              value={activePlayerLimit}
              onChange={(e) => onActiveLimitChange(Number(e.target.value))}
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
            >
              {[1, 2, 4, 6, 9, 12, 16, 25, 50, 100, 150, 200, 250].map((n) => (
                <option key={n} value={n}>
                  {n} active player{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              Shared Network Reserve ({config.sharedNetworkReservePercent}%)
            </label>
            <select
              value={config.sharedNetworkReservePercent}
              onChange={(e) =>
                updateConfig({ sharedNetworkReservePercent: Number(e.target.value) })
              }
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
            >
              <option value={15}>15% (Dedicated connection)</option>
              <option value={25}>25% (Standard shared Wi-Fi)</option>
              <option value={40}>40% (Busy shared network)</option>
              <option value={50}>50% (Heavy multi-device home)</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 text-xs">
          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#070D1D] border border-[#162340] cursor-pointer">
            <input
              type="checkbox"
              checked={config.protectionEnabled}
              onChange={(e) => updateConfig({ protectionEnabled: e.target.checked })}
              className="mt-0.5 rounded border-slate-600 bg-[#0B1328] text-blue-600"
            />
            <div>
              <div className="font-medium text-white">Enable Automatic Network Protection</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Monitors congestion continuously, prevents unnecessary initialization, and pauses/unloads inactive players while preserving your workspace.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#070D1D] border border-[#162340] cursor-pointer">
            <input
              type="checkbox"
              checked={config.autoRecoverOnHealthy}
              onChange={(e) => updateConfig({ autoRecoverOnHealthy: e.target.checked })}
              className="mt-0.5 rounded border-slate-600 bg-[#0B1328] text-blue-600"
            />
            <div>
              <div className="font-medium text-white">
                Automatic Recovery When Network Stabilizes
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Only resumes players that were paused/unloaded by Network Protection once conditions recover. Never simulates viewer activity.
              </div>
            </div>
          </label>
        </div>
      </section>
    </div>
  );
}
