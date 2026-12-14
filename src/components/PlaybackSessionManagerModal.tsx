import {
  Activity,
  FolderOpen,
  Layers,
  PauseCircle,
  Play,
  PowerOff,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import type { NetworkMonitorController } from '../lib/useNetworkMonitor.ts';
import type { PlayerRuntimeState, SavedWorkspace, WorkspaceSlot } from '../types/viewsync.ts';

interface PlaybackSessionManagerModalProps {
  open: boolean;
  onClose: () => void;
  slots: WorkspaceSlot[];
  workspaces: SavedWorkspace[];
  runtimeStates: PlayerRuntimeState[];
  activePlayerLimit: number;
  protectionPausedIds: Record<string, string>;
  monitor: NetworkMonitorController;
  onOpenNetworkMonitor: () => void;
  onPauseInactivePlayers: () => number;
  onResumeProtectedPlayers: () => void;
  onEndSession: (clearSlots: boolean) => void;
  onLoadWorkspace: (workspace: SavedWorkspace) => void;
  onSaveWorkspace: (name: string) => Promise<void>;
}

export function PlaybackSessionManagerModal({
  open,
  onClose,
  slots,
  workspaces,
  runtimeStates,
  activePlayerLimit,
  protectionPausedIds,
  monitor,
  onOpenNetworkMonitor,
  onPauseInactivePlayers,
  onResumeProtectedPlayers,
  onEndSession,
  onLoadWorkspace,
  onSaveWorkspace,
}: PlaybackSessionManagerModalProps) {
  if (!open) return null;

  const { config, updateConfig, health, latestPingMs, manualOverride, setManualOverride } =
    monitor;
  const protectedCount = Object.keys(protectionPausedIds).length;
  const pausedOrIdleCount = runtimeStates.filter(
    (s) => s.status === 'paused' || s.status === 'ready',
  ).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#162340] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Layers className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-bold text-white">Playback Session Manager</h2>
              <p className="text-[11px] text-slate-400">
                Manage active Multi-View streams, saved workspaces, and network protection.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
            aria-label="Close Session Manager"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[80vh] overflow-y-auto">
          {/* Session Overview Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Session Slots</div>
              <div className="text-base font-bold text-white font-mono-num mt-0.5">
                {slots.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Active / Limit</div>
              <div className="text-base font-bold text-cyan-300 font-mono-num mt-0.5">
                {health.activePlayersCount} / {activePlayerLimit}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Buffering / Stalled</div>
              <div
                className={`text-base font-bold font-mono-num mt-0.5 ${
                  health.bufferingPlayersCount > 0 || health.stalledPlayersCount > 0
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                }`}
              >
                {health.bufferingPlayersCount} / {health.stalledPlayersCount}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Protected / Paused</div>
              <div className="text-base font-bold text-slate-200 font-mono-num mt-0.5">
                {protectedCount}
              </div>
            </div>
          </div>

          {/* Network Manager Access Strip */}
          <div className="p-4 rounded-xl bg-[#070D1D] border border-[#1B2A4A] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-white">
                <Wifi className="w-4 h-4 text-cyan-400" />
                <span>Network &amp; Bandwidth Health</span>
              </div>
              <span
                className={`text-xs font-medium ${
                  health.stabilityStatus === 'stable'
                    ? 'text-emerald-400'
                    : health.stabilityStatus === 'fair'
                      ? 'text-amber-400'
                      : 'text-red-400'
                }`}
              >
                {health.stabilityLabel}
                {latestPingMs !== null ? ` · ${Math.round(latestPingMs)} ms` : ''}
              </span>
            </div>

            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-2 font-mono-num">
              <span>Est. Stream Demand: ~{health.estimatedUsageMbps.toFixed(1)} Mbps</span>
              <span>·</span>
              <span>
                {health.availableCapacityMbps !== null
                  ? `Usable Headroom: ${health.availableCapacityMbps.toFixed(1)} Mbps`
                  : 'Run speed test in Network Manager'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenNetworkMonitor();
                }}
                className="px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Activity className="w-3.5 h-3.5" />
                Open Network Manager
              </button>

              <button
                type="button"
                onClick={() => updateConfig({ protectionEnabled: !config.protectionEnabled })}
                className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                  config.protectionEnabled
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-[#0B1328] border-[#1E2E52] text-slate-300'
                }`}
              >
                {config.protectionEnabled ? (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <ShieldOff className="w-3.5 h-3.5 text-slate-400" />
                )}
                Auto Protection: {config.protectionEnabled ? 'On' : 'Off'}
              </button>

              {config.protectionEnabled && (
                <button
                  type="button"
                  onClick={() => setManualOverride(!manualOverride)}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                    manualOverride
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#0B1328] border-[#1E2E52] text-slate-300'
                  }`}
                >
                  <ShieldAlert className="w-3.5 h-3.5" />
                  {manualOverride ? 'Override On' : 'Manual Override'}
                </button>
              )}
            </div>
          </div>

          {/* Session Cleanup & Playback Controls */}
          <div className="space-y-2.5">
            <div className="text-xs font-semibold text-white">Session Actions</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onPauseInactivePlayers()}
                disabled={slots.length === 0 || pausedOrIdleCount === 0}
                className="px-3.5 py-2 rounded-lg bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-amber-300 inline-flex items-center gap-1.5"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Unload Inactive Players ({pausedOrIdleCount})
              </button>

              {protectedCount > 0 && (
                <button
                  type="button"
                  onClick={onResumeProtectedPlayers}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-xs font-medium text-emerald-300 inline-flex items-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  Resume Protected ({protectedCount})
                </button>
              )}

              <button
                type="button"
                onClick={() => onEndSession(false)}
                disabled={slots.length === 0}
                className="px-3.5 py-2 rounded-lg bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
              >
                <PowerOff className="w-3.5 h-3.5 text-red-400" />
                Unload All Players (Keep Slots)
              </button>

              <button
                type="button"
                onClick={() => onEndSession(true)}
                disabled={slots.length === 0}
                className="px-3.5 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 disabled:opacity-40 border border-red-500/30 text-xs font-medium text-red-300 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Session
              </button>
            </div>
          </div>

          {/* Saved Workspaces Quick Access */}
          <div className="space-y-2.5 pt-2 border-t border-[#162340]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-cyan-400" />
                Saved Workspaces ({workspaces.length})
              </span>
              {slots.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const label = `Session ${new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`;
                    await onSaveWorkspace(label);
                  }}
                  className="text-xs text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" />
                  Quick Save Current
                </button>
              )}
            </div>

            {workspaces.length === 0 ? (
              <p className="text-xs text-slate-400">
                No saved workspaces yet. Save a Multi-View layout to quickly restore it anytime.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => {
                      onLoadWorkspace(ws);
                      onClose();
                    }}
                    className="p-3 rounded-xl bg-[#070D1D] hover:bg-[#132040] border border-[#162340] hover:border-blue-500/40 text-left flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">{ws.name}</div>
                      <div className="text-[11px] text-slate-400 font-mono-num">
                        {ws.slots.length} video(s) · {ws.layout} grid
                      </div>
                    </div>
                    <span className="text-[11px] text-cyan-300 font-medium shrink-0">Load</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
