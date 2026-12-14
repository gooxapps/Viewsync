import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, updateProfile, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { auth, authFetch, logOut, readJsonResponse, signInWithGoogle } from './lib/firebase.ts';
import {
  addNotification,
  addVideosToCollection,
  clearViewingHistory,
  createCollectionWithVideos,
  DEFAULT_USER_SETTINGS,
  deleteAllUserCollections,
  deleteCollectionById,
  deleteLibraryVideos,
  deleteWorkspaceById,
  ensureUserProfileAndSettings,
  fetchChannels,
  fetchCollectionItems,
  fetchCollections,
  fetchLibraryVideos,
  fetchNotifications,
  fetchSyncHistory,
  fetchViewingHistory,
  fetchWorkspaces,
  logSyncHistory,
  markChannelDisconnected,
  markNotificationRead,
  recordViewingHistory,
  removeVideoFromCollection,
  saveWorkspace,
  syncNonSecretCloudProviderMeta,
  updateCollectionMeta,
  updateUserProfileData,
  updateUserSettingsData,
  upsertConnectedChannel,
  upsertLibraryVideosBatch,
} from './lib/firestoreService.ts';
import { createCloudMachine, fetchCloudDashboard, fetchCloudState } from './lib/cloudApi.ts';
import {
  addLocalNotification,
  addLocalVideosToCollection,
  clearLocalHistory,
  createLocalCollection,
  deleteAllLocalCollections,
  deleteLocalCollection,
  deleteLocalVideos,
  deleteLocalWorkspace,
  disconnectLocalChannel,
  getLocalCollectionItems,
  loadLocalStore,
  logLocalSync,
  markLocalNotificationRead,
  recordLocalHistory,
  removeLocalVideoFromCollection,
  resetLocalStore,
  saveLocalWorkspace,
  updateLocalCollectionMeta,
  updateLocalProfile,
  updateLocalSettings,
  upsertLocalChannel,
  upsertLocalVideos,
  type LocalWorkspaceStore,
} from './lib/localStore.ts';
import {
  loadResourcePreferences,
  saveResourcePreferences,
  type ResourcePreferences,
} from './lib/resourceManager.ts';
import { useNetworkMonitor } from './lib/useNetworkMonitor.ts';
import type {
  CloudCostHistoryEntry,
  CloudMachineRecord,
  CloudOperationRecord,
  CloudProviderPublic,
  CloudSessionRecord,
  CloudSnapshotInfo,
  CloudTemplateInfo,
  CloudUserSettings,
  ConnectedChannel,
  GridLayoutId,
  LibraryVideo,
  PageId,
  PlayerRuntimeState,
  SavedWorkspace,
  SyncHistoryEntry,
  UserNotification,
  UserProfile,
  UserSettings,
  VideoCollection,
  ViewingHistoryEntry,
  WorkspaceSlot,
  YouTubeConfigStatus,
} from './types/viewsync.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { TopBar } from './components/TopBar.tsx';
import { DashboardPage } from './components/DashboardPage.tsx';
import { MultiViewStudio } from './components/MultiViewStudio.tsx';
import { LibraryPage } from './components/LibraryPage.tsx';
import { AddVideosPage } from './components/AddVideosPage.tsx';
import { CollectionsPage } from './components/CollectionsPage.tsx';
import { HistoryPage } from './components/HistoryPage.tsx';
import { NetworkMonitorPage } from './components/NetworkMonitorPage.tsx';
import { CloudManagerPage } from './components/CloudManagerPage.tsx';
import { RemoteDesktopPage } from './components/RemoteDesktopPage.tsx';
import { RemoteSessionsPage } from './components/RemoteSessionsPage.tsx';
import { SettingsPage } from './components/SettingsPage.tsx';
import { ProfilePage } from './components/ProfilePage.tsx';
import { HelpSupportPage } from './components/HelpSupportPage.tsx';
import { YouTubeSetupModal } from './components/YouTubeSetupModal.tsx';
import { UpgradeModal } from './components/UpgradeModal.tsx';
import { PlaybackSessionManagerModal } from './components/PlaybackSessionManagerModal.tsx';
import {
  DuplicateVideoModal,
  type DuplicateLaunchOptions,
} from './components/DuplicateVideoModal.tsx';
import { ChannelSearchModal } from './components/ChannelSearchModal.tsx';
import { CreateMachineModal } from './components/CreateMachineModal.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { ViewSyncLogo } from './components/ViewSyncLogo.tsx';

function ViewSyncWorkspace() {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [settings, setSettings] = useState<UserSettings>({
    ownerId: 'local_workspace',
    ...DEFAULT_USER_SETTINGS,
  });

  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [splashShown, setSplashShown] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const [channels, setChannels] = useState<ConnectedChannel[]>([]);
  const [oauthSessionConnected, setOauthSessionConnected] = useState(false);
  const [ytConfig, setYtConfig] = useState<YouTubeConfigStatus>({
    oauthConfigured: false,
    apiKeyConfigured: false,
    callbackUrl: '',
  });

  const [libraryVideos, setLibraryVideos] = useState<LibraryVideo[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [collections, setCollections] = useState<VideoCollection[]>([]);
  const [workspaces, setWorkspaces] = useState<SavedWorkspace[]>([]);
  const [viewingHistory, setViewingHistory] = useState<ViewingHistoryEntry[]>([]);
  const [syncHistory, setSyncHistory] = useState<SyncHistoryEntry[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);

  // Studio State
  const [slots, setSlots] = useState<WorkspaceSlot[]>([]);
  const [layout, setLayout] = useState<GridLayoutId>('4');
  const [customColumns, setCustomColumns] = useState(2);
  const [activePlayerLimit, setActivePlayerLimit] = useState(4);
  const [masterVolume, setMasterVolume] = useState(80);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [runtimeStates, setRuntimeStates] = useState<PlayerRuntimeState[]>([]);
  const [protectionPausedIds, setProtectionPausedIds] = useState<Record<string, string>>({});
  const [resourcePrefs, setResourcePrefs] = useState<ResourcePreferences>(() =>
    loadResourcePreferences(),
  );
  const networkMonitor = useNetworkMonitor({ runtimeStates, activePlayerLimit });

  // UI & OAuth states
  const [connectingChannel, setConnectingChannel] = useState(false);
  const [syncingChannel, setSyncingChannel] = useState(false);
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [upgradeModalOpen, setUpgradeModalOpen] = useState(false);
  const [sessionManagerOpen, setSessionManagerOpen] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    rawInput: string | null;
    preResolvedVideo: LibraryVideo | null;
  } | null>(null);
  const [channelSearchModal, setChannelSearchModal] = useState<{
    open: boolean;
    initialQuery: string;
  }>({ open: false, initialQuery: '' });
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  );
  const [systemHealthy, setSystemHealthy] = useState(true);

  // InstaBox Remote Cloud Browser State (keys never stored client-side)
  const [cloudProvider, setCloudProvider] = useState<CloudProviderPublic | null>(null);
  const [cloudEncryptionPersistent, setCloudEncryptionPersistent] = useState(true);
  const [cloudTemplates, setCloudTemplates] = useState<CloudTemplateInfo[]>([]);
  const [cloudSnapshots, setCloudSnapshots] = useState<CloudSnapshotInfo[]>([]);
  const [cloudMachines, setCloudMachines] = useState<CloudMachineRecord[]>([]);
  const [cloudSessions, setCloudSessions] = useState<CloudSessionRecord[]>([]);
  const [cloudOperations, setCloudOperations] = useState<CloudOperationRecord[]>([]);
  const [cloudCostHistory, setCloudCostHistory] = useState<CloudCostHistoryEntry[]>([]);
  const [cloudSettings, setCloudSettings] = useState<CloudUserSettings>({
    ownerId: 'local_workspace',
    monthlySpendLimitUsd: 25,
    warningThresholdPct: 80,
    defaultAutoPauseSeconds: 600,
    autoStopOnSessionClose: true,
    autoCleanupIdleMinutes: 30,
    updatedAt: new Date().toISOString(),
  });
  const [cloudLoading, setCloudLoading] = useState(false);
  const [preselectedCloudMachineId, setPreselectedCloudMachineId] = useState<string | null>(null);
  const [autoLaunchDesktopNonce, setAutoLaunchDesktopNonce] = useState(0);
  const [createCloudMachineOpen, setCreateCloudMachineOpen] = useState(false);
  const [activeRemoteSession, setActiveRemoteSession] = useState<CloudSessionRecord | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const primaryChannel = channels[0] || null;

  const showBanner = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setBanner({ type, text });
  }, []);

  const refreshCloudStateOnly = useCallback(async () => {
    try {
      const st = await fetchCloudState();
      setCloudProvider(st.provider);
      setCloudEncryptionPersistent(st.encryptionPersistent);
      setCloudSettings(st.settings);
      setCloudMachines(st.machines);
      setCloudSessions(st.sessions);
      setCloudOperations(st.operations);
      setCloudCostHistory(st.costHistory);
      if (st.provider?.status === 'connected') {
        fetchCloudDashboard()
          .then((dash) => {
            setCloudProvider(dash.provider);
            setCloudTemplates(dash.templates);
            setCloudSnapshots(dash.snapshots);
            setCloudMachines(dash.machines);
            setCloudSessions(dash.sessions);
            setCloudOperations(dash.operations);
            setCloudCostHistory(dash.costHistory);
            setCloudSettings(dash.settings);
          })
          .catch(() => {
            // keep local cached state if dashboard refresh fails transiently
          });
      }
    } catch {
      // non-blocking initial cloud load
    }
  }, []);

  const refreshCloudDashboard = useCallback(async () => {
    setCloudLoading(true);
    try {
      const dash = await fetchCloudDashboard();
      setCloudProvider(dash.provider);
      setCloudTemplates(dash.templates);
      setCloudSnapshots(dash.snapshots);
      setCloudMachines(dash.machines);
      setCloudSessions(dash.sessions);
      setCloudOperations(dash.operations);
      setCloudCostHistory(dash.costHistory);
      setCloudSettings(dash.settings);
    } catch (err) {
      showBanner(
        'error',
        err instanceof Error ? err.message : 'Unable to refresh InstaBox cloud status.',
      );
      await refreshCloudStateOnly();
    } finally {
      setCloudLoading(false);
    }
  }, [refreshCloudStateOnly, showBanner]);

  const openInstaBoxSettings = useCallback(() => {
    setActivePage('settings');
    window.setTimeout(() => {
      document
        .getElementById('cloud-infrastructure-instabox')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, []);

  const openRemoteDesktopForMachine = useCallback((machineId: string) => {
    setPreselectedCloudMachineId(machineId);
    setAutoLaunchDesktopNonce((n) => n + 1);
    setActivePage('remote-desktop');
  }, []);

  const openCreateCloudMachineModal = useCallback(() => {
    if (!cloudProvider || cloudProvider.status !== 'connected') {
      openInstaBoxSettings();
      return;
    }
    if (cloudTemplates.length === 0) {
      void refreshCloudDashboard();
    }
    setCreateCloudMachineOpen(true);
  }, [cloudProvider, cloudTemplates.length, openInstaBoxSettings, refreshCloudDashboard]);

  const openRemoteBrowserSmart = useCallback(() => {
    if (!cloudProvider || cloudProvider.status !== 'connected') {
      openInstaBoxSettings();
      return;
    }
    if (cloudMachines.length > 0) {
      const preferred = cloudMachines.find((m) => m.state === 'running') || cloudMachines[0];
      openRemoteDesktopForMachine(preferred.externalId);
      return;
    }
    openCreateCloudMachineModal();
  }, [cloudProvider, cloudMachines, openInstaBoxSettings, openRemoteDesktopForMachine, openCreateCloudMachineModal]);

  const handleUpdateResourcePrefs = useCallback((patch: Partial<ResourcePreferences>) => {
    setResourcePrefs((prev) => {
      const next = { ...prev, ...patch };
      saveResourcePreferences(next);
      return next;
    });
  }, []);

  const applyLocalStore = useCallback((store: LocalWorkspaceStore) => {
    setProfile(store.profile);
    setSettings(store.settings);
    setChannels(store.channels);
    setLibraryVideos(store.videos);
    setCollections(store.collections);
    setWorkspaces(store.workspaces);
    setViewingHistory(store.history);
    setSyncHistory(store.syncHistory);
    setNotifications(store.notifications);
  }, []);

  const refreshAllData = useCallback(
    async (activeUser: User | null) => {
      setLoadingLibrary(true);
      try {
        if (activeUser) {
          const [ch, vids, cols, wss, hist, syncs, notifs] = await Promise.all([
            fetchChannels(activeUser.uid),
            fetchLibraryVideos(activeUser.uid),
            fetchCollections(activeUser.uid),
            fetchWorkspaces(activeUser.uid),
            fetchViewingHistory(activeUser.uid),
            fetchSyncHistory(activeUser.uid),
            fetchNotifications(activeUser.uid),
          ]);
          setChannels(ch);
          setLibraryVideos(vids);
          setCollections(cols);
          setWorkspaces(wss);
          setViewingHistory(hist);
          setSyncHistory(syncs);
          setNotifications(notifs);
        } else {
          const store = loadLocalStore();
          applyLocalStore(store);
        }
      } finally {
        setLoadingLibrary(false);
      }
    },
    [applyLocalStore],
  );

  const checkYouTubeSessionStatus = useCallback(async () => {
    try {
      const cfgResp = await fetch('/api/youtube/config-status');
      if (cfgResp.ok) {
        const cfg = await readJsonResponse<YouTubeConfigStatus>(cfgResp);
        setYtConfig(cfg);
      }
      const stResp = await authFetch('/api/youtube/status');
      if (stResp.ok) {
        const st = await readJsonResponse<{ connected: boolean }>(stResp);
        setOauthSessionConnected(st.connected);
      }
      setSystemHealthy(true);
    } catch {
      setSystemHealthy(false);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      try {
        if (nextUser) {
          const { profile: prof, settings: userSet } = await ensureUserProfileAndSettings(nextUser);
          setProfile(prof);
          setSettings(userSet);
          setLayout(userSet.defaultLayout);
          setPlaybackSpeed(userSet.defaultSpeed);
          setMasterVolume(userSet.defaultVolume);
          setActivePlayerLimit(userSet.defaultPlayerLimit);
          await Promise.all([
            refreshAllData(nextUser),
            checkYouTubeSessionStatus(),
            refreshCloudStateOnly(),
          ]);
        } else {
          const local = loadLocalStore();
          applyLocalStore(local);
          setLayout(local.settings.defaultLayout);
          setPlaybackSpeed(local.settings.defaultSpeed);
          setMasterVolume(local.settings.defaultVolume);
          setActivePlayerLimit(local.settings.defaultPlayerLimit);
          await Promise.all([checkYouTubeSessionStatus(), refreshCloudStateOnly()]);
        }
      } catch (err) {
        console.error('Initialization error:', err);
        const local = loadLocalStore();
        applyLocalStore(local);
      } finally {
        setReady(true);
      }
    });
    return unsub;
  }, [refreshAllData, checkYouTubeSessionStatus, applyLocalStore, refreshCloudStateOnly]);

  useEffect(() => {
    if (
      activePage === 'cloud' ||
      activePage === 'remote-desktop' ||
      activePage === 'sessions' ||
      activePage === 'settings'
    ) {
      refreshCloudDashboard();
    }
  }, [activePage, refreshCloudDashboard]);

  const stopPopupPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const handleSyncChannel = useCallback(async () => {
    setSyncingChannel(true);
    try {
      const resp = await authFetch('/api/youtube/sync', {
        method: 'POST',
        body: JSON.stringify({ maxPages: 50 }),
      });
      const data = await readJsonResponse<{
        channel?: {
          channelId: string;
          title: string;
          customUrl: string;
          thumbnailUrl: string;
          subscriberCount: number;
          videoCount: number;
          uploadsPlaylistId: string;
        };
        videos?: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>;
        pagesFetched?: number;
        truncated?: boolean;
        error?: string;
        needsReconnect?: boolean;
      }>(resp);

      if (!resp.ok || !data.channel || !data.videos) {
        if (data.needsReconnect) {
          setOauthSessionConnected(false);
        }
        throw new Error(data.error || 'Failed to sync YouTube channel');
      }

      if (user) {
        await upsertConnectedChannel(user.uid, {
          ...data.channel,
          status: 'connected',
        });

        const existingIds = new Set(libraryVideos.map((v) => v.youtubeId));
        const { added, updated } = await upsertLibraryVideosBatch(
          user.uid,
          data.videos,
          existingIds,
        );

        await logSyncHistory(user.uid, {
          channelId: data.channel.channelId,
          channelTitle: data.channel.title,
          videosFetched: data.videos.length,
          newVideosAdded: added,
          status: data.truncated ? 'partial' : 'success',
        });

        await addNotification(user.uid, {
          title: 'YouTube Channel Synced',
          message: `Retrieved ${data.videos.length} videos across ${data.pagesFetched || 1} page(s). ${added} new, ${updated} updated.`,
          type: 'success',
        });

        await refreshAllData(user);
        showBanner(
          'success',
          `Synced ${data.channel.title}: ${data.videos.length} videos retrieved (${added} new).`,
        );
      } else {
        upsertLocalChannel({ ...data.channel, status: 'connected' });
        const { added, updated } = upsertLocalVideos(data.videos);
        logLocalSync({
          channelId: data.channel.channelId,
          channelTitle: data.channel.title,
          videosFetched: data.videos.length,
          newVideosAdded: added,
          status: data.truncated ? 'partial' : 'success',
        });
        const finalStore = addLocalNotification({
          title: 'YouTube Channel Synced',
          message: `Retrieved ${data.videos.length} videos across ${data.pagesFetched || 1} page(s). ${added} new, ${updated} updated.`,
          type: 'success',
        });
        applyLocalStore(finalStore);
        showBanner(
          'success',
          `Synced ${data.channel.title}: ${data.videos.length} videos retrieved (${added} new).`,
        );
      }

      setOauthSessionConnected(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Channel sync failed.';
      showBanner('error', msg);
      if (primaryChannel) {
        if (user) {
          await logSyncHistory(user.uid, {
            channelId: primaryChannel.channelId,
            channelTitle: primaryChannel.title,
            videosFetched: 0,
            newVideosAdded: 0,
            status: 'failed',
            errorMessage: msg,
          });
        } else {
          applyLocalStore(
            logLocalSync({
              channelId: primaryChannel.channelId,
              channelTitle: primaryChannel.title,
              videosFetched: 0,
              newVideosAdded: 0,
              status: 'failed',
              errorMessage: msg,
            }),
          );
        }
      }
    } finally {
      setSyncingChannel(false);
    }
  }, [user, libraryVideos, primaryChannel, refreshAllData, applyLocalStore, showBanner]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPopupPolling();
        popupRef.current = null;
        setConnectingChannel(false);
        setOauthSessionConnected(true);
        handleSyncChannel();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPopupPolling();
        popupRef.current = null;
        setConnectingChannel(false);
        showBanner('error', event.data?.error || 'YouTube authorization was cancelled or failed.');
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      stopPopupPolling();
    };
  }, [handleSyncChannel, showBanner]);

  const handleConnectChannel = async () => {
    setConnectingChannel(true);
    try {
      const resp = await authFetch('/api/youtube/auth/url');
      const data = await readJsonResponse<{
        url?: string;
        needsSetup?: boolean;
        callbackUrl?: string;
        error?: string;
      }>(resp);

      if (!resp.ok || !data.url) {
        setConnectingChannel(false);
        if (data.needsSetup) {
          if (data.callbackUrl) {
            setYtConfig((prev) => ({ ...prev, callbackUrl: data.callbackUrl! }));
          }
          setSetupModalOpen(true);
          return;
        }
        throw new Error(data.error || 'Failed to initiate YouTube OAuth.');
      }

      const popup = window.open(data.url, 'youtube_oauth_popup', 'width=600,height=720');
      if (!popup) {
        setConnectingChannel(false);
        showBanner('error', 'Popup was blocked by your browser. Please allow popups for ViewSync.');
        return;
      }

      popupRef.current = popup;
      stopPopupPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPopupPolling();
        popupRef.current = null;
        setConnectingChannel(false);
        try {
          const stResp = await authFetch('/api/youtube/status');
          if (stResp.ok) {
            const st = await readJsonResponse<{ connected: boolean }>(stResp);
            if (st.connected) {
              setOauthSessionConnected(true);
              handleSyncChannel();
            }
          }
        } catch {
          // ignore status probe failure after manual close
        }
      }, 500);
    } catch (err) {
      setConnectingChannel(false);
      showBanner('error', err instanceof Error ? err.message : 'Unable to connect YouTube channel.');
    }
  };

  const handleDisconnectChannel = async () => {
    try {
      await authFetch('/api/youtube/disconnect', { method: 'POST' });
      setOauthSessionConnected(false);
      if (primaryChannel) {
        if (user) {
          await markChannelDisconnected(user.uid, primaryChannel.channelId);
          await refreshAllData(user);
        } else {
          applyLocalStore(disconnectLocalChannel(primaryChannel.channelId));
        }
      }
      showBanner('info', 'YouTube channel disconnected and OAuth access revoked.');
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'Failed to disconnect channel.');
    }
  };

  const handleImportResolvedVideos = async (
    newVideos: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) => {
    if (user) {
      const existingIds = new Set(libraryVideos.map((v) => v.youtubeId));
      const res = await upsertLibraryVideosBatch(user.uid, newVideos, existingIds);
      await addNotification(user.uid, {
        title: 'Videos Imported',
        message: `Added ${res.added} new video(s) to your ViewSync library.`,
        type: 'success',
      });
      await refreshAllData(user);
      showBanner('success', `Imported ${res.added} video(s) into your library.`);
      return res;
    }

    const { added, updated } = upsertLocalVideos(newVideos);
    const nextStore = addLocalNotification({
      title: 'Videos Imported',
      message: `Added ${added} new video(s) to your ViewSync library.`,
      type: 'success',
    });
    applyLocalStore(nextStore);
    showBanner('success', `Imported ${added} video(s) into your library.`);
    return { added, updated };
  };

  const handleAddToMultiView = (videos: LibraryVideo[], switchToStudio = false) => {
    const nextTotal = Math.min(250, slots.length + videos.length);
    setSlots((prev) => {
      const remaining = 250 - prev.length;
      if (remaining <= 0) {
        showBanner('info', 'Multi-View Studio already has 250 video slots loaded.');
        return prev;
      }
      const additions: WorkspaceSlot[] = videos.slice(0, remaining).map((v, idx) => ({
        slotId: `${v.youtubeId}_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        youtubeId: v.youtubeId,
        title: v.title,
        channelTitle: v.channelTitle,
        thumbnailUrl: v.thumbnailUrl,
        duration: v.duration,
        url: v.url,
        order: prev.length + idx,
        muted: prev.length + idx > 0,
        volume: masterVolume,
        speed: playbackSpeed,
      }));
      return [...prev, ...additions];
    });
    if (!resourcePrefs.followNetworkRules && nextTotal > activePlayerLimit) {
      setActivePlayerLimit(nextTotal);
    }
    if (switchToStudio) {
      setActivePage('studio');
    }
    showBanner('success', `Added ${Math.min(videos.length, 250)} video(s) to Multi-View Studio.`);
  };

  const handleConfirmDuplicate = async (
    video: Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>,
    count: number,
    options: DuplicateLaunchOptions,
  ) => {
    const safeCount = Math.min(Math.max(Math.floor(count), 1), 250);

    // Save video to library if not already present
    const alreadyExists = libraryVideos.some((v) => v.youtubeId === video.youtubeId);
    if (!alreadyExists) {
      if (user) {
        const existingIds = new Set(libraryVideos.map((v) => v.youtubeId));
        await upsertLibraryVideosBatch(user.uid, [{ ...video, source: 'external' }], existingIds);
        await refreshAllData(user);
      } else {
        const { store } = upsertLocalVideos([{ ...video, source: 'external' }]);
        applyLocalStore(store);
      }
    }

    const baseSlotsCount = options.replaceExisting ? 0 : slots.length;
    const room = Math.max(0, 250 - baseSlotsCount);
    const actualCount = Math.min(safeCount, room);
    const stamp = Date.now();

    const additions: WorkspaceSlot[] = Array.from({ length: actualCount }, (_, idx) => ({
      slotId: `${video.youtubeId}_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      youtubeId: video.youtubeId,
      title: actualCount > 1 ? `${video.title} (#${baseSlotsCount + idx + 1})` : video.title,
      channelTitle: video.channelTitle,
      thumbnailUrl: video.thumbnailUrl,
      duration: video.duration,
      url: video.url,
      order: baseSlotsCount + idx,
      muted: baseSlotsCount + idx > 0,
      volume: masterVolume,
      speed: playbackSpeed,
      autoplay: options.autoplay,
    }));

    const finalTotal = baseSlotsCount + actualCount;
    setSlots((prev) => (options.replaceExisting ? additions : [...prev, ...additions]));

    if (options.replaceExisting) {
      if (finalTotal === 1) setLayout('1');
      else if (finalTotal === 2) setLayout('2');
      else if (finalTotal === 3) setLayout('3');
      else if (finalTotal <= 4) setLayout('4');
      else if (finalTotal <= 6) setLayout('6');
      else if (finalTotal <= 9) setLayout('9');
      else if (finalTotal <= 12) setLayout('12');
      else {
        setLayout('custom');
        setCustomColumns(finalTotal >= 60 ? 6 : finalTotal >= 20 ? 5 : 4);
      }
    }

    if (options.activateAll || !resourcePrefs.followNetworkRules) {
      setActivePlayerLimit(Math.min(Math.max(finalTotal, 1), 250));
    }

    if (finalTotal > 4 || activePage !== 'dashboard') {
      setActivePage('studio');
    }

    showBanner(
      'success',
      `Loaded "${video.title}" × ${actualCount} in Multi-View Studio.${
        resourcePrefs.followNetworkRules && settings.performanceMode && options.activateAll && actualCount > 2
          ? ' (Eco Performance Mode in Settings is limiting active iframes to 2.)'
          : ''
      }`,
    );
  };

  const handleAddQuickUrlToStudio = async (rawUrl: string) => {
    const resp = await authFetch('/api/videos/resolve', {
      method: 'POST',
      body: JSON.stringify({ urls: [rawUrl] }),
    });
    const data = await readJsonResponse<{
      results?: Array<{
        status: string;
        reason?: string;
        video?: Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>;
      }>;
      error?: string;
    }>(resp);
    if (!resp.ok || !data.results?.[0]) {
      showBanner('error', data.error || 'Could not resolve YouTube URL.');
      return;
    }
    const item = data.results[0];
    if (!item.video) {
      showBanner('error', item.reason || 'Video is unavailable or invalid.');
      return;
    }
    if (user) {
      const existingIds = new Set(libraryVideos.map((v) => v.youtubeId));
      await upsertLibraryVideosBatch(user.uid, [{ ...item.video, source: 'external' }], existingIds);
      await refreshAllData(user);
    } else {
      const { store } = upsertLocalVideos([{ ...item.video, source: 'external' }]);
      applyLocalStore(store);
    }
    handleAddToMultiView([{ ...item.video, ownerId: user?.uid || 'local_workspace' }]);
  };

  const handleFetchCollectionItems = useCallback(
    async (collectionId: string) => {
      if (user) return fetchCollectionItems(user.uid, collectionId);
      return getLocalCollectionItems(collectionId);
    },
    [user],
  );

  const handleLoadCollectionIntoStudio = async (collectionId: string) => {
    const col = collections.find((c) => c.id === collectionId);
    const items = await handleFetchCollectionItems(collectionId);
    if (items.length === 0) {
      showBanner('info', 'This collection has no videos yet.');
      return;
    }
    const nextSlots: WorkspaceSlot[] = items.slice(0, 250).map((item, idx) => ({
      slotId: `${item.youtubeId}_${Date.now()}_${idx}`,
      youtubeId: item.youtubeId,
      title: item.title,
      channelTitle: item.channelTitle,
      thumbnailUrl: item.thumbnailUrl,
      duration: item.duration,
      url: item.url,
      order: idx,
      muted: idx > 0,
      volume: masterVolume,
      speed: playbackSpeed,
    }));
    setSlots(nextSlots);
    if (col?.preferredLayout) {
      setLayout(col.preferredLayout);
    }
    setActivePage('studio');
    showBanner('success', `Loaded "${col?.name || 'Collection'}" (${nextSlots.length} videos).`);
  };

  const handleSaveWorkspace = async (name: string) => {
    if (user) {
      await saveWorkspace(user.uid, {
        name,
        layout,
        customColumns,
        activePlayerLimit,
        playbackSpeed,
        masterVolume,
        slots,
      });
      await refreshAllData(user);
    } else {
      applyLocalStore(
        saveLocalWorkspace({
          name,
          layout,
          customColumns,
          activePlayerLimit,
          playbackSpeed,
          masterVolume,
          slots,
        }),
      );
    }
    showBanner('success', `Saved workspace "${name}".`);
  };

  const handleLoadWorkspace = (ws: SavedWorkspace) => {
    setSlots(ws.slots);
    setLayout(ws.layout);
    if (ws.customColumns) setCustomColumns(ws.customColumns);
    setActivePlayerLimit(ws.activePlayerLimit);
    setPlaybackSpeed(ws.playbackSpeed);
    setMasterVolume(ws.masterVolume);
    setActivePage('studio');
    showBanner('success', `Reopened workspace "${ws.name}".`);
  };

  const handleRecordHistory = useCallback(
    async (slot: WorkspaceSlot) => {
      const entry = {
        youtubeId: slot.youtubeId,
        title: slot.title,
        channelTitle: slot.channelTitle,
        thumbnailUrl: slot.thumbnailUrl,
        duration: slot.duration,
        layoutUsed: layout,
      };
      if (user) {
        try {
          await recordViewingHistory(user.uid, entry);
        } catch {
          // non-blocking history write
        }
      } else {
        applyLocalStore(recordLocalHistory(entry));
      }
    },
    [user, layout, applyLocalStore],
  );

  const handleOptionalGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
      showBanner('success', 'Signed in with Google Cloud Sync.');
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'Google sign-in cancelled.');
    }
  };

  const handlePauseInactivePlayers = useCallback(() => {
    const rtMap = new Map(runtimeStates.map((r) => [r.slotId, r]));
    const nextPaused: Record<string, string> = {};
    for (const slot of slots) {
      const rt = rtMap.get(slot.slotId);
      if (!rt || rt.status === 'deferred' || rt.status === 'unloaded') continue;
      if (rt.status !== 'playing') {
        nextPaused[slot.slotId] = 'Unloaded to conserve bandwidth & stability';
      }
    }
    const count = Object.keys(nextPaused).length;
    if (count > 0) {
      setProtectionPausedIds((prev) => ({ ...prev, ...nextPaused }));
      showBanner('info', `Unloaded ${count} inactive player(s) while preserving your slots.`);
    } else {
      showBanner('info', 'No inactive mounted players to unload.');
    }
    return count;
  }, [runtimeStates, slots, showBanner]);

  const handleResumeProtectedPlayers = useCallback(() => {
    const count = Object.keys(protectionPausedIds).length;
    setProtectionPausedIds({});
    if (count > 0) {
      showBanner('info', `Restored ${count} paused player slot(s).`);
    }
  }, [protectionPausedIds, showBanner]);

  const handleToggleSlotUnloaded = useCallback((slotId: string, unload: boolean) => {
    setProtectionPausedIds((prev) => {
      if (unload) {
        return { ...prev, [slotId]: 'Manually unloaded from Network Monitor' };
      }
      if (!(slotId in prev)) return prev;
      const next = { ...prev };
      delete next[slotId];
      return next;
    });
  }, []);

  const handleEndSession = useCallback(
    (clearSlots: boolean) => {
      if (clearSlots) {
        setSlots([]);
        setProtectionPausedIds({});
        showBanner('info', 'Cleared Multi-View playback session.');
      } else {
        const allPaused: Record<string, string> = {};
        for (const s of slots) {
          allPaused[s.slotId] = 'Session unloaded (slot preserved)';
        }
        setProtectionPausedIds(allPaused);
        showBanner('info', 'Unloaded all active players while keeping your workspace slots.');
      }
    },
    [slots, showBanner],
  );

  if (!ready) {
    return (
      <div className="min-h-screen bg-[#060B18] flex flex-col items-center justify-center gap-4 p-6">
        <ViewSyncLogo />
        <div className="text-xs text-slate-400">Initializing ViewSync workspace...</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#060B18] text-slate-100 flex overflow-x-hidden">
      {!splashShown && <SplashScreen onEnter={() => setSplashShown(true)} />}
      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        profile={profile}
        systemHealthy={systemHealthy}
        activePlayersCount={slots.length}
        runningCloudCount={cloudMachines.filter((m) => m.state === 'running').length}
        onUpgradeClick={() => setUpgradeModalOpen(true)}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <TopBar
          globalSearch={globalSearch}
          onGlobalSearchChange={setGlobalSearch}
          onSearchSubmit={() => setActivePage('library')}
          onOpenChannelSearch={(q) =>
            setChannelSearchModal({ open: true, initialQuery: q || '' })
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          profile={profile}
          isSignedIn={Boolean(user)}
          notifications={notifications}
          onMarkNotificationRead={async (id) => {
            if (user) {
              await markNotificationRead(user.uid, id);
              setNotifications((prev) =>
                prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
              );
            } else {
              applyLocalStore(markLocalNotificationRead(id));
            }
          }}
          onNavigate={setActivePage}
          onSignIn={handleOptionalGoogleSignIn}
          onSignOut={logOut}
          onOpenUpgrade={() => setUpgradeModalOpen(true)}
        />

        {banner && (
          <div
            className={`mx-4 md:mx-6 mt-4 px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              banner.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : banner.type === 'error'
                  ? 'bg-red-500/10 border-red-500/30 text-red-300'
                  : 'bg-blue-500/10 border-blue-500/30 text-cyan-300'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="p-1 rounded hover:bg-white/10"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 min-w-0 p-3 md:p-4 overflow-x-hidden">
          {activePage === 'dashboard' && (
            <DashboardPage
              channel={primaryChannel}
              oauthSessionConnected={oauthSessionConnected}
              syncingChannel={syncingChannel}
              connectingChannel={connectingChannel}
              libraryVideos={libraryVideos}
              collections={collections}
              workspaces={workspaces}
              syncHistory={syncHistory}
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
              onProtectionPauseChange={setProtectionPausedIds}
              runtimeStates={runtimeStates}
              onConnectChannel={handleConnectChannel}
              onSyncChannel={handleSyncChannel}
              onDisconnectChannel={handleDisconnectChannel}
              onRefreshLibrary={() => refreshAllData(user)}
              onAddToMultiView={(vids) => handleAddToMultiView(vids, false)}
              onImportResolvedVideos={handleImportResolvedVideos}
              onLoadCollectionIntoStudio={handleLoadCollectionIntoStudio}
              onNavigateCollections={() => setActivePage('collections')}
              onNavigateLibrary={() => setActivePage('library')}
              onOpenNetworkMonitor={() => setActivePage('network')}
              onOpenSessionManager={() => setSessionManagerOpen(true)}
              onLayoutChange={setLayout}
              onCustomColumnsChange={setCustomColumns}
              onActiveLimitChange={setActivePlayerLimit}
              onMasterVolumeChange={setMasterVolume}
              onSpeedChange={setPlaybackSpeed}
              onUpdateResourcePrefs={handleUpdateResourcePrefs}
              onUpdateSlots={setSlots}
              onRuntimeReport={setRuntimeStates}
              onSaveWorkspace={handleSaveWorkspace}
              onLoadWorkspace={handleLoadWorkspace}
              onRecordHistory={handleRecordHistory}
              onAddQuickUrl={handleAddQuickUrlToStudio}
              onRequestDuplicateUrl={(rawInput) =>
                setDuplicatePrompt({ rawInput, preResolvedVideo: null })
              }
              onDuplicateVideo={(video) =>
                setDuplicatePrompt({ rawInput: null, preResolvedVideo: video })
              }
              onOpenChannelSearch={(q) =>
                setChannelSearchModal({ open: true, initialQuery: q || '' })
              }
              onOpenRemoteBrowser={openRemoteBrowserSmart}
              cloudProvider={cloudProvider}
              cloudMachines={cloudMachines}
              cloudLoading={cloudLoading}
              onRefreshCloud={refreshCloudDashboard}
              onOpenCloudSettings={openInstaBoxSettings}
              onOpenCloudManager={() => setActivePage('cloud')}
              onOpenCreateCloudMachine={openCreateCloudMachineModal}
              onOpenRemoteDesktop={openRemoteDesktopForMachine}
            />
          )}

          {activePage === 'studio' && (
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
              onProtectionPauseChange={setProtectionPausedIds}
              libraryVideos={libraryVideos}
              workspaces={workspaces}
              onLayoutChange={setLayout}
              onCustomColumnsChange={setCustomColumns}
              onActiveLimitChange={setActivePlayerLimit}
              onMasterVolumeChange={setMasterVolume}
              onSpeedChange={setPlaybackSpeed}
              onUpdateResourcePrefs={handleUpdateResourcePrefs}
              onUpdateSlots={setSlots}
              onRuntimeReport={setRuntimeStates}
              onSaveWorkspace={handleSaveWorkspace}
              onLoadWorkspace={handleLoadWorkspace}
              onRecordHistory={handleRecordHistory}
              onOpenLibrary={() => setActivePage('library')}
              onOpenNetworkMonitor={() => setActivePage('network')}
              onOpenSessionManager={() => setSessionManagerOpen(true)}
              onOpenRemoteBrowser={openRemoteBrowserSmart}
              onAddQuickUrl={handleAddQuickUrlToStudio}
              onRequestDuplicateUrl={(rawInput) =>
                setDuplicatePrompt({ rawInput, preResolvedVideo: null })
              }
              onDuplicateVideo={(video) =>
                setDuplicatePrompt({ rawInput: null, preResolvedVideo: video })
              }
            />
          )}

          {activePage === 'library' && (
            <LibraryPage
              videos={libraryVideos}
              collections={collections}
              settings={settings}
              loading={loadingLibrary}
              globalSearch={globalSearch}
              onRefresh={() => refreshAllData(user)}
              onAddToMultiView={(vids) => handleAddToMultiView(vids, true)}
              onDuplicateVideo={(video) =>
                setDuplicatePrompt({ rawInput: null, preResolvedVideo: video })
              }
              onCreateCollection={async (name, vids) => {
                if (user) {
                  await createCollectionWithVideos(user.uid, {
                    name,
                    preferredLayout: layout,
                    videos: vids,
                  });
                  await refreshAllData(user);
                } else {
                  applyLocalStore(
                    createLocalCollection({
                      name,
                      preferredLayout: layout,
                      videos: vids,
                    }),
                  );
                }
                showBanner('success', `Created collection "${name}" with ${vids.length} video(s).`);
              }}
              onAddToCollection={async (colId, vids) => {
                if (user) {
                  await addVideosToCollection(user.uid, colId, vids);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(addLocalVideosToCollection(colId, vids));
                }
                showBanner('success', `Added ${vids.length} video(s) to collection.`);
              }}
              onDeleteVideos={async (ids) => {
                if (user) {
                  await deleteLibraryVideos(user.uid, ids);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(deleteLocalVideos(ids));
                }
                showBanner('info', `Removed ${ids.length} video(s) from library.`);
              }}
              onNavigateToAdd={() => setActivePage('add-videos')}
              onOpenChannelSearch={(q) =>
                setChannelSearchModal({ open: true, initialQuery: q || '' })
              }
            />
          )}

          {activePage === 'add-videos' && (
            <AddVideosPage
              libraryVideos={libraryVideos}
              collections={collections}
              channelConnected={oauthSessionConnected}
              syncingChannel={syncingChannel}
              onImportResolvedVideos={handleImportResolvedVideos}
              onSyncChannel={handleSyncChannel}
              onConnectChannel={handleConnectChannel}
              onAddToMultiView={(vids) => handleAddToMultiView(vids, true)}
              onLoadCollectionIntoStudio={handleLoadCollectionIntoStudio}
              onRequestDuplicateUrl={(rawInput) =>
                setDuplicatePrompt({ rawInput, preResolvedVideo: null })
              }
              onDuplicateVideo={(video) =>
                setDuplicatePrompt({ rawInput: null, preResolvedVideo: video })
              }
              onOpenChannelSearch={(q) =>
                setChannelSearchModal({ open: true, initialQuery: q || '' })
              }
              onOpenLibrary={() => setActivePage('library')}
            />
          )}

          {activePage === 'collections' && (
            <CollectionsPage
              collections={collections}
              workspaces={workspaces}
              libraryVideos={libraryVideos}
              onFetchCollectionItems={handleFetchCollectionItems}
              onCreateCollection={async (name, description, preferredLayout, vids) => {
                if (user) {
                  await createCollectionWithVideos(user.uid, {
                    name,
                    description,
                    preferredLayout,
                    videos: vids,
                  });
                  await refreshAllData(user);
                } else {
                  applyLocalStore(
                    createLocalCollection({
                      name,
                      description,
                      preferredLayout,
                      videos: vids,
                    }),
                  );
                }
                showBanner('success', `Created collection "${name}".`);
              }}
              onUpdateCollection={async (colId, updates) => {
                if (user) {
                  await updateCollectionMeta(user.uid, colId, updates);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(updateLocalCollectionMeta(colId, updates));
                }
                showBanner('success', 'Collection updated.');
              }}
              onAddVideosToCollection={async (colId, vids) => {
                if (user) {
                  await addVideosToCollection(user.uid, colId, vids);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(addLocalVideosToCollection(colId, vids));
                }
              }}
              onRemoveVideoFromCollection={async (colId, youtubeId) => {
                if (user) {
                  await removeVideoFromCollection(user.uid, colId, youtubeId);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(removeLocalVideoFromCollection(colId, youtubeId));
                }
              }}
              onDeleteCollection={async (colId) => {
                if (user) {
                  await deleteCollectionById(user.uid, colId);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(deleteLocalCollection(colId));
                }
                showBanner('info', 'Collection deleted.');
              }}
              onLoadCollectionIntoStudio={handleLoadCollectionIntoStudio}
              onLoadWorkspace={handleLoadWorkspace}
              onOpenSessionManager={() => setSessionManagerOpen(true)}
              onOpenNetworkMonitor={() => setActivePage('network')}
              onDeleteWorkspace={async (wsId) => {
                if (user) {
                  await deleteWorkspaceById(user.uid, wsId);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(deleteLocalWorkspace(wsId));
                }
                showBanner('info', 'Workspace deleted.');
              }}
            />
          )}

          {activePage === 'history' && (
            <HistoryPage
              viewingHistory={viewingHistory}
              syncHistory={syncHistory}
              onReplayVideo={(entry) =>
                handleAddToMultiView(
                  [
                    {
                      ownerId: user?.uid || 'local_workspace',
                      youtubeId: entry.youtubeId,
                      source: 'external',
                      title: entry.title,
                      channelTitle: entry.channelTitle,
                      thumbnailUrl: entry.thumbnailUrl,
                      url: `https://www.youtube.com/watch?v=${entry.youtubeId}`,
                      duration: entry.duration,
                      videoType: 'video',
                      availability: 'available',
                      embeddable: true,
                    },
                  ],
                  true,
                )
              }
              onClearHistory={async () => {
                if (user) {
                  await clearViewingHistory(
                    user.uid,
                    viewingHistory.map((h) => h.id),
                  );
                  await refreshAllData(user);
                } else {
                  applyLocalStore(clearLocalHistory());
                }
                showBanner('info', 'Viewing history cleared.');
              }}
            />
          )}

          {activePage === 'network' && (
            <NetworkMonitorPage
              monitor={networkMonitor}
              slots={slots}
              runtimeStates={runtimeStates}
              activePlayerLimit={activePlayerLimit}
              protectionPausedIds={protectionPausedIds}
              onActiveLimitChange={setActivePlayerLimit}
              onUpdateSlot={(slotId, patch) =>
                setSlots((prev) => prev.map((s) => (s.slotId === slotId ? { ...s, ...patch } : s)))
              }
              onPauseInactivePlayers={handlePauseInactivePlayers}
              onResumeProtectedPlayers={handleResumeProtectedPlayers}
              onToggleSlotUnloaded={handleToggleSlotUnloaded}
              onOpenStudio={() => setActivePage('studio')}
            />
          )}

          {activePage === 'cloud' && (
            <CloudManagerPage
              provider={cloudProvider}
              machines={cloudMachines}
              templates={cloudTemplates}
              snapshots={cloudSnapshots}
              costHistory={cloudCostHistory}
              settings={cloudSettings}
              loading={cloudLoading}
              onRefresh={refreshCloudDashboard}
              onOpenSettings={openInstaBoxSettings}
              onOpenRemoteDesktop={openRemoteDesktopForMachine}
              onNotify={showBanner}
            />
          )}

          {activePage === 'remote-desktop' && (
            <RemoteDesktopPage
              provider={cloudProvider}
              machines={cloudMachines}
              sessions={cloudSessions}
              settings={cloudSettings}
              preselectedMachineId={preselectedCloudMachineId}
              autoLaunchNonce={autoLaunchDesktopNonce}
              activeSession={activeRemoteSession}
              onActiveSessionChange={setActiveRemoteSession}
              onRefreshCloud={refreshCloudDashboard}
              onOpenCloudManager={() => setActivePage('cloud')}
              onOpenCreateMachine={openCreateCloudMachineModal}
              onOpenSettings={openInstaBoxSettings}
              onNotify={showBanner}
            />
          )}

          {activePage === 'sessions' && (
            <RemoteSessionsPage
              provider={cloudProvider}
              sessions={cloudSessions}
              operations={cloudOperations}
              loading={cloudLoading}
              onRefresh={refreshCloudDashboard}
              onReconnectSession={(session) => {
                setPreselectedCloudMachineId(session.machineId);
                setActiveRemoteSession(session);
                setAutoLaunchDesktopNonce((n) => n + 1);
                setActivePage('remote-desktop');
              }}
              onOpenCloudManager={() => setActivePage('cloud')}
              onNotify={showBanner}
            />
          )}

          {activePage === 'settings' && (
            <SettingsPage
              profile={profile}
              channel={primaryChannel}
              oauthSessionConnected={oauthSessionConnected}
              settings={settings}
              resourcePrefs={resourcePrefs}
              networkConfig={networkMonitor.config}
              activePlayerLimit={activePlayerLimit}
              cloudProvider={cloudProvider}
              cloudEncryptionPersistent={cloudEncryptionPersistent}
              cloudSettings={cloudSettings}
              cloudSnapshots={cloudSnapshots}
              cloudCostHistory={cloudCostHistory}
              cloudMachines={cloudMachines}
              onRefreshCloud={refreshCloudDashboard}
              onCloudSettingsUpdated={setCloudSettings}
              onSyncProviderMetaFirestore={(prov) => {
                if (user && prov) {
                  syncNonSecretCloudProviderMeta(user.uid, {
                    id: prov.id,
                    label: prov.label,
                    keyPrefix: prov.keyPrefix,
                    scopes: prov.scopes,
                    orgName: prov.orgName,
                    planTier: prov.planTier,
                    status: prov.status,
                  });
                }
              }}
              onCloudNotify={showBanner}
              onOpenCloudManager={() => setActivePage('cloud')}
              onOpenCreateCloudMachine={openCreateCloudMachineModal}
              onOpenRemoteDesktop={openRemoteDesktopForMachine}
              onOpenDashboard={() => setActivePage('dashboard')}
              onSaveProfile={async (displayName) => {
                if (user) {
                  await updateUserProfileData(user.uid, { displayName });
                  await updateProfile(user, { displayName });
                  setProfile((prev) => (prev ? { ...prev, displayName } : prev));
                } else {
                  applyLocalStore(updateLocalProfile({ displayName }));
                }
              }}
              onSaveSettings={async (next) => {
                if (user) {
                  await updateUserSettingsData(user.uid, next);
                  setSettings({ ownerId: user.uid, ...next });
                } else {
                  applyLocalStore(updateLocalSettings(next));
                }
                setLayout(next.defaultLayout);
                setPlaybackSpeed(next.defaultSpeed);
                setMasterVolume(next.defaultVolume);
                setActivePlayerLimit(next.defaultPlayerLimit);
                showBanner('success', 'Settings saved.');
              }}
              onUpdateResourcePrefs={handleUpdateResourcePrefs}
              onUpdateNetworkConfig={networkMonitor.updateConfig}
              onActiveLimitChange={setActivePlayerLimit}
              onOpenNetworkMonitor={() => setActivePage('network')}
              onOpenOAuthGuide={() => setSetupModalOpen(true)}
              onDisconnectYouTube={handleDisconnectChannel}
              onDeleteImportedVideos={async () => {
                if (user) {
                  await deleteLibraryVideos(
                    user.uid,
                    libraryVideos.map((v) => v.youtubeId),
                  );
                  await refreshAllData(user);
                } else {
                  applyLocalStore(deleteLocalVideos(libraryVideos.map((v) => v.youtubeId)));
                }
                showBanner('info', 'All imported video metadata deleted.');
              }}
              onDeleteAllCollections={async () => {
                if (user) {
                  await deleteAllUserCollections(user.uid);
                  await refreshAllData(user);
                } else {
                  applyLocalStore(deleteAllLocalCollections());
                }
                showBanner('info', 'All saved collections deleted.');
              }}
              onDeleteAccountData={async () => {
                await handleDisconnectChannel();
                if (user) {
                  await deleteLibraryVideos(
                    user.uid,
                    libraryVideos.map((v) => v.youtubeId),
                  );
                  await deleteAllUserCollections(user.uid);
                  await clearViewingHistory(
                    user.uid,
                    viewingHistory.map((h) => h.id),
                  );
                  await logOut();
                } else {
                  applyLocalStore(resetLocalStore());
                  setSlots([]);
                  showBanner('info', 'Local workspace data cleared.');
                }
              }}
            />
          )}

          {activePage === 'profile' && (
            <ProfilePage
              profile={profile}
              channel={primaryChannel}
              isSignedIn={Boolean(user)}
              videosCount={libraryVideos.length}
              collectionsCount={collections.length}
              workspacesCount={workspaces.length}
              onUpgradeClick={() => setUpgradeModalOpen(true)}
              onOpenSettings={() => setActivePage('settings')}
              onEnableCloudSync={handleOptionalGoogleSignIn}
            />
          )}

          {activePage === 'help' && (
            <HelpSupportPage onOpenOAuthGuide={() => setSetupModalOpen(true)} />
          )}
        </main>
      </div>

      <YouTubeSetupModal
        open={setupModalOpen}
        onClose={() => setSetupModalOpen(false)}
        callbackUrl={ytConfig.callbackUrl}
        oauthConfigured={ytConfig.oauthConfigured}
        apiKeyConfigured={ytConfig.apiKeyConfigured}
      />

      <UpgradeModal
        open={upgradeModalOpen}
        currentPlan={profile?.plan || 'free'}
        onSelectPlan={async (plan) => {
          if (user) {
            await updateUserProfileData(user.uid, { plan });
            setProfile((prev) => (prev ? { ...prev, plan } : prev));
          } else {
            applyLocalStore(updateLocalProfile({ plan }));
          }
          showBanner('success', `Updated subscription plan to ${plan.toUpperCase()}.`);
        }}
        onClose={() => setUpgradeModalOpen(false)}
      />

      <DuplicateVideoModal
        open={Boolean(duplicatePrompt)}
        rawInput={duplicatePrompt?.rawInput || null}
        preResolvedVideo={duplicatePrompt?.preResolvedVideo || null}
        libraryVideos={libraryVideos}
        currentSlotCount={slots.length}
        onClose={() => setDuplicatePrompt(null)}
        onConfirm={handleConfirmDuplicate}
      />

      <PlaybackSessionManagerModal
        open={sessionManagerOpen}
        onClose={() => setSessionManagerOpen(false)}
        slots={slots}
        workspaces={workspaces}
        runtimeStates={runtimeStates}
        activePlayerLimit={activePlayerLimit}
        protectionPausedIds={protectionPausedIds}
        monitor={networkMonitor}
        onOpenNetworkMonitor={() => setActivePage('network')}
        onPauseInactivePlayers={handlePauseInactivePlayers}
        onResumeProtectedPlayers={handleResumeProtectedPlayers}
        onEndSession={handleEndSession}
        onLoadWorkspace={handleLoadWorkspace}
        onSaveWorkspace={handleSaveWorkspace}
      />

      <ChannelSearchModal
        open={channelSearchModal.open}
        initialQuery={channelSearchModal.initialQuery}
        libraryVideos={libraryVideos}
        onImportVideos={handleImportResolvedVideos}
        onStartWatching={(vids, switchToStudio = true) =>
          handleAddToMultiView(vids, switchToStudio)
        }
        onDuplicateVideo={(video) =>
          setDuplicatePrompt({ rawInput: null, preResolvedVideo: video })
        }
        onOpenLibrary={() => setActivePage('library')}
        onClose={() => setChannelSearchModal((prev) => ({ ...prev, open: false }))}
      />

      {cloudProvider?.status === 'connected' && (
        <CreateMachineModal
          open={createCloudMachineOpen}
          onClose={() => setCreateCloudMachineOpen(false)}
          templates={cloudTemplates}
          snapshots={cloudSnapshots}
          allowedSpecs={cloudProvider.allowedSpecs}
          limits={cloudProvider.limits}
          usage={cloudProvider.usage}
          settings={cloudSettings}
          onCreate={async (payload) => {
            const res = await createCloudMachine(payload);
            await refreshCloudDashboard();
            setPreselectedCloudMachineId(res.machine.externalId);
            showBanner(
              'success',
              `Cloud Browser Machine "${res.machine.name}" created! Click "Open Remote Browser" to launch Chromium inside ViewSync.`,
            );
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ViewSyncWorkspace />
    </ErrorBoundary>
  );
}
