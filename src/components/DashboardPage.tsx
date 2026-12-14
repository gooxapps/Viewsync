import { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Cloud,
  MonitorPlay,
  Plus,
  RefreshCw,
  Search,
  Server,
  Square,
} from 'lucide-react';
import type {
  CloudMachineRecord,
  CloudProviderPublic,
  ConnectedChannel,
  GridLayoutId,
  LibraryVideo,
  PlayerRuntimeState,
  SavedWorkspace,
  SyncHistoryEntry,
  UserSettings,
  VideoCollection,
  WorkspaceSlot,
} from '../types/viewsync.ts';
import type { ResourcePreferences } from '../lib/resourceManager.ts';
import type { NetworkMonitorController } from '../lib/useNetworkMonitor.ts';
import { formatMiB } from '../lib/cloudApi.ts';
import { ChannelCard } from './ChannelCard.tsx';
import { MultiViewStudio } from './MultiViewStudio.tsx';
import { AddVideosPage } from './AddVideosPage.tsx';

interface DashboardPageProps {
  channel: ConnectedChannel | null;
  oauthSessionConnected: boolean;
  syncingChannel: boolean;
  connectingChannel: boolean;
  libraryVideos: LibraryVideo[];
  collections: VideoCollection[];
  workspaces: SavedWorkspace[];
  syncHistory: SyncHistoryEntry[];
  slots: WorkspaceSlot[];
  layout: GridLayoutId;
  customColumns: number;
  activePlayerLimit: number;
  masterVolume: number;
  playbackSpeed: number;
  settings: UserSettings;
  resourcePrefs: ResourcePreferences;
  networkMonitor: NetworkMonitorController;
  protectionPausedIds: Record<string, string>;
  onProtectionPauseChange: (
    updater: (prev: Record<string, string>) => Record<string, string>,
  ) => void;
  runtimeStates: PlayerRuntimeState[];
  onConnectChannel: () => void;
  onSyncChannel: () => void;
  onDisconnectChannel: () => void;
  onRefreshLibrary: () => void;
  onAddToMultiView: (videos: LibraryVideo[]) => void;
  onImportResolvedVideos: (
    videos: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<{ added: number; updated: number }>;
  onLoadCollectionIntoStudio: (collectionId: string) => void;
  onNavigateCollections: () => void;
  onNavigateLibrary: () => void;
  onOpenNetworkMonitor: () => void;
  onOpenSessionManager: () => void;
  onLayoutChange: (layout: GridLayoutId) => void;
  onCustomColumnsChange: (cols: number) => void;
  onActiveLimitChange: (limit: number) => void;
  onMasterVolumeChange: (vol: number) => void;
  onSpeedChange: (speed: number) => void;
  onUpdateResourcePrefs: (patch: Partial<ResourcePreferences>) => void;
  onUpdateSlots: (updater: (prev: WorkspaceSlot[]) => WorkspaceSlot[]) => void;
  onRuntimeReport: (states: PlayerRuntimeState[]) => void;
  onSaveWorkspace: (name: string) => Promise<void>;
  onLoadWorkspace: (workspace: SavedWorkspace) => void;
  onRecordHistory: (slot: WorkspaceSlot) => void;
  onAddQuickUrl: (url: string) => Promise<void>;
  onRequestDuplicateUrl: (url: string) => void;
  onDuplicateVideo: (video: LibraryVideo) => void;
  onOpenChannelSearch: (initialQuery?: string) => void;
  onOpenRemoteBrowser?: () => void;
  cloudProvider: CloudProviderPublic | null;
  cloudMachines: CloudMachineRecord[];
  cloudLoading?: boolean;
  onRefreshCloud: () => Promise<void>;
  onOpenCloudSettings: () => void;
  onOpenCloudManager: () => void;
  onOpenCreateCloudMachine: () => void;
  onOpenRemoteDesktop: (machineId: string) => void;
}

export function DashboardPage({
  channel,
  oauthSessionConnected,
  syncingChannel,
  connectingChannel,
  libraryVideos,
  collections,
  workspaces,
  slots,
  layout,
  customColumns,
  activePlayerLimit,
  masterVolume,
  playbackSpeed,
  settings,
  resourcePrefs,
  networkMonitor,
  protectionPausedIds,
  onProtectionPauseChange,
  onConnectChannel,
  onSyncChannel,
  onDisconnectChannel,
  onRefreshLibrary,
  onAddToMultiView,
  onImportResolvedVideos,
  onLoadCollectionIntoStudio,
  onNavigateLibrary,
  onOpenNetworkMonitor,
  onOpenSessionManager,
  onLayoutChange,
  onCustomColumnsChange,
  onActiveLimitChange,
  onMasterVolumeChange,
  onSpeedChange,
  onUpdateResourcePrefs,
  onUpdateSlots,
  onRuntimeReport,
  onSaveWorkspace,
  onLoadWorkspace,
  onRecordHistory,
  onAddQuickUrl,
  onRequestDuplicateUrl,
  onDuplicateVideo,
  onOpenChannelSearch,
  onOpenRemoteBrowser,
  cloudProvider,
  cloudMachines,
  cloudLoading = false,
  onRefreshCloud,
  onOpenCloudSettings,
  onOpenCloudManager,
  onOpenCreateCloudMachine,
  onOpenRemoteDesktop,
}: DashboardPageProps) {
  const [libSearch, setLibSearch] = useState('');
  const [libType, setLibType] = useState<'all' | 'video' | 'short' | 'live'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const filteredCompact = useMemo(() => {
    const q = libSearch.trim().toLowerCase();
    return libraryVideos
      .filter((v) => {
        if (libType !== 'all' && v.videoType !== libType) return false;
        if (q && !`${v.title} ${v.channelTitle || ''}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .slice(0, 25);
  }, [libraryVideos, libSearch, libType]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleAddSelected = () => {
    const chosen = libraryVideos.filter((v) => selectedIds.has(v.youtubeId));
    if (chosen.length > 0) {
      onAddToMultiView(chosen);
      setSelectedIds(new Set());
    }
  };

  const toggleSelectAll = () => {
    if (selectedIds.size > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredCompact.map((v) => v.youtubeId)));
    }
  };

  return (
    <div className="space-y-4">
      {/* Full-Width Multi-View Player Workspace */}
      <MultiViewStudio
        slots={slots}
        layout={layout}
        customColumns={customColumns}
        activePlayerLimit={activePlayerLimit}
        masterVolume={masterVolume}
        playbackSpeed={playbackSpeed}
        settings={settings}
        resourcePrefs={resourcePrefs}
        networkMonitor={networkMonitor}
        protectionPausedIds={protectionPausedIds}
        onProtectionPauseChange={onProtectionPauseChange}
        libraryVideos={libraryVideos}
        workspaces={workspaces}
        embedded
        onLayoutChange={onLayoutChange}
        onCustomColumnsChange={onCustomColumnsChange}
        onActiveLimitChange={onActiveLimitChange}
        onMasterVolumeChange={onMasterVolumeChange}
        onSpeedChange={onSpeedChange}
        onUpdateResourcePrefs={onUpdateResourcePrefs}
        onUpdateSlots={onUpdateSlots}
        onRuntimeReport={onRuntimeReport}
        onSaveWorkspace={onSaveWorkspace}
        onLoadWorkspace={onLoadWorkspace}
        onRecordHistory={onRecordHistory}
        onOpenLibrary={onNavigateLibrary}
        onOpenNetworkMonitor={onOpenNetworkMonitor}
        onOpenSessionManager={onOpenSessionManager}
        onOpenRemoteBrowser={onOpenRemoteBrowser}
        onAddQuickUrl={onAddQuickUrl}
        onRequestDuplicateUrl={onRequestDuplicateUrl}
        onDuplicateVideo={onDuplicateVideo}
      />

      {/* Remote Cloud Browser (InstaBox) Strip — Always Visible on Dashboard */}
      <section className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Cloud className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-white">
                  Remote Cloud Browser (InstaBox)
                </h2>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                    cloudProvider?.status === 'connected'
                      ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                      : 'bg-[#070D1D] border-[#1E2E52] text-slate-400'
                  }`}
                >
                  {cloudProvider?.status === 'connected'
                    ? `Connected · ${cloudProvider.orgName || cloudProvider.accountName || 'Account Ready'}`
                    : 'Not Connected'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {cloudProvider?.status === 'connected'
                  ? cloudMachines.length === 0
                    ? 'Step 2: Create a remote Linux Chromium machine below (with cost confirmation), then click Open Remote Browser to browse inside ViewSync.'
                    : `${cloudMachines.length} cloud machine${cloudMachines.length === 1 ? '' : 's'} · ${
                        cloudMachines.filter((m) => m.state === 'running').length
                      } running · Month spend: $${(cloudProvider.usage?.costUSD ?? 0).toFixed(2)}`
                  : 'Connect your InstaBox API key to run private remote Linux Chromium browsers inside ViewSync.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {cloudProvider?.status === 'connected' ? (
              <>
                <button
                  type="button"
                  onClick={() => void onRefreshCloud()}
                  disabled={cloudLoading}
                  className="h-8 px-2.5 rounded-xl bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs text-slate-300 inline-flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${cloudLoading ? 'animate-spin' : ''}`} />
                  Sync
                </button>
                <button
                  type="button"
                  onClick={onOpenCloudManager}
                  className="h-8 px-3 rounded-xl bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
                >
                  <Server className="w-3.5 h-3.5" />
                  Cloud Manager
                </button>
                <button
                  type="button"
                  onClick={onOpenCreateCloudMachine}
                  className="h-8 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {cloudMachines.length === 0 ? 'Create Cloud Browser' : 'New Machine'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenCloudSettings}
                className="h-8 px-3.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Cloud className="w-3.5 h-3.5" />
                Connect InstaBox API Key
              </button>
            )}
          </div>
        </div>

        {cloudProvider?.status === 'connected' && cloudMachines.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 pt-1">
            {cloudMachines.slice(0, 6).map((m) => (
              <div
                key={m.externalId}
                className="flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-[#070D1D] border border-[#162340]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-white truncate">{m.name}</span>
                    <span
                      className={`text-[10px] font-medium capitalize px-1.5 py-0.5 rounded border ${
                        m.state === 'running'
                          ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
                          : m.state === 'suspended'
                            ? 'text-amber-300 bg-amber-500/10 border-amber-500/30'
                            : 'text-slate-300 bg-slate-500/10 border-slate-500/30'
                      }`}
                    >
                      {m.state}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono-num truncate mt-0.5">
                    {m.vcpus} vCPU · {formatMiB(m.memMiB)} · ${m.hourlyCostUsd.toFixed(4)}/hr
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
      </section>

      {/* Streamlined Lower Utility Row (Add Videos · Channel Search · Library Quick-Pick) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        <AddVideosPage
          compact
          libraryVideos={libraryVideos}
          collections={collections}
          channelConnected={oauthSessionConnected}
          syncingChannel={syncingChannel}
          onImportResolvedVideos={onImportResolvedVideos}
          onSyncChannel={onSyncChannel}
          onConnectChannel={onConnectChannel}
          onAddToMultiView={onAddToMultiView}
          onLoadCollectionIntoStudio={onLoadCollectionIntoStudio}
          onRequestDuplicateUrl={onRequestDuplicateUrl}
          onDuplicateVideo={onDuplicateVideo}
          onOpenChannelSearch={onOpenChannelSearch}
          onOpenLibrary={onNavigateLibrary}
        />

        <ChannelCard
          channel={channel}
          oauthSessionConnected={oauthSessionConnected}
          syncing={syncingChannel}
          connecting={connectingChannel}
          onConnect={onConnectChannel}
          onSync={onSyncChannel}
          onDisconnect={onDisconnectChannel}
          onSearchChannel={() => onOpenChannelSearch('')}
        />

        {/* Compact Library Quick-Pick */}
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Your Video Library</h3>
              <button
                type="button"
                onClick={onRefreshLibrary}
                className="text-xs text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={libSearch}
                  onChange={(e) => setLibSearch(e.target.value)}
                  placeholder="Search saved videos..."
                  className="w-full h-8 pl-8 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-[#070D1D] border border-[#1A2744]">
                {(['all', 'video', 'short'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setLibType(t)}
                    className={`px-2 py-1 rounded-lg text-[10px] font-medium transition-colors ${
                      libType === t ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {t === 'all' ? 'All' : t === 'video' ? 'Vid' : 'Shorts'}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
              {filteredCompact.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#070D1D] border border-[#162340] text-center text-xs text-slate-400">
                  No videos in your library yet. Search a channel name or paste links to begin.
                </div>
              ) : (
                filteredCompact.map((v) => {
                  const isSel = selectedIds.has(v.youtubeId);
                  return (
                    <div
                      key={v.youtubeId}
                      className={`flex items-center gap-2 p-1.5 rounded-xl border transition-colors ${
                        isSel
                          ? 'bg-blue-600/15 border-blue-500/50'
                          : 'bg-[#070D1D] border-[#162340] hover:border-[#24396B]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSelect(v.youtubeId)}
                        aria-label={`Select ${v.title}`}
                        className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          isSel
                            ? 'bg-blue-600 border-blue-400 text-white'
                            : 'border-slate-600 text-transparent hover:border-slate-400'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDuplicateVideo(v)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left group"
                        title="Click to pick how many copies to watch"
                      >
                        <img
                          src={v.thumbnailUrl}
                          alt={v.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-14 h-9 rounded-lg object-cover shrink-0 bg-slate-900"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-white group-hover:text-cyan-300 truncate transition-colors">
                            {v.title}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono-num truncate">
                            {v.channelTitle || 'YouTube'}
                            {v.duration ? ` · ${v.duration}` : ''}
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={handleAddSelected}
              disabled={selectedIds.size === 0}
              className="flex-1 py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Watch ({selectedIds.size})
            </button>
            <button
              type="button"
              onClick={toggleSelectAll}
              disabled={filteredCompact.length === 0}
              className="py-2 px-2.5 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1"
            >
              {selectedIds.size > 0 ? <Square className="w-3.5 h-3.5" /> : <CheckSquare className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={onNavigateLibrary}
              className="py-2 px-2.5 rounded-xl bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs font-medium text-cyan-300 whitespace-nowrap"
            >
              Full Library
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
