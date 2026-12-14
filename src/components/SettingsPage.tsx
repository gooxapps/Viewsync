import { useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cpu,
  KeyRound,
  Save,
  Shield,
  Sliders,
  Trash2,
  User as UserIcon,
  Wifi,
} from 'lucide-react';
import type {
  CloudCostHistoryEntry,
  CloudMachineRecord,
  CloudProviderPublic,
  CloudSnapshotInfo,
  CloudUserSettings,
  ConnectedChannel,
  GridLayoutId,
  UserProfile,
  UserSettings,
} from '../types/viewsync.ts';
import type { ResourcePreferences } from '../lib/resourceManager.ts';
import type { NetworkConfig } from '../lib/networkManager.ts';
import { YOUTUBE_QUALITY_PRESETS } from '../lib/youtubePlayerApi.ts';
import { InstaBoxSettingsSection } from './InstaBoxSettingsSection.tsx';

interface SettingsPageProps {
  profile: UserProfile | null;
  channel: ConnectedChannel | null;
  oauthSessionConnected: boolean;
  settings: UserSettings;
  resourcePrefs: ResourcePreferences;
  networkConfig: NetworkConfig;
  activePlayerLimit: number;
  cloudProvider: CloudProviderPublic | null;
  cloudEncryptionPersistent: boolean;
  cloudSettings: CloudUserSettings;
  cloudSnapshots: CloudSnapshotInfo[];
  cloudCostHistory: CloudCostHistoryEntry[];
  cloudMachines: CloudMachineRecord[];
  onRefreshCloud: () => Promise<void>;
  onCloudSettingsUpdated: (next: CloudUserSettings) => void;
  onSyncProviderMetaFirestore?: (provider: CloudProviderPublic | null) => void;
  onCloudNotify: (type: 'success' | 'error' | 'info', text: string) => void;
  onOpenCloudManager: () => void;
  onOpenCreateCloudMachine: () => void;
  onOpenRemoteDesktop: (machineId: string) => void;
  onOpenDashboard: () => void;
  onSaveProfile: (displayName: string) => Promise<void>;
  onSaveSettings: (next: Omit<UserSettings, 'ownerId' | 'updatedAt'>) => Promise<void>;
  onUpdateResourcePrefs: (patch: Partial<ResourcePreferences>) => void;
  onUpdateNetworkConfig: (patch: Partial<NetworkConfig>) => void;
  onActiveLimitChange: (limit: number) => void;
  onOpenNetworkMonitor: () => void;
  onOpenOAuthGuide: () => void;
  onDisconnectYouTube: () => Promise<void>;
  onDeleteImportedVideos: () => Promise<void>;
  onDeleteAllCollections: () => Promise<void>;
  onDeleteAccountData: () => Promise<void>;
}

export function SettingsPage({
  profile,
  channel,
  oauthSessionConnected,
  settings,
  resourcePrefs,
  networkConfig,
  activePlayerLimit,
  cloudProvider,
  cloudEncryptionPersistent,
  cloudSettings,
  cloudSnapshots,
  cloudCostHistory,
  cloudMachines,
  onRefreshCloud,
  onCloudSettingsUpdated,
  onSyncProviderMetaFirestore,
  onCloudNotify,
  onOpenCloudManager,
  onOpenCreateCloudMachine,
  onOpenRemoteDesktop,
  onOpenDashboard,
  onSaveProfile,
  onSaveSettings,
  onUpdateResourcePrefs,
  onUpdateNetworkConfig,
  onActiveLimitChange,
  onOpenNetworkMonitor,
  onOpenOAuthGuide,
  onDisconnectYouTube,
  onDeleteImportedVideos,
  onDeleteAllCollections,
  onDeleteAccountData,
}: SettingsPageProps) {
  const [displayName, setDisplayName] = useState(profile?.displayName || '');
  const [draft, setDraft] = useState<Omit<UserSettings, 'ownerId' | 'updatedAt'>>({
    defaultLayout: settings.defaultLayout,
    defaultSpeed: settings.defaultSpeed,
    defaultVolume: settings.defaultVolume,
    defaultPlayerLimit: settings.defaultPlayerLimit,
    autoplay: settings.autoplay,
    performanceMode: settings.performanceMode,
    lazyLoading: settings.lazyLoading,
    thumbnailQuality: settings.thumbnailQuality,
  });
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    null | 'disconnect' | 'videos' | 'collections' | 'account'
  >(null);
  const [busyPrivacy, setBusyPrivacy] = useState(false);

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedNotice(false);
    try {
      await onSaveProfile(displayName);
      await onSaveSettings(draft);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const executePrivacyAction = async () => {
    if (!confirmAction) return;
    setBusyPrivacy(true);
    try {
      if (confirmAction === 'disconnect') await onDisconnectYouTube();
      else if (confirmAction === 'videos') await onDeleteImportedVideos();
      else if (confirmAction === 'collections') await onDeleteAllCollections();
      else if (confirmAction === 'account') await onDeleteAccountData();
      setConfirmAction(null);
    } finally {
      setBusyPrivacy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-white">Settings</h1>
        <p className="text-xs text-slate-400 mt-1">
          Configure account preferences, default playback behavior, RAM optimization, and data privacy controls.
        </p>
      </div>

      <form onSubmit={handleSaveAll} className="space-y-5">
        {/* Account Settings */}
        <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[#162340]">
            <UserIcon className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">Account &amp; Connections</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Workspace Mode / Email</label>
              <input
                type="text"
                readOnly
                value={profile?.email || 'Local Browser Workspace (No sign-in required)'}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D]/60 border border-[#162340] text-sm text-slate-400 cursor-not-allowed"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#070D1D] border border-[#162340]">
            <div>
              <div className="text-xs font-medium text-white">
                YouTube OAuth 2.0 Channel Connection
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {channel
                  ? `${channel.title} (${oauthSessionConnected ? 'Connected' : channel.status})`
                  : 'No YouTube channel connected'}
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenOAuthGuide}
              className="px-3 py-1.5 rounded-lg bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs text-cyan-300 inline-flex items-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              OAuth Setup Guide
            </button>
          </div>
        </section>

        {/* Playback Settings */}
        <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[#162340]">
            <Sliders className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Playback Defaults</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Default Grid Layout</label>
              <select
                value={draft.defaultLayout}
                onChange={(e) => setDraft({ ...draft, defaultLayout: e.target.value as GridLayoutId })}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              >
                {(['1', '2', '3', '4', '6', '9', '12', 'custom'] as const).map((l) => (
                  <option key={l} value={l}>
                    {l === 'custom' ? 'Custom Grid' : `${l}-Video Grid`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Default Speed</label>
              <select
                value={draft.defaultSpeed}
                onChange={(e) => setDraft({ ...draft, defaultSpeed: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
              >
                {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                  <option key={s} value={s}>
                    {s}x
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Default Volume ({draft.defaultVolume}%)
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={draft.defaultVolume}
                onChange={(e) => setDraft({ ...draft, defaultVolume: Number(e.target.value) })}
                className="w-full h-2 mt-3 accent-blue-500 cursor-pointer"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoplay}
              onChange={(e) => setDraft({ ...draft, autoplay: e.target.checked })}
              className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            Attempt automatic playback when players finish buffering (subject to browser autoplay rules)
          </label>
        </section>

        {/* Performance Settings */}
        <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-[#162340]">
            <Cpu className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">RAM &amp; Performance Optimization</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Default Active Player Limit (Default: 4)
              </label>
              <select
                value={draft.defaultPlayerLimit}
                onChange={(e) => setDraft({ ...draft, defaultPlayerLimit: Number(e.target.value) })}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
              >
                {[1, 2, 4, 6, 9, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    {n} simultaneous players
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Auto-Unload Inactive Players
              </label>
              <select
                value={resourcePrefs.autoUnloadMinutes}
                onChange={(e) =>
                  onUpdateResourcePrefs({ autoUnloadMinutes: Number(e.target.value) })
                }
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
              >
                <option value={0}>Never auto-unload</option>
                <option value={1}>After 1 minute idle</option>
                <option value={2}>After 2 minutes idle</option>
                <option value={5}>After 5 minutes idle</option>
                <option value={10}>After 10 minutes idle</option>
                <option value={15}>After 15 minutes idle</option>
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">Library Thumbnail Quality</label>
              <select
                value={draft.thumbnailQuality}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    thumbnailQuality: e.target.value as UserSettings['thumbnailQuality'],
                  })
                }
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              >
                <option value="default">Low (Fastest / Low Bandwidth)</option>
                <option value="medium">Medium (Balanced)</option>
                <option value="high">High (Recommended)</option>
                <option value="maxres">Max Resolution</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <label className="flex items-center gap-2.5 text-xs text-cyan-300 font-semibold cursor-pointer sm:col-span-2 p-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52]">
              <input
                type="checkbox"
                checked={resourcePrefs.followNetworkRules}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  onUpdateResourcePrefs({
                    followNetworkRules: enabled,
                    networkAwareLoading: enabled,
                    lazyInit: enabled,
                    virtualizedGrid: enabled,
                    memoryGuardEnabled: enabled,
                  });
                  onUpdateNetworkConfig({ protectionEnabled: enabled });
                }}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Follow Network &amp; Resource Rules (when OFF, all requested videos mount &amp; play normally with no restrictions)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.performanceMode}
                onChange={(e) => setDraft({ ...draft, performanceMode: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Eco Performance Mode (cap mounted iframes at 2 when rules are ON)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resourcePrefs.lazyInit}
                onChange={(e) => onUpdateResourcePrefs({ lazyInit: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Lazy player initialization (mount when scrolled into view)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resourcePrefs.networkAwareLoading}
                onChange={(e) => onUpdateResourcePrefs({ networkAwareLoading: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Network-aware player loading &amp; stagger throttling
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resourcePrefs.virtualizedGrid}
                onChange={(e) => onUpdateResourcePrefs({ virtualizedGrid: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Virtualized player lists (windowed rendering for 18+ slots)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={resourcePrefs.memoryGuardEnabled}
                onChange={(e) => onUpdateResourcePrefs({ memoryGuardEnabled: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Memory-conscious guard (auto-unload offscreen idle players on high RAM)
            </label>

            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.lazyLoading}
                onChange={(e) => setDraft({ ...draft, lazyLoading: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
              Enable lazy loading for video library thumbnails
            </label>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            {savedNotice && (
              <span className="text-xs text-emerald-400 inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" />
                Settings saved
              </span>
            )}
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </section>
      </form>

      {/* Network & Bandwidth Configuration */}
      <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#162340]">
          <div className="flex items-center gap-2">
            <Wifi className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">
              Network &amp; Bandwidth Protection
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenNetworkMonitor}
            className="px-3 py-1.5 rounded-lg bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
          >
            <Wifi className="w-3.5 h-3.5" />
            Open Network Monitor
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1">
              Preferred Playback Quality
            </label>
            <select
              value={networkConfig.preferredQuality}
              onChange={(e) => onUpdateNetworkConfig({ preferredQuality: e.target.value })}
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
            <label className="block text-xs text-slate-400 mb-1">
              Buffering Warning Threshold
            </label>
            <select
              value={networkConfig.bufferingWarningThreshold}
              onChange={(e) =>
                onUpdateNetworkConfig({ bufferingWarningThreshold: Number(e.target.value) })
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
            <label className="block text-xs text-slate-400 mb-1">
              Network Monitoring Interval
            </label>
            <select
              value={networkConfig.monitoringIntervalSec}
              onChange={(e) =>
                onUpdateNetworkConfig({ monitoringIntervalSec: Number(e.target.value) })
              }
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
            <label className="block text-xs text-slate-400 mb-1">
              Session Active Player Limit
            </label>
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
            <label className="block text-xs text-slate-400 mb-1">
              Shared Network Reserve ({networkConfig.sharedNetworkReservePercent}%)
            </label>
            <select
              value={networkConfig.sharedNetworkReservePercent}
              onChange={(e) =>
                onUpdateNetworkConfig({ sharedNetworkReservePercent: Number(e.target.value) })
              }
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white font-mono-num"
            >
              <option value={15}>15% reserve</option>
              <option value={25}>25% reserve</option>
              <option value={40}>40% reserve</option>
              <option value={50}>50% reserve</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={networkConfig.protectionEnabled}
              onChange={(e) => onUpdateNetworkConfig({ protectionEnabled: e.target.checked })}
              className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            Automatic Network Protection (pause/unload inactive players on congestion)
          </label>

          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={networkConfig.autoRecoverOnHealthy}
              onChange={(e) => onUpdateNetworkConfig({ autoRecoverOnHealthy: e.target.checked })}
              className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            Automatically resume protected players when network stabilizes
          </label>
        </div>
      </section>

      {/* Cloud Infrastructure → InstaBox */}
      <InstaBoxSettingsSection
        provider={cloudProvider}
        encryptionPersistent={cloudEncryptionPersistent}
        cloudSettings={cloudSettings}
        snapshots={cloudSnapshots}
        costHistory={cloudCostHistory}
        machines={cloudMachines}
        onRefreshCloud={onRefreshCloud}
        onSettingsUpdated={onCloudSettingsUpdated}
        onSyncProviderMetaFirestore={onSyncProviderMetaFirestore}
        onNotify={onCloudNotify}
        onOpenCloudManager={onOpenCloudManager}
        onOpenCreateMachine={onOpenCreateCloudMachine}
        onOpenRemoteDesktop={onOpenRemoteDesktop}
        onOpenDashboard={onOpenDashboard}
      />

      {/* Privacy & Data Management */}
      <section className="bg-[#0B1328] border border-red-500/25 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2 pb-2 border-b border-[#162340]">
          <Shield className="w-4 h-4 text-red-400" />
          <h2 className="text-sm font-semibold text-white">Privacy &amp; Data Controls</h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setConfirmAction('disconnect')}
            className="p-3.5 rounded-xl bg-[#070D1D] hover:bg-[#111C38] border border-[#1E2E52] text-left space-y-1"
          >
            <div className="text-xs font-semibold text-white">Disconnect &amp; Revoke YouTube</div>
            <div className="text-[11px] text-slate-400">
              Revoke OAuth token access and mark your connected channel disconnected.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('videos')}
            className="p-3.5 rounded-xl bg-[#070D1D] hover:bg-[#111C38] border border-[#1E2E52] text-left space-y-1"
          >
            <div className="text-xs font-semibold text-white">Delete Imported Metadata</div>
            <div className="text-[11px] text-slate-400">
              Remove all imported channel and external video records from your library.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('collections')}
            className="p-3.5 rounded-xl bg-[#070D1D] hover:bg-[#111C38] border border-[#1E2E52] text-left space-y-1"
          >
            <div className="text-xs font-semibold text-white">Delete Saved Collections</div>
            <div className="text-[11px] text-slate-400">
              Permanently remove all custom collections and their video lists.
            </div>
          </button>

          <button
            type="button"
            onClick={() => setConfirmAction('account')}
            className="p-3.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-left space-y-1"
          >
            <div className="text-xs font-semibold text-red-300 flex items-center gap-1.5">
              <Trash2 className="w-3.5 h-3.5" />
              Reset ViewSync Workspace Data
            </div>
            <div className="text-[11px] text-red-200/70">
              Wipe all saved ViewSync library records, collections, history, and reset workspace state.
            </div>
          </button>
        </div>
      </section>

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1328] border border-red-500/40 rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5 text-red-400">
              <AlertTriangle className="w-5 h-5" />
              <h3 className="text-base font-semibold text-white">Confirm Action</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {confirmAction === 'disconnect' &&
                'Are you sure you want to disconnect your YouTube channel and revoke your active OAuth token?'}
              {confirmAction === 'videos' &&
                'This will permanently delete all imported video metadata from your ViewSync library. Your YouTube videos on YouTube itself are unaffected.'}
              {confirmAction === 'collections' &&
                'This will permanently delete all your saved collections and their video lists.'}
              {confirmAction === 'account' &&
                'This will permanently erase your ViewSync library, collections, workspaces, and viewing history.'}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                disabled={busyPrivacy}
                className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executePrivacyAction}
                disabled={busyPrivacy}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {busyPrivacy ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
