import { useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  Cloud,
  Cpu,
  ExternalLink,
  HardDrive,
  MonitorPlay,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CloudCostHistoryEntry,
  CloudMachineDetailsResponse,
  CloudMachineRecord,
  CloudProviderPublic,
  CloudSnapshotInfo,
  CloudTemplateInfo,
  CloudUserSettings,
  CreateCloudMachinePayload,
} from '../types/viewsync.ts';
import {
  createCloudMachine,
  createCloudMachineSnapshot,
  fetchCloudMachineDetails,
  formatBytesCompact,
  formatMiB,
  resizeCloudMachine,
  restoreCloudMachineSnapshot,
  runCloudMachineAction,
} from '../lib/cloudApi.ts';
import { CreateMachineModal } from './CreateMachineModal.tsx';

interface CloudManagerPageProps {
  provider: CloudProviderPublic | null;
  machines: CloudMachineRecord[];
  templates: CloudTemplateInfo[];
  snapshots: CloudSnapshotInfo[];
  costHistory: CloudCostHistoryEntry[];
  settings: CloudUserSettings;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenRemoteDesktop: (machineId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

const STATE_STYLES: Record<string, string> = {
  running: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30',
  starting: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30',
  creating: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30',
  resuming: 'text-cyan-300 bg-cyan-500/10 border-cyan-500/30',
  suspended: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  suspending: 'text-amber-300 bg-amber-500/10 border-amber-500/30',
  stopped: 'text-slate-300 bg-slate-500/10 border-slate-500/30',
  stopping: 'text-slate-300 bg-slate-500/10 border-slate-500/30',
  error: 'text-red-300 bg-red-500/10 border-red-500/30',
};

export function CloudManagerPage({
  provider,
  machines,
  templates,
  snapshots,
  costHistory,
  settings,
  loading,
  onRefresh,
  onOpenSettings,
  onOpenRemoteDesktop,
  onNotify,
}: CloudManagerPageProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [busyMachineOps, setBusyMachineOps] = useState<Record<string, string>>({});
  const [detailsModal, setDetailsModal] = useState<CloudMachineDetailsResponse | null>(null);
  const [loadingDetailsId, setLoadingDetailsId] = useState<string | null>(null);
  const [resizeTarget, setResizeTarget] = useState<CloudMachineRecord | null>(null);
  const [resizeVcpus, setResizeVcpus] = useState(2);
  const [resizeMemMiB, setResizeMemMiB] = useState(4096);
  const [resizeDiskGiB, setResizeDiskGiB] = useState(20);
  const [snapshotTarget, setSnapshotTarget] = useState<CloudMachineRecord | null>(null);
  const [snapshotName, setSnapshotName] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<CloudMachineRecord | null>(null);
  const [restoreSnapshotId, setRestoreSnapshotId] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<CloudMachineRecord | null>(null);

  const summary = useMemo(() => {
    let running = 0;
    let paused = 0;
    let stopped = 0;
    let starting = 0;
    let totalVcpus = 0;
    let totalMemMiB = 0;
    let totalDiskGiB = 0;

    for (const m of machines) {
      totalVcpus += m.vcpus;
      totalMemMiB += m.memMiB;
      totalDiskGiB += m.diskGiB;
      if (m.state === 'running') running += 1;
      else if (m.state === 'suspended' || m.state === 'suspending') paused += 1;
      else if (m.state === 'starting' || m.state === 'creating' || m.state === 'resuming')
        starting += 1;
      else stopped += 1;
    }

    return {
      total: machines.length,
      running,
      paused,
      stopped,
      starting,
      totalVcpus,
      totalMemMiB,
      totalDiskGiB,
    };
  }, [machines]);

  const handleLifecycle = async (
    machine: CloudMachineRecord,
    action: 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'delete',
  ) => {
    if (busyMachineOps[machine.externalId]) return;
    setBusyMachineOps((prev) => ({ ...prev, [machine.externalId]: action }));
    try {
      await runCloudMachineAction(machine.externalId, action, {
        discardMemory: action === 'stop' && machine.state === 'suspended',
      });
      await onRefresh();
      onNotify('success', `Machine "${machine.name}" ${action} completed.`);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : `Failed to ${action} machine "${machine.name}".`,
      );
    } finally {
      setBusyMachineOps((prev) => {
        const next = { ...prev };
        delete next[machine.externalId];
        return next;
      });
    }
  };

  const handleOpenDetails = async (machine: CloudMachineRecord) => {
    setLoadingDetailsId(machine.externalId);
    try {
      const res = await fetchCloudMachineDetails(machine.externalId);
      setDetailsModal(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to fetch machine logs & metrics.');
    } finally {
      setLoadingDetailsId(null);
    }
  };

  const handleCreate = async (payload: CreateCloudMachinePayload) => {
    const res = await createCloudMachine(payload);
    await onRefresh();
    onNotify('success', `Provisioned cloud machine "${res.machine.name}".`);
  };

  const handleResizeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resizeTarget) return;
    setBusyMachineOps((prev) => ({ ...prev, [resizeTarget.externalId]: 'resize' }));
    try {
      await resizeCloudMachine(resizeTarget.externalId, {
        vcpus: resizeVcpus,
        memMiB: resizeMemMiB,
        persistentDiskGiB: resizeDiskGiB,
      });
      setResizeTarget(null);
      await onRefresh();
      onNotify('success', 'Cloud machine resources updated.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to resize cloud machine.');
    } finally {
      setBusyMachineOps((prev) => {
        const next = { ...prev };
        delete next[resizeTarget.externalId];
        return next;
      });
    }
  };

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!snapshotTarget || !snapshotName.trim()) return;
    setBusyMachineOps((prev) => ({ ...prev, [snapshotTarget.externalId]: 'snapshot' }));
    try {
      await createCloudMachineSnapshot(
        snapshotTarget.externalId,
        snapshotName.trim(),
        'ViewSync Chromium desktop snapshot',
      );
      setSnapshotTarget(null);
      setSnapshotName('');
      await onRefresh();
      onNotify('success', 'Reusable cloud snapshot saved.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to create snapshot.');
    } finally {
      setBusyMachineOps((prev) => {
        const next = { ...prev };
        delete next[snapshotTarget.externalId];
        return next;
      });
    }
  };

  const handleRestoreSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restoreTarget || !restoreSnapshotId) return;
    setBusyMachineOps((prev) => ({ ...prev, [restoreTarget.externalId]: 'restore' }));
    try {
      await restoreCloudMachineSnapshot(restoreTarget.externalId, restoreSnapshotId);
      setRestoreTarget(null);
      await onRefresh();
      onNotify('success', `Restored snapshot onto "${restoreTarget.name}".`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to restore snapshot.');
    } finally {
      setBusyMachineOps((prev) => {
        const next = { ...prev };
        delete next[restoreTarget.externalId];
        return next;
      });
    }
  };

  if (!provider || provider.status === 'disconnected') {
    return (
      <div className="max-w-3xl bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <Cloud className="w-6 h-6 text-cyan-400" />
          <div>
            <h1 className="text-lg font-bold text-white">Cloud Infrastructure Manager</h1>
            <p className="text-xs text-slate-400">
              Connect InstaBox to provision and control private remote Linux desktop browsers.
            </p>
          </div>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          No InstaBox provider key is connected for this workspace. Connect your API key in{' '}
          <strong className="text-white">Settings → Cloud Infrastructure → InstaBox</strong> to view
          live account quotas, create machines, take snapshots, and stream private Chromium desktops.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            Connect InstaBox in Settings
          </button>
          <a
            href="https://dashboard.instabox.sh/"
            target="_blank"
            rel="noreferrer"
            className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300 inline-flex items-center gap-1.5"
          >
            InstaBox Dashboard
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    );
  }

  const usage = provider.usage;
  const spendCap = settings.monthlySpendLimitUsd;
  const spendAlert = spendCap > 0 && usage.costUSD >= spendCap * (settings.warningThresholdPct / 100);

  return (
    <div className="space-y-5 min-w-0">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-white">Cloud Infrastructure (InstaBox)</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Remote Linux Chromium environments managed securely through the ViewSync backend · Separate
            from your local computer RAM
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="h-9 px-3.5 rounded-xl bg-[#0B1328] hover:bg-[#132042] border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync InstaBox
          </button>

          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            Create Machine
          </button>
        </div>
      </div>

      {spendAlert && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>
            Cloud spend alert: Monthly expenditure is{' '}
            <strong className="font-mono-num">${usage.costUSD.toFixed(2)}</strong> against your{' '}
            <strong className="font-mono-num">${spendCap.toFixed(2)}</strong> ViewSync safeguard cap.
          </span>
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-amber-300 hover:underline shrink-0"
          >
            Adjust Budget
          </button>
        </div>
      )}

      {/* Single-Elevation Real-Data Infrastructure KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-6 gap-3">
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Total Machines</div>
          <div className="text-lg font-bold text-white font-mono-num mt-1">{summary.total}</div>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            {summary.starting > 0 ? `${summary.starting} starting` : `Limit ${provider.limits.maxMachines ?? '∞'}`}
          </div>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Running / Paused / Stopped</div>
          <div className="text-lg font-bold font-mono-num mt-1">
            <span className="text-emerald-300">{summary.running}</span>
            <span className="text-slate-600 mx-1">/</span>
            <span className="text-amber-300">{summary.paused}</span>
            <span className="text-slate-600 mx-1">/</span>
            <span className="text-slate-300">{summary.stopped}</span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            Max active: {provider.limits.maxRunning ?? '∞'}
          </div>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Cloud CPU / RAM</div>
          <div className="text-lg font-bold text-white font-mono-num mt-1">
            {summary.totalVcpus} vCPU
          </div>
          <div className="text-[11px] text-cyan-300 font-mono-num mt-0.5">
            {formatMiB(summary.totalMemMiB)} remote RAM
          </div>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Cloud Storage</div>
          <div className="text-lg font-bold text-white font-mono-num mt-1">
            {usage.allocatedDiskGiB || summary.totalDiskGiB} GiB
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            {snapshots.length} snapshot{snapshots.length === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Network Egress</div>
          <div className="text-lg font-bold text-white font-mono-num mt-1">
            {usage.egressGiB.toFixed(2)} GiB
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            {usage.vcpuHours.toFixed(1)} vCPU-hrs
          </div>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5">
          <div className="text-[11px] text-slate-400">Month Expenditure</div>
          <div className="text-lg font-bold text-emerald-300 font-mono-num mt-1">
            ${usage.costUSD.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 font-mono-num mt-0.5">
            ${usage.creditRemainingUSD.toFixed(2)} credit left
          </div>
        </div>
      </div>

      {/* Cloud Machines Table */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#162340] flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Cloud Machines</h2>
          <span className="text-[11px] text-slate-400 font-mono-num">
            Org: {provider.orgName || provider.accountName} · Tier: {provider.planTier || 'standard'}
          </span>
        </div>

        {machines.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <div className="text-sm font-medium text-white">No cloud machines created yet</div>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Create your first remote Linux Chromium desktop machine when you are ready to browse
              inside an isolated cloud session.
            </p>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Create First Machine
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#162340] text-[11px] uppercase tracking-wider text-slate-400 bg-[#080E20]">
                  <th className="py-2.5 px-4">Machine</th>
                  <th className="py-2.5 px-3">State</th>
                  <th className="py-2.5 px-3">Cloud Specs</th>
                  <th className="py-2.5 px-3">Live Telemetry</th>
                  <th className="py-2.5 px-3">Est. Rate</th>
                  <th className="py-2.5 px-4 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#14203B] text-xs">
                {machines.map((m) => {
                  const busy = busyMachineOps[m.externalId];
                  const latest = m.lastMetrics?.latest;
                  const stateCls =
                    STATE_STYLES[m.state] || 'text-slate-300 bg-slate-500/10 border-slate-500/30';
                  const isRunning = m.state === 'running';
                  const isPaused = m.state === 'suspended';
                  const isStopped = m.state === 'stopped' || m.state === 'error';

                  return (
                    <tr key={m.externalId} className="hover:bg-[#0E1833]/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-white">{m.name}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {m.externalId} · {m.templateId}
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-medium capitalize ${stateCls}`}
                        >
                          {busy ? `${busy}...` : m.state}
                        </span>
                      </td>

                      <td className="py-3 px-3 font-mono-num text-slate-200">
                        <div>
                          {m.vcpus} vCPU · {formatMiB(m.memMiB)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {m.diskGiB} GiB disk · auto-pause{' '}
                          {m.autoSuspendSeconds > 0 ? `${Math.round(m.autoSuspendSeconds / 60)}m` : 'off'}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono-num">
                        {isRunning && latest ? (
                          <div>
                            <div className="text-cyan-300">
                              CPU {latest.cpuUsedPct.toFixed(1)}% · RAM{' '}
                              {latest.memTotal > 0
                                ? `${Math.round((latest.memUsed / latest.memTotal) * 100)}%`
                                : '—'}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              Net ↓{formatBytesCompact(latest.netInBytesPerSec || 0)}/s
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[11px]">
                            {isRunning ? 'Telemetry warming up' : 'Idle'}
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-3 font-mono-num text-emerald-300">
                        ${m.hourlyCostUsd.toFixed(4)}/hr
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => onOpenRemoteDesktop(m.externalId)}
                            className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            title="Launch private remote Chromium desktop"
                          >
                            <MonitorPlay className="w-3.5 h-3.5" />
                            Remote Browser
                          </button>

                          {isStopped && (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => handleLifecycle(m, 'start')}
                              className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-emerald-500/20 border border-[#1E2E52] text-emerald-300"
                              title="Start Machine"
                            >
                              <Play className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {isPaused && (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => handleLifecycle(m, 'resume')}
                              className="px-2 py-1.5 rounded-lg bg-[#070D1D] hover:bg-emerald-500/20 border border-[#1E2E52] text-emerald-300 text-[11px] font-medium inline-flex items-center gap-1"
                              title="Resume Machine"
                            >
                              <Play className="w-3 h-3" />
                              Resume
                            </button>
                          )}

                          {isRunning && (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => handleLifecycle(m, 'pause')}
                              className="px-2 py-1.5 rounded-lg bg-[#070D1D] hover:bg-amber-500/20 border border-[#1E2E52] text-amber-300 text-[11px] font-medium inline-flex items-center gap-1"
                              title="Pause (Suspend) Machine"
                            >
                              <Pause className="w-3 h-3" />
                              Pause
                            </button>
                          )}

                          {(isRunning || isPaused) && (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => handleLifecycle(m, 'stop')}
                              className="px-2 py-1.5 rounded-lg bg-[#070D1D] hover:bg-red-500/20 border border-[#1E2E52] text-slate-200 hover:text-red-200 text-[11px] font-medium inline-flex items-center gap-1"
                              title="Stop Machine"
                            >
                              <Square className="w-3 h-3" />
                              Stop
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => handleLifecycle(m, 'restart')}
                            className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300"
                            title="Restart Machine"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => {
                              setResizeTarget(m);
                              setResizeVcpus(m.vcpus);
                              setResizeMemMiB(m.memMiB);
                              setResizeDiskGiB(m.diskGiB);
                            }}
                            className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300"
                            title="Resize CPU / RAM / Disk"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => {
                              setSnapshotTarget(m);
                              setSnapshotName(`${m.name}-browser-snap`);
                            }}
                            className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-cyan-300"
                            title="Save Reusable Snapshot"
                          >
                            <Camera className="w-3.5 h-3.5" />
                          </button>

                          {snapshots.length > 0 && (
                            <button
                              type="button"
                              disabled={Boolean(busy)}
                              onClick={() => {
                                setRestoreTarget(m);
                                setRestoreSnapshotId(snapshots[0]?.id || '');
                              }}
                              className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300"
                              title="Restore from Snapshot"
                            >
                              <HardDrive className="w-3.5 h-3.5" />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleOpenDetails(m)}
                            disabled={loadingDetailsId === m.externalId}
                            className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300"
                            title="View Details, Logs & Metrics"
                          >
                            <Terminal className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => setDeleteTarget(m)}
                            className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-red-500/20 border border-[#1E2E52] text-red-400"
                            title="Delete Machine"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* Cost Breakdown & Reusable Snapshots */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Activity className="w-4 h-4 text-emerald-400" />
            Account Billing &amp; Usage Breakdown
          </div>
          <div className="grid grid-cols-3 gap-3 text-xs font-mono-num">
            <div className="p-2.5 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Compute</div>
              <div className="text-white font-semibold mt-0.5">${usage.runtimeUSD.toFixed(3)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Storage</div>
              <div className="text-white font-semibold mt-0.5">${usage.storageUSD.toFixed(3)}</div>
            </div>
            <div className="p-2.5 rounded-xl bg-[#070D1D] border border-[#162340]">
              <div className="text-[11px] text-slate-400">Egress</div>
              <div className="text-white font-semibold mt-0.5">${usage.egressUSD.toFixed(3)}</div>
            </div>
          </div>
          {costHistory.length > 0 && (
            <div className="text-[11px] text-slate-400 font-mono-num">
              Latest cost check: {new Date(costHistory[0].recordedAt).toLocaleString()} · $
              {costHistory[0].costUsd.toFixed(2)} billed
            </div>
          )}
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3 min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <Save className="w-4 h-4 text-cyan-400 shrink-0" />
            Reusable Remote Browser Snapshots ({snapshots.length})
          </div>
          {snapshots.length === 0 ? (
            <p className="text-xs text-slate-400">
              Save a snapshot from any configured remote Chromium machine to spin up pre-configured
              sessions without reinstalling packages.
            </p>
          ) : (
            <div className="space-y-2 max-h-36 overflow-y-auto">
              {snapshots.map((sn) => (
                <div
                  key={sn.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#070D1D] border border-[#162340] text-xs min-w-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-white font-medium truncate">{sn.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono truncate">
                      {sn.id} · {sn.status}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-num shrink-0">
                    {sn.template || 'linux'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create Machine Modal */}
      <CreateMachineModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        templates={templates}
        snapshots={snapshots}
        allowedSpecs={provider.allowedSpecs}
        limits={provider.limits}
        usage={provider.usage}
        settings={settings}
        onCreate={handleCreate}
      />

      {/* Details / Metrics / Console Logs Drawer */}
      {detailsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#162340]">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {detailsModal.machine.name} — Details, Usage &amp; Console Logs
                </h3>
                <div className="text-[11px] text-slate-400 font-mono">
                  {detailsModal.machine.externalId} · state: {detailsModal.machine.state}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailsModal(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#111C38]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 overflow-y-auto">
              {detailsModal.usage && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-num">
                  <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
                    <div className="text-[11px] text-slate-400">Runtime</div>
                    <div className="text-white font-semibold mt-0.5">
                      {Math.round(detailsModal.usage.runningSeconds / 60)} min
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
                    <div className="text-[11px] text-slate-400">Compute Cost</div>
                    <div className="text-emerald-300 font-semibold mt-0.5">
                      ${detailsModal.usage.computeUsd.toFixed(4)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
                    <div className="text-[11px] text-slate-400">Egress</div>
                    <div className="text-white font-semibold mt-0.5">
                      {formatBytesCompact(detailsModal.usage.egressBytes)}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
                    <div className="text-[11px] text-slate-400">Disk Cost</div>
                    <div className="text-white font-semibold mt-0.5">
                      ${detailsModal.usage.diskUsd.toFixed(4)}
                    </div>
                  </div>
                </div>
              )}

              {detailsModal.metrics?.latest && (
                <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#162340] text-xs font-mono-num flex flex-wrap gap-5">
                  <span className="inline-flex items-center gap-1.5 text-cyan-300">
                    <Cpu className="w-3.5 h-3.5" />
                    CPU {detailsModal.metrics.latest.cpuUsedPct.toFixed(1)}% ({detailsModal.metrics.latest.cpuCount} vCPU)
                  </span>
                  <span className="text-slate-200">
                    RAM {formatBytesCompact(detailsModal.metrics.latest.memUsed)} /{' '}
                    {formatBytesCompact(detailsModal.metrics.latest.memTotal)}
                  </span>
                  <span className="text-slate-300">
                    Net ↓{formatBytesCompact(detailsModal.metrics.latest.netInBytesPerSec || 0)}/s · ↑
                    {formatBytesCompact(detailsModal.metrics.latest.netOutBytesPerSec || 0)}/s
                  </span>
                </div>
              )}

              <div>
                <div className="text-xs font-semibold text-slate-300 mb-1.5">Serial Console Logs</div>
                <pre className="p-3.5 rounded-xl bg-[#050814] border border-[#162340] text-[11px] text-slate-300 font-mono overflow-x-auto max-h-72 whitespace-pre-wrap">
                  {detailsModal.logs.console || 'No console output available yet.'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resize Modal */}
      {resizeTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleResizeSubmit}
            className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-white">Resize "{resizeTarget.name}"</h3>
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">vCPUs</label>
                <input
                  type="number"
                  min={1}
                  max={provider.limits.maxVCPUs || 32}
                  value={resizeVcpus}
                  onChange={(e) => setResizeVcpus(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-white font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">RAM (MiB)</label>
                <input
                  type="number"
                  min={512}
                  step={512}
                  value={resizeMemMiB}
                  onChange={(e) => setResizeMemMiB(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-white font-mono-num"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Disk (GiB)</label>
                <input
                  type="number"
                  min={resizeTarget.diskGiB}
                  max={provider.limits.maxDiskGiB || 500}
                  value={resizeDiskGiB}
                  onChange={(e) => setResizeDiskGiB(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-white font-mono-num"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResizeTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Apply Resize
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Save Snapshot Modal */}
      {snapshotTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSnapshot}
            className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-white">
              Save Snapshot from "{snapshotTarget.name}"
            </h3>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Snapshot Name</label>
              <input
                type="text"
                required
                value={snapshotName}
                onChange={(e) => setSnapshotName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSnapshotTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
              >
                Create Snapshot
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Restore Snapshot Modal */}
      {restoreTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleRestoreSnapshot}
            className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-sm font-semibold text-white">
              Restore Snapshot onto "{restoreTarget.name}"
            </h3>
            <select
              value={restoreSnapshotId}
              onChange={(e) => setRestoreSnapshotId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
            >
              {snapshots.map((sn) => (
                <option key={sn.id} value={sn.id}>
                  {sn.name} ({sn.status})
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRestoreTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Restore Machine
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Machine Confirmation */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1328] border border-red-500/40 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Delete "{deleteTarget.name}"?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              This permanently removes the InstaBox machine and its local persistent disk. Any active
              remote desktop session on this machine will be closed.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  await handleLifecycle(target, 'delete');
                }}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
              >
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
