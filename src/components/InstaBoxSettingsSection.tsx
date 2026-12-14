import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  MonitorPlay,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Wallet,
} from 'lucide-react';
import type {
  CloudAccountTestResult,
  CloudCostHistoryEntry,
  CloudMachineRecord,
  CloudProviderPublic,
  CloudSnapshotInfo,
  CloudUserSettings,
} from '../types/viewsync.ts';
import {
  connectInstaBoxProvider,
  disconnectInstaBoxProvider,
  formatMiB,
  saveCloudSettings,
  testInstaBoxConnection,
} from '../lib/cloudApi.ts';

interface InstaBoxSettingsSectionProps {
  provider: CloudProviderPublic | null;
  encryptionPersistent: boolean;
  cloudSettings: CloudUserSettings;
  snapshots: CloudSnapshotInfo[];
  costHistory: CloudCostHistoryEntry[];
  machines: CloudMachineRecord[];
  onRefreshCloud: () => Promise<void>;
  onSettingsUpdated: (next: CloudUserSettings) => void;
  onSyncProviderMetaFirestore?: (provider: CloudProviderPublic | null) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenCloudManager: () => void;
  onOpenCreateMachine: () => void;
  onOpenRemoteDesktop: (machineId: string) => void;
  onOpenDashboard: () => void;
}

const REQUIRED_SCOPES = ['machines:read', 'machines:write', 'machines:delete'] as const;

export function InstaBoxSettingsSection({
  provider,
  encryptionPersistent,
  cloudSettings,
  snapshots,
  costHistory,
  machines,
  onRefreshCloud,
  onSettingsUpdated,
  onSyncProviderMetaFirestore,
  onNotify,
  onOpenCloudManager,
  onOpenCreateMachine,
  onOpenRemoteDesktop,
  onOpenDashboard,
}: InstaBoxSettingsSectionProps) {
  const nextStepRef = useRef<HTMLDivElement>(null);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [labelInput, setLabelInput] = useState(provider?.label || 'InstaBox Cloud');
  const [testing, setTesting] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [testPreview, setTestPreview] = useState<CloudAccountTestResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [draftSettings, setDraftSettings] = useState<CloudUserSettings>(cloudSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savedSettingsNotice, setSavedSettingsNotice] = useState(false);

  useEffect(() => {
    setDraftSettings(cloudSettings);
  }, [cloudSettings]);

  const handleTest = async () => {
    setTesting(true);
    setErrorMsg(null);
    setTestPreview(null);
    try {
      const res = await testInstaBoxConnection(apiKeyInput.trim() || undefined);
      setTestPreview(res);
      onNotify(
        'success',
        `InstaBox connection verified (${res.orgName || res.accountName || 'Account ready'}).`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'InstaBox connection test failed.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setTesting(false);
    }
  };

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setErrorMsg('Enter your InstaBox API key before connecting.');
      return;
    }
    setConnecting(true);
    setErrorMsg(null);
    try {
      const res = await connectInstaBoxProvider(trimmed, labelInput.trim() || 'InstaBox Cloud');
      setApiKeyInput('');
      setTestPreview(null);
      onSyncProviderMetaFirestore?.(res.provider);
      await onRefreshCloud();
      onNotify(
        'success',
        'InstaBox connected! Create a Cloud Browser Machine or open an existing machine below to launch Chromium.',
      );
      window.setTimeout(() => {
        nextStepRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 100);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect InstaBox.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setErrorMsg(null);
    try {
      await disconnectInstaBoxProvider();
      setApiKeyInput('');
      setTestPreview(null);
      setConfirmDisconnect(false);
      onSyncProviderMetaFirestore?.(null);
      await onRefreshCloud();
      onNotify('info', 'InstaBox provider disconnected and stored key deleted from server storage.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to disconnect InstaBox.';
      setErrorMsg(msg);
      onNotify('error', msg);
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSaveCloudSettings = async () => {
    setSavingSettings(true);
    setSavedSettingsNotice(false);
    try {
      const res = await saveCloudSettings({
        monthlySpendLimitUsd: draftSettings.monthlySpendLimitUsd,
        warningThresholdPct: draftSettings.warningThresholdPct,
        defaultAutoPauseSeconds: draftSettings.defaultAutoPauseSeconds,
        autoStopOnSessionClose: draftSettings.autoStopOnSessionClose,
        autoCleanupIdleMinutes: draftSettings.autoCleanupIdleMinutes,
        reusableSnapshotId: draftSettings.reusableSnapshotId || undefined,
      });
      onSettingsUpdated(res.settings);
      setSavedSettingsNotice(true);
      onNotify('success', 'Cloud cost-protection & lifecycle settings saved.');
      window.setTimeout(() => setSavedSettingsNotice(false), 2500);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save cloud settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const activeLimits = testPreview?.limits || provider?.limits;
  const activeUsage = testPreview?.usage || provider?.usage;
  const activeScopes = testPreview?.scopes || provider?.scopes || [];
  const spendPct =
    draftSettings.monthlySpendLimitUsd > 0 && activeUsage
      ? Math.min(100, (activeUsage.costUSD / draftSettings.monthlySpendLimitUsd) * 100)
      : 0;

  return (
    <section
      id="cloud-infrastructure-instabox"
      className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#162340]">
        <div className="flex items-center gap-2.5">
          <Cloud className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Cloud Infrastructure → InstaBox
            </h2>
            <p className="text-[11px] text-slate-400">
              Connect remote Linux Chromium desktops at{' '}
              <a
                href="https://instabox.sh/docs"
                target="_blank"
                rel="noreferrer"
                className="text-cyan-400 hover:underline inline-flex items-center gap-1"
              >
                instabox.sh/docs
                <ExternalLink className="w-3 h-3" />
              </a>
              . Keys are encrypted AES-256-GCM server-side and never sent to browsers.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border ${
              provider?.status === 'connected'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : provider?.status === 'error'
                  ? 'bg-red-500/10 border-red-500/30 text-red-300'
                  : 'bg-[#070D1D] border-[#1E2E52] text-slate-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                provider?.status === 'connected'
                  ? 'bg-emerald-400'
                  : provider?.status === 'error'
                    ? 'bg-red-400'
                    : 'bg-slate-500'
              }`}
            />
            {provider?.status === 'connected'
              ? 'Connected'
              : provider?.status === 'error'
                ? 'Auth Error'
                : 'Not Connected'}
          </span>

          {provider?.status === 'connected' && (
            <button
              type="button"
              onClick={onOpenCloudManager}
              className="px-3 py-1.5 rounded-lg bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-cyan-300"
            >
              Open Cloud Manager
            </button>
          )}
        </div>
      </div>

      {!encryptionPersistent && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
          <div>
            Server notice: <code className="font-mono">CLOUD_ENCRYPTION_KEY</code> is not configured in
            environment secrets, so an ephemeral runtime encryption key is active for this session. Add{' '}
            <code className="font-mono">CLOUD_ENCRYPTION_KEY</code> in Secrets to persist stored keys
            across server restarts.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Connect / Rotate API Key Form */}
      <form onSubmit={handleConnect} className="space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">
              InstaBox API Key {provider ? `(stored: ${provider.keyPrefix})` : ''}
            </label>
            <div className="relative">
              <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  provider
                    ? 'Enter new API key to rotate, or leave blank to test saved key'
                    : 'ibk_live_...'
                }
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Connection Label</label>
            <input
              type="text"
              value={labelInput}
              onChange={(e) => setLabelInput(e.target.value)}
              maxLength={80}
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
            />
          </div>
        </div>

        {/* Scopes & Action Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>Required scopes:</span>
            {REQUIRED_SCOPES.map((sc) => {
              const granted = activeScopes.includes(sc);
              return (
                <span
                  key={sc}
                  className={`font-mono ${
                    granted ? 'text-emerald-300' : 'text-slate-300'
                  }`}
                >
                  {granted ? '✓ ' : '• '}
                  {sc}
                </span>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing || (!apiKeyInput.trim() && !provider)}
              className="h-9 px-3.5 rounded-xl bg-[#0D162C] hover:bg-[#142244] disabled:opacity-45 border border-[#23355E] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
              {testing ? 'Testing...' : 'Test Connection'}
            </button>

            <button
              type="submit"
              disabled={connecting || !apiKeyInput.trim()}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {connecting ? 'Connecting...' : provider ? 'Update InstaBox Key' : 'Connect InstaBox'}
            </button>

            {provider && (
              <button
                type="button"
                onClick={() => setConfirmDisconnect(true)}
                className="h-9 px-3.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-xs font-medium text-red-300 inline-flex items-center gap-1.5"
              >
                <ShieldOff className="w-3.5 h-3.5" />
                Disconnect
              </button>
            )}
          </div>
        </div>
      </form>

      {/* Account Info, Limits & Current Usage */}
      {(provider || testPreview) && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#162340] space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Account Info</div>
            <div className="text-xs font-semibold text-white truncate">
              {testPreview?.orgName || provider?.orgName || testPreview?.accountName || provider?.accountName || 'InstaBox Organization'}
            </div>
            <div className="text-[11px] text-slate-400 truncate">
              {testPreview?.accountEmail || provider?.accountEmail || 'Verified API session'}
            </div>
            <div className="text-[11px] text-cyan-300 font-mono-num">
              Plan: {(testPreview?.planTier || provider?.planTier || 'standard').toUpperCase()}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#162340] space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">
              Account Machine Limits
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono-num">
              <span className="text-slate-400">Max Machines:</span>
              <span className="text-white text-right">
                {activeLimits?.maxMachines ?? 'Account'}
              </span>
              <span className="text-slate-400">Max Running:</span>
              <span className="text-white text-right">
                {activeLimits?.maxRunning ?? 'Account'}
              </span>
              <span className="text-slate-400">Max vCPUs:</span>
              <span className="text-white text-right">{activeLimits?.maxVCPUs ?? 'Account'}</span>
              <span className="text-slate-400">Max Storage:</span>
              <span className="text-white text-right">
                {activeLimits?.maxStoredGiB != null ? `${activeLimits.maxStoredGiB} GiB` : 'Account'}
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#162340] space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Current Usage</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] font-mono-num">
              <span className="text-slate-400">Machines:</span>
              <span className="text-white text-right">
                {activeUsage?.machines ?? 0} ({activeUsage?.running ?? 0} running)
              </span>
              <span className="text-slate-400">Allocated Disk:</span>
              <span className="text-white text-right">{activeUsage?.allocatedDiskGiB ?? 0} GiB</span>
              <span className="text-slate-400">Month Spend:</span>
              <span className="text-emerald-300 text-right">
                ${(activeUsage?.costUSD ?? 0).toFixed(2)}
              </span>
              <span className="text-slate-400">Credit Left:</span>
              <span className="text-white text-right">
                ${(activeUsage?.creditRemainingUSD ?? 0).toFixed(2)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Next Step / Launch Remote Cloud Browser Panel */}
      {provider?.status === 'connected' && (
        <div
          ref={nextStepRef}
          className="p-4 rounded-xl bg-[#070D1D] border border-cyan-500/35 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-white">
                {machines.length === 0
                  ? 'Next Step: Create Your First Cloud Browser Machine'
                  : `Ready to Open Remote Chromium (${machines.length} machine${machines.length === 1 ? '' : 's'})`}
              </h3>
              <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                {machines.length === 0
                  ? 'Connecting your API key does not start a billable VM automatically. Click "Create Cloud Browser Machine" below (with cost confirmation), then click "Open Remote Browser" to stream Linux Chromium inside ViewSync.'
                  : 'Click "Open Remote Browser" on any machine below to stream and control the remote Chromium desktop directly inside ViewSync, or manage VMs from your Dashboard.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenCreateMachine}
                className="h-9 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                {machines.length === 0 ? 'Create Cloud Browser Machine' : 'New Cloud Machine'}
              </button>
              <button
                type="button"
                onClick={onOpenDashboard}
                className="h-9 px-3.5 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
              >
                <LayoutDashboard className="w-3.5 h-3.5 text-cyan-400" />
                Go to Dashboard
              </button>
            </div>
          </div>

          {machines.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-1">
              {machines.slice(0, 6).map((m) => (
                <div
                  key={m.externalId}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#0B1328] border border-[#1B2A4A]"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{m.name}</div>
                    <div className="text-[11px] text-slate-400 font-mono-num truncate">
                      {m.state} · {m.vcpus} vCPU · {formatMiB(m.memMiB)} · ${m.hourlyCostUsd.toFixed(4)}/hr
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenRemoteDesktop(m.externalId)}
                    className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shrink-0"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" />
                    Open Remote Browser
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Cost Protection & Lifecycle Controls */}
      <div className="pt-3 border-t border-[#162340] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <h3 className="text-xs font-semibold text-white">
              Cloud Cost Protection &amp; Remote Session Lifecycle
            </h3>
          </div>
          {spendPct >= draftSettings.warningThresholdPct && activeUsage && (
            <span className="text-[11px] text-amber-300 font-mono-num">
              Spend alert: ${activeUsage.costUSD.toFixed(2)} / $
              {draftSettings.monthlySpendLimitUsd.toFixed(2)} ({Math.round(spendPct)}%)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Monthly Spend Cap (USD)
            </label>
            <input
              type="number"
              min={0}
              max={10000}
              step={1}
              value={draftSettings.monthlySpendLimitUsd}
              onChange={(e) =>
                setDraftSettings({
                  ...draftSettings,
                  monthlySpendLimitUsd: Number(e.target.value),
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Budget Warning (%)
            </label>
            <input
              type="number"
              min={10}
              max={100}
              step={5}
              value={draftSettings.warningThresholdPct}
              onChange={(e) =>
                setDraftSettings({
                  ...draftSettings,
                  warningThresholdPct: Number(e.target.value),
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Default Machine Auto-Pause
            </label>
            <select
              value={draftSettings.defaultAutoPauseSeconds}
              onChange={(e) =>
                setDraftSettings({
                  ...draftSettings,
                  defaultAutoPauseSeconds: Number(e.target.value),
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
            >
              <option value={300}>5 minutes idle</option>
              <option value={600}>10 minutes idle</option>
              <option value={900}>15 minutes idle</option>
              <option value={1800}>30 minutes idle</option>
              <option value={3600}>60 minutes idle</option>
              <option value={0}>Disabled (if plan permits)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">
              Default Browser Snapshot
            </label>
            <select
              value={draftSettings.reusableSnapshotId || ''}
              onChange={(e) =>
                setDraftSettings({
                  ...draftSettings,
                  reusableSnapshotId: e.target.value || undefined,
                })
              }
              className="w-full h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white"
            >
              <option value="">Default template (agent-browser)</option>
              {snapshots.map((sn) => (
                <option key={sn.id} value={sn.id}>
                  {sn.name} ({sn.status})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draftSettings.autoStopOnSessionClose}
              onChange={(e) =>
                setDraftSettings({
                  ...draftSettings,
                  autoStopOnSessionClose: e.target.checked,
                })
              }
              className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            Automatically stop cloud machine when closing a Remote Desktop session
          </label>

          <div className="flex items-center gap-2.5">
            {savedSettingsNotice && (
              <span className="text-xs text-emerald-400 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Saved
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveCloudSettings}
              disabled={savingSettings}
              className="h-9 px-4 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-white"
            >
              {savingSettings ? 'Saving...' : 'Save Cloud Safeguards'}
            </button>
          </div>
        </div>

        {costHistory.length > 0 && (
          <div className="pt-2 text-[11px] text-slate-400 flex flex-wrap items-center gap-4 font-mono-num">
            <span>Recent recorded spend snapshots:</span>
            {costHistory.slice(0, 4).map((pt) => (
              <span key={pt.id} className="text-slate-300">
                {new Date(pt.recordedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                : ${pt.costUsd.toFixed(2)}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Disconnect Confirmation */}
      {confirmDisconnect && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1328] border border-red-500/40 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Disconnect InstaBox?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              This removes the encrypted InstaBox API key from the ViewSync backend. Running cloud
              machines in your InstaBox account are not automatically deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDisconnect(false)}
                disabled={disconnecting}
                className="px-3.5 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
              >
                {disconnecting ? 'Disconnecting...' : 'Disconnect Provider'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
