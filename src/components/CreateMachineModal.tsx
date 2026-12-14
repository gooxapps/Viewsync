import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Cpu, HardDrive, Server, X } from 'lucide-react';
import type {
  CloudAccountLimits,
  CloudAccountUsageSummary,
  CloudAllowedSpec,
  CloudSnapshotInfo,
  CloudTemplateInfo,
  CloudUserSettings,
  CreateCloudMachinePayload,
} from '../types/viewsync.ts';
import { formatMiB } from '../lib/cloudApi.ts';

interface CreateMachineModalProps {
  open: boolean;
  onClose: () => void;
  templates: CloudTemplateInfo[];
  snapshots: CloudSnapshotInfo[];
  allowedSpecs: CloudAllowedSpec[];
  limits: CloudAccountLimits;
  usage: CloudAccountUsageSummary;
  settings: CloudUserSettings;
  onCreate: (payload: CreateCloudMachinePayload) => Promise<void>;
}

export function CreateMachineModal({
  open,
  onClose,
  templates,
  snapshots,
  allowedSpecs,
  limits,
  usage,
  settings,
  onCreate,
}: CreateMachineModalProps) {
  const readySnapshots = useMemo(
    () => snapshots.filter((s) => s.status === 'ready' || !s.status),
    [snapshots],
  );
  const preferredTemplate = useMemo(() => {
    const agent = templates.find((t) => t.id === 'agent-browser');
    if (agent) return agent.id;
    const def = templates.find((t) => t.isDefault);
    return def?.id || templates[0]?.id || 'agent-browser';
  }, [templates]);

  const [sourceMode, setSourceMode] = useState<'template' | 'snapshot'>(
    settings.reusableSnapshotId && readySnapshots.some((s) => s.id === settings.reusableSnapshotId)
      ? 'snapshot'
      : 'template',
  );
  const [name, setName] = useState(`viewsync-browser-${Math.floor(100 + Math.random() * 900)}`);
  const [templateId, setTemplateId] = useState(preferredTemplate);
  const [snapshotId, setSnapshotId] = useState(
    settings.reusableSnapshotId || readySnapshots[0]?.id || '',
  );
  const [selectedSpecIdx, setSelectedSpecIdx] = useState(0);
  const [diskGiB, setDiskGiB] = useState<number>(allowedSpecs[0]?.persistentDiskGiB || 20);
  const [autoPauseSeconds, setAutoPauseSeconds] = useState<number>(
    settings.defaultAutoPauseSeconds || 600,
  );
  const [labelTeam, setLabelTeam] = useState('remote-browser');
  const [expectedHours, setExpectedHours] = useState(2);
  const [confirmedBillable, setConfirmedBillable] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedTemplate = templates.find((t) => t.id === templateId);
  const specPool = useMemo(() => {
    if (allowedSpecs.length > 0) return allowedSpecs;
    if (selectedTemplate?.sizes && selectedTemplate.sizes.length > 0) return selectedTemplate.sizes;
    if (selectedTemplate?.defaultSpec) return [selectedTemplate.defaultSpec];
    return [
      {
        vcpus: 2,
        memMiB: 4096,
        persistentDiskGiB: 20,
        estimatedHourlyUsd: 0.0552,
      },
    ];
  }, [allowedSpecs, selectedTemplate]);

  const activeSpec = specPool[Math.min(selectedSpecIdx, specPool.length - 1)] || specPool[0];
  const hourlyCost = activeSpec.estimatedHourlyUsd;
  const sessionEstimate = Number((hourlyCost * Math.max(0.5, expectedHours)).toFixed(4));

  const maxMachines = limits.maxMachines;
  const maxRunning = limits.maxRunning;
  const quotaReached =
    (typeof maxMachines === 'number' && maxMachines > 0 && usage.machines >= maxMachines) ||
    (typeof maxRunning === 'number' && maxRunning > 0 && usage.running >= maxRunning);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmedBillable || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const payload: CreateCloudMachinePayload = {
        name: name.trim() || undefined,
        templateId: sourceMode === 'template' ? templateId : undefined,
        snapshotId: sourceMode === 'snapshot' && snapshotId ? snapshotId : undefined,
        vcpus: activeSpec.vcpus,
        memMiB: activeSpec.memMiB,
        persistentDiskGiB: diskGiB,
        autoSuspendAfterSeconds: autoPauseSeconds,
        labels: labelTeam.trim() ? { purpose: labelTeam.trim() } : undefined,
        confirmedBillable: true,
        idempotencyKey: crypto.randomUUID(),
      };
      await onCreate(payload);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create cloud machine.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl overflow-hidden my-6">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#162340]">
          <div className="flex items-center gap-2.5">
            <Server className="w-4 h-4 text-cyan-400" />
            <div>
              <h2 className="text-sm font-semibold text-white">Create Cloud Browser Machine</h2>
              <p className="text-[11px] text-slate-400">
                Provision an isolated InstaBox Linux Chromium desktop using your account quota.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#111C38]"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {quotaReached && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
              Account capacity limit reached ({usage.running}/{maxRunning ?? '∞'} running,{' '}
              {usage.machines}/{maxMachines ?? '∞'} total). Stop or delete an existing machine
              first.
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Machine Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={63}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Machine Label</label>
              <input
                type="text"
                value={labelTeam}
                onChange={(e) => setLabelTeam(e.target.value)}
                maxLength={40}
                placeholder="remote-browser"
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              />
            </div>
          </div>

          {/* Environment Source: Linux Template or Reusable Snapshot */}
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setSourceMode('template')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                  sourceMode === 'template'
                    ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                    : 'bg-[#070D1D] border-[#1E2E52] text-slate-400'
                }`}
              >
                Linux Desktop Template
              </button>
              <button
                type="button"
                disabled={readySnapshots.length === 0}
                onClick={() => setSourceMode('snapshot')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border disabled:opacity-40 ${
                  sourceMode === 'snapshot'
                    ? 'bg-cyan-500/20 border-cyan-500/40 text-cyan-300'
                    : 'bg-[#070D1D] border-[#1E2E52] text-slate-400'
                }`}
              >
                Reusable Snapshot ({readySnapshots.length})
              </button>
            </div>

            {sourceMode === 'template' ? (
              <select
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              >
                {templates.length > 0 ? (
                  templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.id} ({t.os}/{t.arch}) — {t.description}
                    </option>
                  ))
                ) : (
                  <option value="agent-browser">
                    agent-browser (linux/x86_64) — Chromium Remote Desktop
                  </option>
                )}
              </select>
            ) : (
              <select
                value={snapshotId}
                onChange={(e) => setSnapshotId(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              >
                {readySnapshots.map((sn) => (
                  <option key={sn.id} value={sn.id}>
                    {sn.name} — {sn.template || 'linux'} ({sn.id})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Permitted CPU & RAM Configurations */}
          <div className="space-y-1.5">
            <label className="block text-xs text-slate-400">
              Account-Permitted CPU &amp; RAM Size
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {specPool.map((sp, idx) => {
                const selected = idx === Math.min(selectedSpecIdx, specPool.length - 1);
                return (
                  <button
                    key={`${sp.vcpus}-${sp.memMiB}-${idx}`}
                    type="button"
                    onClick={() => {
                      setSelectedSpecIdx(idx);
                      setDiskGiB(sp.persistentDiskGiB);
                    }}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      selected
                        ? 'bg-blue-600/15 border-blue-500/50 text-white'
                        : 'bg-[#070D1D] border-[#1E2E52] text-slate-300 hover:border-[#2E4575]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs font-semibold font-mono-num">
                      <span className="inline-flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-cyan-400" />
                        {sp.vcpus} vCPU · {formatMiB(sp.memMiB)} RAM
                      </span>
                      <span className="text-emerald-300">
                        ${sp.estimatedHourlyUsd.toFixed(4)}/hr
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                      Base disk: {sp.persistentDiskGiB} GiB persistent
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Persistent Storage (GiB)
              </label>
              <div className="relative">
                <HardDrive className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min={5}
                  max={limits.maxDiskGiB || 500}
                  value={diskGiB}
                  onChange={(e) => setDiskGiB(Number(e.target.value))}
                  className="w-full h-9 pl-9 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Auto-Pause Idle</label>
              <select
                value={autoPauseSeconds}
                onChange={(e) => setAutoPauseSeconds(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
              >
                <option value={300}>5 minutes</option>
                <option value={600}>10 minutes</option>
                <option value={900}>15 minutes</option>
                <option value={1800}>30 minutes</option>
                {limits.alwaysOnAllowed && <option value={0}>Always On (0)</option>}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Est. Session Hours</label>
              <input
                type="number"
                min={0.5}
                max={24}
                step={0.5}
                value={expectedHours}
                onChange={(e) => setExpectedHours(Number(e.target.value))}
                className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
              />
            </div>
          </div>

          {/* Pre-create Specifications, Cost & Capacity Review */}
          <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Pre-Provisioning Cost &amp; Capacity Review
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono-num">
              <div>
                <div className="text-[11px] text-slate-400">Selected Spec</div>
                <div className="text-white font-semibold">
                  {activeSpec.vcpus} vCPU / {formatMiB(activeSpec.memMiB)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Est. Hourly Rate</div>
                <div className="text-emerald-300 font-semibold">${hourlyCost.toFixed(4)}/hr</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">
                  Est. {expectedHours}h Session
                </div>
                <div className="text-cyan-300 font-semibold">${sessionEstimate.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Account Capacity</div>
                <div className="text-white font-semibold">
                  {usage.running}/{limits.maxRunning ?? '∞'} run · ${usage.creditRemainingUSD.toFixed(2)} cr
                </div>
              </div>
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-500/5 border border-blue-500/25 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmedBillable}
              onChange={(e) => setConfirmedBillable(e.target.checked)}
              className="mt-0.5 rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            <span>
              I confirm provisioning this billable InstaBox cloud machine with the selected compute,
              storage, and auto-pause settings above.
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!confirmedBillable || submitting || quotaReached}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {submitting ? 'Provisioning Machine...' : 'Create Cloud Machine'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
