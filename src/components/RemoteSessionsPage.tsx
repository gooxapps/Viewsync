import { useEffect, useState } from 'react';
import {
  Activity,
  History,
  MonitorPlay,
  PowerOff,
  RefreshCw,
  Square,
} from 'lucide-react';
import type {
  CloudOperationRecord,
  CloudProviderPublic,
  CloudSessionRecord,
} from '../types/viewsync.ts';
import {
  formatDurationCompact,
  formatMiB,
  terminateRemoteDesktopSession,
} from '../lib/cloudApi.ts';

interface RemoteSessionsPageProps {
  provider: CloudProviderPublic | null;
  sessions: CloudSessionRecord[];
  operations: CloudOperationRecord[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onReconnectSession: (session: CloudSessionRecord) => void;
  onOpenCloudManager: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function RemoteSessionsPage({
  provider,
  sessions,
  operations,
  loading,
  onRefresh,
  onReconnectSession,
  onOpenCloudManager,
  onNotify,
}: RemoteSessionsPageProps) {
  const [busySessionIds, setBusySessionIds] = useState<Set<string>>(new Set());
  const [, setTick] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => window.clearInterval(id);
  }, []);

  const handleTerminate = async (session: CloudSessionRecord, stopMachine: boolean) => {
    if (busySessionIds.has(session.id)) return;
    setBusySessionIds((prev) => new Set(prev).add(session.id));
    try {
      await terminateRemoteDesktopSession(session.id, { stopMachine });
      await onRefresh();
      onNotify(
        'info',
        stopMachine
          ? `Session ${session.id} terminated and machine stopped.`
          : `Session ${session.id} closed.`,
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to terminate session.');
    } finally {
      setBusySessionIds((prev) => {
        const next = new Set(prev);
        next.delete(session.id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Remote Browser Sessions</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Track active &amp; historical cloud Chromium desktop sessions, cloud VM allocations, and
            live session spend
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="h-9 px-3.5 rounded-xl bg-[#0B1328] hover:bg-[#132042] border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onOpenCloudManager}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            Cloud Manager
          </button>
        </div>
      </div>

      {/* Sessions Table */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162340] flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Activity className="w-4 h-4 text-cyan-400" />
            Session Registry ({sessions.length})
          </div>
          {provider && (
            <span className="text-[11px] text-slate-400 font-mono-num">
              Provider: {provider.orgName || provider.label}
            </span>
          )}
        </div>

        {sessions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            No remote desktop browser sessions recorded yet. Open a cloud machine from Cloud Manager
            to start a remote Chromium session.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#162340] text-[11px] uppercase tracking-wider text-slate-400 bg-[#080E20]">
                  <th className="py-2.5 px-4">Session ID &amp; Machine</th>
                  <th className="py-2.5 px-3">Machine Status</th>
                  <th className="py-2.5 px-3">Browser / Link</th>
                  <th className="py-2.5 px-3">Start &amp; Duration</th>
                  <th className="py-2.5 px-3">Cloud Allocation</th>
                  <th className="py-2.5 px-3">Est. Cost</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#14203B] text-xs">
                {sessions.map((s) => {
                  const busy = busySessionIds.has(s.id);
                  const isClosed = s.connectionStatus === 'closed';
                  const elapsedHours = Math.max(
                    0,
                    ((s.endedAt ? new Date(s.endedAt).getTime() : Date.now()) -
                      new Date(s.startedAt).getTime()) /
                      3_600_000,
                  );
                  const liveCost = Math.max(
                    s.estimatedCostUsd,
                    Number((elapsedHours * s.hourlyCostUsd).toFixed(4)),
                  );

                  return (
                    <tr key={s.id} className="hover:bg-[#0E1833]/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{s.machineName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">{s.id}</div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="text-slate-200 capitalize">{s.machineState}</div>
                        <div className="text-[11px] text-slate-400 capitalize">
                          Stream: {s.connectionStatus}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <div className="text-cyan-300 font-mono text-[11px]">
                          {s.browserStatus}
                        </div>
                        {s.startUrl && (
                          <div className="text-[11px] text-slate-400 truncate max-w-[180px]">
                            {s.startUrl}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-3 font-mono-num">
                        <div className="text-slate-200">
                          {new Date(s.startedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {formatDurationCompact(s.startedAt, s.endedAt)}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono-num text-slate-200">
                        {s.vcpus} vCPU · {formatMiB(s.memMiB)}
                      </td>

                      <td className="py-3 px-3 font-mono-num text-emerald-300">
                        ${liveCost.toFixed(4)}
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onReconnectSession(s)}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            Reconnect
                          </button>

                          {!isClosed && (
                            <>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleTerminate(s, false)}
                                className="px-2 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-200 text-[11px] inline-flex items-center gap-1"
                                title="Close session only"
                              >
                                <Square className="w-3 h-3" />
                                Close
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleTerminate(s, true)}
                                className="px-2 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 text-[11px] inline-flex items-center gap-1"
                                title="Terminate session and stop cloud machine"
                              >
                                <PowerOff className="w-3 h-3" />
                                Terminate &amp; Stop
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cloud Operations Audit Trail */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162340] flex items-center gap-2 text-sm font-semibold text-white">
          <History className="w-4 h-4 text-slate-400" />
          Recent Cloud Operations ({operations.length})
        </div>
        {operations.length === 0 ? (
          <div className="p-5 text-xs text-slate-400">No cloud machine operations logged yet.</div>
        ) : (
          <div className="divide-y divide-[#14203B] max-h-72 overflow-y-auto text-xs">
            {operations.map((op) => (
              <div key={op.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono text-white">{op.operationType}</span>
                  {op.machineId && (
                    <span className="text-slate-400 font-mono ml-2">({op.machineId})</span>
                  )}
                  {op.errorMessage && (
                    <div className="text-[11px] text-red-300 mt-0.5">{op.errorMessage}</div>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono-num text-[11px]">
                  <span
                    className={
                      op.status === 'succeeded'
                        ? 'text-emerald-300'
                        : op.status === 'failed'
                          ? 'text-red-300'
                          : 'text-cyan-300'
                    }
                  >
                    {op.status}
                  </span>
                  <span className="text-slate-500">
                    {new Date(op.createdAt).toLocaleString()}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
