import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns3,
  CopyPlus,
  Cpu,
  FolderOpen,
  Grid2x2,
  Grid3x3,
  Layers,
  LayoutGrid,
  Maximize,
  Minimize,
  MonitorPlay,
  Pause,
  PauseCircle,
  Play,
  Plus,
  PowerOff,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Square as SquareIcon,
  Trash2,
  Tv2,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  GridLayoutId,
  LibraryVideo,
  PlayerRuntimeState,
  SavedWorkspace,
  UserSettings,
  WorkspaceSlot,
} from '../types/viewsync.ts';
import {
  YOUTUBE_QUALITY_PRESETS,
  type YTPlayer,
} from '../lib/youtubePlayerApi.ts';
import { extractYouTubeVideoId } from '../lib/youtubeUrl.ts';
import {
  computeNetworkLoadingPolicy,
  type ResourcePreferences,
} from '../lib/resourceManager.ts';
import type { NetworkMonitorController } from '../lib/useNetworkMonitor.ts';
import { LiveNetworkMonitorStrip } from './LiveNetworkMonitorStrip.tsx';
import { YouTubePlayerCard } from './YouTubePlayerCard.tsx';

interface MultiViewStudioProps {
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
  libraryVideos: LibraryVideo[];
  workspaces: SavedWorkspace[];
  embedded?: boolean;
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
  onOpenLibrary: () => void;
  onOpenNetworkMonitor: () => void;
  onOpenSessionManager: () => void;
  onOpenRemoteBrowser?: () => void;
  onAddQuickUrl: (url: string) => Promise<void>;
  onRequestDuplicateUrl: (url: string) => void;
  onDuplicateVideo?: (video: LibraryVideo) => void;
}

const LAYOUT_OPTIONS: Array<{ id: GridLayoutId; label: string; colsClass: string }> = [
  { id: '1', label: '1', colsClass: 'grid-cols-1' },
  { id: '2', label: '2', colsClass: 'grid-cols-1 md:grid-cols-2' },
  { id: '3', label: '3', colsClass: 'grid-cols-1 md:grid-cols-3' },
  { id: '4', label: '4', colsClass: 'grid-cols-1 md:grid-cols-2' },
  { id: '6', label: '6', colsClass: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' },
  { id: '9', label: '9', colsClass: 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' },
  { id: '12', label: '12', colsClass: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4' },
  { id: 'custom', label: 'Custom', colsClass: 'grid-cols-1 md:grid-cols-2' },
];

const VIRTUAL_THRESHOLD = 18;
const VIRTUAL_WINDOW_SIZE = 24;
const VIRTUAL_STEP = 12;

export function MultiViewStudio({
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
  libraryVideos,
  workspaces,
  embedded = false,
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
  onOpenLibrary,
  onOpenNetworkMonitor,
  onOpenSessionManager,
  onOpenRemoteBrowser,
  onAddQuickUrl,
  onRequestDuplicateUrl,
  onDuplicateVideo,
}: MultiViewStudioProps) {
  const studioContainerRef = useRef<HTMLDivElement>(null);
  const topSentinelRef = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);

  const playerHandlesRef = useRef<Map<string, YTPlayer>>(new Map());
  const runtimeMapRef = useRef<Map<string, PlayerRuntimeState>>(new Map());
  const lastActivityMapRef = useRef<Map<string, number>>(new Map());
  const visibilityMapRef = useRef<Map<string, boolean>>(new Map());
  const runtimeFlushTimerRef = useRef<number | null>(null);

  const [maximizedSlotId, setMaximizedSlotId] = useState<string | null>(null);
  const [manuallyActivatedIds, setManuallyActivatedIds] = useState<Set<string>>(new Set());
  const [unloadedReasons, setUnloadedReasons] = useState<Record<string, string>>({});
  const [virtualStart, setVirtualStart] = useState(0);
  const [resourceDrawerOpen, setResourceDrawerOpen] = useState(false);
  const [localRuntimeStates, setLocalRuntimeStates] = useState<PlayerRuntimeState[]>([]);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [workspaceName, setWorkspaceName] = useState('');
  const [savingWs, setSavingWs] = useState(false);
  const [quickUrl, setQuickUrl] = useState('');
  const [addingQuick, setAddingQuick] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const followNetworkRules = resourcePrefs.followNetworkRules;
  const sysResources = networkMonitor.sysResources;
  const networkPolicy = useMemo(
    () =>
      computeNetworkLoadingPolicy(
        sysResources,
        followNetworkRules && resourcePrefs.networkAwareLoading,
      ),
    [sysResources, followNetworkRules, resourcePrefs.networkAwareLoading],
  );

  const handleToggleFollowRules = useCallback(
    (enabled: boolean) => {
      onUpdateResourcePrefs({
        followNetworkRules: enabled,
        networkAwareLoading: enabled,
        lazyInit: enabled,
        virtualizedGrid: enabled,
        memoryGuardEnabled: enabled,
      });
      networkMonitor.updateConfig({ protectionEnabled: enabled });
      if (!enabled) {
        setUnloadedReasons({});
        onProtectionPauseChange(() => ({}));
        setResourceDrawerOpen(false);
      }
    },
    [onUpdateResourcePrefs, networkMonitor, onProtectionPauseChange],
  );

  const scheduleRuntimeFlush = useCallback(() => {
    if (runtimeFlushTimerRef.current !== null) return;
    runtimeFlushTimerRef.current = window.setTimeout(() => {
      runtimeFlushTimerRef.current = null;
      const nextStates = Array.from(runtimeMapRef.current.values());
      setLocalRuntimeStates(nextStates);
      onRuntimeReport(nextStates);
    }, 120);
  }, [onRuntimeReport]);

  // Complete session cleanup helper
  const cleanupStudioSession = useCallback(
    (clearSlots = false) => {
      if (runtimeFlushTimerRef.current !== null) {
        window.clearTimeout(runtimeFlushTimerRef.current);
        runtimeFlushTimerRef.current = null;
      }
      for (const player of playerHandlesRef.current.values()) {
        try {
          player.destroy();
        } catch {
          // ignore destroy errors
        }
      }
      playerHandlesRef.current.clear();
      runtimeMapRef.current.clear();
      lastActivityMapRef.current.clear();
      visibilityMapRef.current.clear();
      setManuallyActivatedIds(new Set());
      setUnloadedReasons({});
      setMaximizedSlotId(null);
      setVirtualStart(0);
      setLocalRuntimeStates([]);
      onRuntimeReport([]);
      if (clearSlots) {
        onUpdateSlots(() => []);
      }
    },
    [onRuntimeReport, onUpdateSlots],
  );

  // Lifecycle & browser unload session cleanup
  useEffect(() => {
    const handlePageHide = () => {
      for (const player of playerHandlesRef.current.values()) {
        try {
          player.destroy();
        } catch {
          // ignore
        }
      }
      playerHandlesRef.current.clear();
    };
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      if (runtimeFlushTimerRef.current !== null) {
        window.clearTimeout(runtimeFlushTimerRef.current);
      }
      for (const player of playerHandlesRef.current.values()) {
        try {
          player.destroy();
        } catch {
          // ignore
        }
      }
      playerHandlesRef.current.clear();
    };
  }, []);

  const registerHandle = useCallback((slotId: string, player: YTPlayer | null) => {
    if (player) {
      playerHandlesRef.current.set(slotId, player);
      lastActivityMapRef.current.set(slotId, Date.now());
    } else {
      playerHandlesRef.current.delete(slotId);
    }
  }, []);

  const handleRuntimeChange = useCallback(
    (state: PlayerRuntimeState) => {
      runtimeMapRef.current.set(state.slotId, state);
      if (state.status === 'playing' || state.status === 'loading') {
        lastActivityMapRef.current.set(state.slotId, Date.now());
      }
      scheduleRuntimeFlush();
    },
    [scheduleRuntimeFlush],
  );

  const handleVisibilityChange = useCallback((slotId: string, visible: boolean) => {
    visibilityMapRef.current.set(slotId, visible);
  }, []);

  // Prune stale slot maps whenever slots list shrinks/changes
  useEffect(() => {
    const activeIds = new Set(slots.map((s) => s.slotId));
    let changed = false;
    for (const key of runtimeMapRef.current.keys()) {
      if (!activeIds.has(key)) {
        runtimeMapRef.current.delete(key);
        lastActivityMapRef.current.delete(key);
        visibilityMapRef.current.delete(key);
        changed = true;
      }
    }
    if (changed) {
      scheduleRuntimeFlush();
    }
    if (virtualStart >= slots.length && slots.length > 0) {
      setVirtualStart(0);
    }
  }, [slots, virtualStart, scheduleRuntimeFlush]);

  // Automatic Unloading of Inactive Players + Memory Guard Sweep (only when Follow Network Rules is ON or manually invoked)
  const sweepIdlePlayers = useCallback(
    (forceSweepAllIdle = false) => {
      if (!forceSweepAllIdle && !followNetworkRules) {
        return 0;
      }
      const now = Date.now();
      const idleThresholdMs = resourcePrefs.autoUnloadMinutes * 60_000;
      const memoryTight =
        resourcePrefs.memoryGuardEnabled &&
        sysResources.heapPercent !== null &&
        sysResources.heapPercent >= 82;

      if (!forceSweepAllIdle && idleThresholdMs <= 0 && !memoryTight) {
        return 0;
      }

      const toUnload: Record<string, string> = {};
      for (const slot of slots) {
        const rt = runtimeMapRef.current.get(slot.slotId);
        if (!rt || rt.status === 'deferred' || rt.status === 'unloaded') continue;
        if (rt.status === 'playing') continue;

        const lastActive = lastActivityMapRef.current.get(slot.slotId) ?? now;
        const isOffscreen = visibilityMapRef.current.get(slot.slotId) === false;

        if (forceSweepAllIdle) {
          toUnload[slot.slotId] = 'Unloaded manually (paused/idle)';
        } else if (memoryTight && isOffscreen) {
          toUnload[slot.slotId] = 'Auto-unloaded by Memory Guard (high JS heap)';
        } else if (idleThresholdMs > 0 && now - lastActive >= idleThresholdMs) {
          toUnload[slot.slotId] = `Auto-unloaded after ${resourcePrefs.autoUnloadMinutes}m idle`;
        }
      }

      const count = Object.keys(toUnload).length;
      if (count > 0) {
        setUnloadedReasons((prev) => ({ ...prev, ...toUnload }));
        setManuallyActivatedIds((prev) => {
          const next = new Set(prev);
          for (const id of Object.keys(toUnload)) next.delete(id);
          return next;
        });
      }
      return count;
    },
    [
      followNetworkRules,
      slots,
      resourcePrefs.autoUnloadMinutes,
      resourcePrefs.memoryGuardEnabled,
      sysResources.heapPercent,
    ],
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      sweepIdlePlayers(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [sweepIdlePlayers]);

  // Automatic Network Protection Engine (only active when Follow Network Rules is ON)
  useEffect(() => {
    if (!followNetworkRules) {
      if (Object.keys(protectionPausedIds).length > 0) {
        onProtectionPauseChange(() => ({}));
      }
      return;
    }

    const { config: netCfg, health, manualOverride } = networkMonitor;
    if (!netCfg.protectionEnabled || manualOverride) return;

    if (
      health.stabilityStatus === 'congested' ||
      health.stabilityStatus === 'disconnected'
    ) {
      const toProtect: Record<string, string> = {};
      for (const slot of slots) {
        if (protectionPausedIds[slot.slotId] || unloadedReasons[slot.slotId]) continue;
        const rt = runtimeMapRef.current.get(slot.slotId);
        if (!rt || rt.status === 'deferred' || rt.status === 'unloaded') continue;

        const isOffscreen = visibilityMapRef.current.get(slot.slotId) === false;
        const isInactive = rt.status !== 'playing';
        if (isInactive || isOffscreen || rt.stalled) {
          toProtect[slot.slotId] =
            health.stabilityStatus === 'disconnected'
              ? 'Paused by Network Protection (offline)'
              : 'Paused by Network Protection (congestion detected)';
        }
      }

      if (Object.keys(toProtect).length > 0) {
        onProtectionPauseChange((prev) => ({ ...prev, ...toProtect }));
      }
      return;
    }

    if (
      netCfg.autoRecoverOnHealthy &&
      health.stabilityStatus === 'stable' &&
      !health.congestionDetected &&
      sysResources.online &&
      Object.keys(protectionPausedIds).length > 0
    ) {
      onProtectionPauseChange(() => ({}));
    }
  }, [
    followNetworkRules,
    networkMonitor,
    networkMonitor.config.protectionEnabled,
    networkMonitor.config.autoRecoverOnHealthy,
    networkMonitor.manualOverride,
    networkMonitor.health.stabilityStatus,
    networkMonitor.health.congestionDetected,
    sysResources.online,
    slots,
    protectionPausedIds,
    unloadedReasons,
    onProtectionPauseChange,
  ]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (studioContainerRef.current?.requestFullscreen) {
          await studioContainerRef.current.requestFullscreen();
        }
      } catch {
        // CSS fullscreen fallback works inside iframes
      }
    } else {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  };

  // Global Synchronized Playback Commands
  const handlePlayAll = () => {
    const now = Date.now();
    const globalQ = networkMonitor.config.preferredQuality;
    for (const slot of slots) {
      lastActivityMapRef.current.set(slot.slotId, now);
      const p = playerHandlesRef.current.get(slot.slotId);
      if (p) {
        try {
          const targetQ = slot.preferredQuality || globalQ;
          if (targetQ && targetQ !== 'auto') {
            p.setPlaybackQuality?.(targetQ);
          }
          p.playVideo();
        } catch {
          // ignore
        }
      }
    }
  };

  const handlePauseAll = () => {
    for (const slot of slots) {
      const p = playerHandlesRef.current.get(slot.slotId);
      if (p) {
        try {
          p.pauseVideo();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleRestartAll = () => {
    const now = Date.now();
    const globalQ = networkMonitor.config.preferredQuality;
    for (const slot of slots) {
      lastActivityMapRef.current.set(slot.slotId, now);
      const p = playerHandlesRef.current.get(slot.slotId);
      if (p) {
        try {
          const targetQ = slot.preferredQuality || globalQ;
          if (targetQ && targetQ !== 'auto') {
            p.setPlaybackQuality?.(targetQ);
          }
          p.seekTo(0, true);
          p.playVideo();
        } catch {
          // ignore
        }
      }
    }
  };

  const handleMuteAll = () => {
    onUpdateSlots((prev) => prev.map((s) => ({ ...s, muted: true })));
    for (const p of playerHandlesRef.current.values()) {
      try {
        p.mute();
      } catch {
        // ignore
      }
    }
  };

  const handleUnmuteAll = () => {
    onUpdateSlots((prev) => prev.map((s) => ({ ...s, muted: false })));
    for (const p of playerHandlesRef.current.values()) {
      try {
        p.unMute();
      } catch {
        // ignore
      }
    }
  };

  const handleMasterVolume = (vol: number) => {
    onMasterVolumeChange(vol);
    onUpdateSlots((prev) => prev.map((s) => ({ ...s, volume: vol, muted: vol === 0 })));
    for (const p of playerHandlesRef.current.values()) {
      try {
        p.setVolume(vol);
        if (vol === 0) p.mute();
        else p.unMute();
      } catch {
        // ignore
      }
    }
  };

  const handleGlobalSpeed = (speed: number) => {
    onSpeedChange(speed);
    onUpdateSlots((prev) => prev.map((s) => ({ ...s, speed })));
    for (const p of playerHandlesRef.current.values()) {
      try {
        p.setPlaybackRate(speed);
      } catch {
        // ignore
      }
    }
  };

  const handleGlobalQuality = (quality: string) => {
    networkMonitor.updateConfig({ preferredQuality: quality });
    onUpdateSlots((prev) => prev.map((s) => ({ ...s, preferredQuality: undefined })));
    if (quality && quality !== 'auto') {
      for (const p of playerHandlesRef.current.values()) {
        try {
          p.setPlaybackQuality?.(quality);
        } catch {
          // ignore
        }
      }
    }
  };

  const handleUpdateSlot = useCallback(
    (slotId: string, patch: Partial<WorkspaceSlot>) => {
      onUpdateSlots((prev) => prev.map((s) => (s.slotId === slotId ? { ...s, ...patch } : s)));
    },
    [onUpdateSlots],
  );

  const handleRemoveSlot = useCallback(
    (slotId: string) => {
      onUpdateSlots((prev) => prev.filter((s) => s.slotId !== slotId));
      setMaximizedSlotId((cur) => (cur === slotId ? null : cur));
      setUnloadedReasons((prev) => {
        if (!(slotId in prev)) return prev;
        const next = { ...prev };
        delete next[slotId];
        return next;
      });
    },
    [onUpdateSlots],
  );

  const handleMoveSlot = useCallback(
    (slotId: string, direction: 'left' | 'right') => {
      onUpdateSlots((prev) => {
        const idx = prev.findIndex((s) => s.slotId === slotId);
        if (idx < 0) return prev;
        const target = direction === 'left' ? idx - 1 : idx + 1;
        if (target < 0 || target >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        copy.splice(target, 0, item);
        return copy.map((s, i) => ({ ...s, order: i }));
      });
    },
    [onUpdateSlots],
  );

  const handleManualActivate = useCallback(
    (slotId: string) => {
      lastActivityMapRef.current.set(slotId, Date.now());
      setUnloadedReasons((prev) => {
        if (!(slotId in prev)) return prev;
        const next = { ...prev };
        delete next[slotId];
        return next;
      });
      onProtectionPauseChange((prev) => {
        if (!(slotId in prev)) return prev;
        const next = { ...prev };
        delete next[slotId];
        return next;
      });
      setManuallyActivatedIds((prev) => new Set(prev).add(slotId));
    },
    [onProtectionPauseChange],
  );

  const gridClass = useMemo(() => {
    if (layout === 'custom') {
      if (customColumns === 1) return 'grid-cols-1';
      if (customColumns === 2) return 'grid-cols-1 md:grid-cols-2';
      if (customColumns === 3) return 'grid-cols-1 md:grid-cols-3';
      if (customColumns === 4) return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-4';
      if (customColumns === 5) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5';
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6';
    }
    return LAYOUT_OPTIONS.find((o) => o.id === layout)?.colsClass || 'grid-cols-1 md:grid-cols-2';
  }, [layout, customColumns]);

  // Effective Active Limit: unrestricted when followNetworkRules is OFF; enforced when ON
  const effectiveLimit = useMemo(() => {
    if (!followNetworkRules) {
      return Math.max(activePlayerLimit, slots.length);
    }
    if (!sysResources.online && resourcePrefs.networkAwareLoading) {
      return 0;
    }
    let limit = activePlayerLimit;
    if (settings.performanceMode) {
      limit = Math.min(limit, 2);
    }
    if (resourcePrefs.networkAwareLoading) {
      limit = Math.min(limit, networkPolicy.maxRecommendedPlayers);
    }
    return Math.max(0, limit);
  }, [
    followNetworkRules,
    slots.length,
    sysResources.online,
    activePlayerLimit,
    settings.performanceMode,
    resourcePrefs.networkAwareLoading,
    networkPolicy.maxRecommendedPlayers,
  ]);

  // Virtualized Windowing (only applied when Follow Network Rules is ON)
  const isVirtualized =
    followNetworkRules && resourcePrefs.virtualizedGrid && slots.length > VIRTUAL_THRESHOLD;
  const clampedStart = isVirtualized
    ? Math.min(virtualStart, Math.max(0, slots.length - VIRTUAL_WINDOW_SIZE))
    : 0;
  const visibleWindowSlots = useMemo(() => {
    if (!isVirtualized) return slots;
    return slots.slice(clampedStart, clampedStart + VIRTUAL_WINDOW_SIZE);
  }, [isVirtualized, slots, clampedStart]);

  // Scroll sentinels for automatic sliding virtualization
  useEffect(() => {
    if (!isVirtualized || typeof IntersectionObserver === 'undefined') return;
    const bottomEl = bottomSentinelRef.current;
    const topEl = topSentinelRef.current;

    const bottomObs = bottomEl
      ? new IntersectionObserver(
          (entries) => {
            if (entries[0]?.isIntersecting) {
              setVirtualStart((cur) => {
                const maxStart = Math.max(0, slots.length - VIRTUAL_WINDOW_SIZE);
                return Math.min(maxStart, cur + VIRTUAL_STEP);
              });
            }
          },
          { rootMargin: '120px' },
        )
      : null;

    const topObs = topEl
      ? new IntersectionObserver(
          (entries) => {
            if (entries[0]?.isIntersecting) {
              setVirtualStart((cur) => Math.max(0, cur - VIRTUAL_STEP));
            }
          },
          { rootMargin: '120px' },
        )
      : null;

    if (bottomEl && bottomObs) bottomObs.observe(bottomEl);
    if (topEl && topObs) topObs.observe(topEl);

    return () => {
      bottomObs?.disconnect();
      topObs?.disconnect();
    };
  }, [isVirtualized, slots.length, clampedStart]);

  // Compute eligible mounted slots within effectiveLimit (honoring manual activations + LRU + protection)
  const mountedSlotSet = useMemo(() => {
    const result = new Set<string>();
    if (effectiveLimit <= 0) return result;

    // Prevent unnecessary initialization only when Follow Network Rules is ON
    const congestionHold =
      followNetworkRules &&
      networkMonitor.config.protectionEnabled &&
      !networkMonitor.manualOverride &&
      networkMonitor.health.congestionDetected;

    // 1. Keep visible manually activated slots first (if not unloaded/protected)
    for (const slot of visibleWindowSlots) {
      if (result.size >= effectiveLimit) break;
      if (
        manuallyActivatedIds.has(slot.slotId) &&
        !unloadedReasons[slot.slotId] &&
        !protectionPausedIds[slot.slotId]
      ) {
        result.add(slot.slotId);
      }
    }
    // 2. Fill remaining budget in visible order (skipping unloaded/protected; during congestion only keep already-active slots)
    for (const slot of visibleWindowSlots) {
      if (result.size >= effectiveLimit) break;
      if (unloadedReasons[slot.slotId] || protectionPausedIds[slot.slotId]) continue;
      if (congestionHold) {
        const rt = runtimeMapRef.current.get(slot.slotId);
        if (!rt || rt.status === 'deferred' || rt.status === 'unloaded') continue;
      }
      result.add(slot.slotId);
    }
    return result;
  }, [
    followNetworkRules,
    visibleWindowSlots,
    effectiveLimit,
    manuallyActivatedIds,
    unloadedReasons,
    protectionPausedIds,
    networkMonitor.config.protectionEnabled,
    networkMonitor.manualOverride,
    networkMonitor.health.congestionDetected,
  ]);

  const activeMountedCount = mountedSlotSet.size;
  const protectedCount = Object.keys(protectionPausedIds).length;
  const unloadedCount = Object.keys(unloadedReasons).length + protectedCount;

  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickUrl.trim();
    if (!trimmed) return;
    if (extractYouTubeVideoId(trimmed)) {
      onRequestDuplicateUrl(trimmed);
      setQuickUrl('');
      return;
    }
    setAddingQuick(true);
    try {
      await onAddQuickUrl(trimmed);
      setQuickUrl('');
    } finally {
      setAddingQuick(false);
    }
  };

  const handleQuickUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').trim();
    if (pasted && extractYouTubeVideoId(pasted)) {
      e.preventDefault();
      setQuickUrl('');
      onRequestDuplicateUrl(pasted);
    }
  };

  return (
    <div
      ref={studioContainerRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#060B18] p-4 md:p-6 overflow-y-auto flex flex-col gap-4'
          : 'bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-4'
      }
    >
      {/* Top Studio Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center text-cyan-400 shrink-0">
            <Tv2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-white leading-tight">Multi-View Studio</h2>
            <p className="text-[11px] text-slate-400 leading-tight">
              Watch multiple YouTube videos at the same time
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Layout Switcher */}
          <div className="flex items-center gap-1 bg-[#070D1D] border border-[#1A2744] rounded-xl p-1">
            <span className="text-[11px] text-slate-400 px-2 hidden sm:inline">Layout:</span>
            {(['1', '2', '3', '4', '6', '9', '12'] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onLayoutChange(id)}
                className={`px-2 py-1 rounded-lg text-xs font-mono-num font-medium transition-colors whitespace-nowrap ${
                  layout === id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white hover:bg-[#111C38]'
                }`}
                title={`${id} video layout`}
              >
                {id === '1' ? (
                  <SquareIcon className="w-3.5 h-3.5" />
                ) : id === '2' ? (
                  <Columns3 className="w-3.5 h-3.5" />
                ) : id === '4' ? (
                  <Grid2x2 className="w-3.5 h-3.5" />
                ) : id === '9' ? (
                  <Grid3x3 className="w-3.5 h-3.5" />
                ) : (
                  id
                )}
              </button>
            ))}
            <button
              type="button"
              onClick={() => onLayoutChange('custom')}
              className={`px-2 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center gap-1 ${
                layout === 'custom'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-white hover:bg-[#111C38]'
              }`}
              title="Custom layout"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              {layout === 'custom' && (
                <select
                  value={customColumns}
                  onChange={(e) => onCustomColumnsChange(Number(e.target.value))}
                  onClick={(e) => e.stopPropagation()}
                  className="bg-transparent text-xs text-white focus:outline-none"
                >
                  {[1, 2, 3, 4, 5, 6].map((c) => (
                    <option key={c} value={c} className="bg-[#0B1328]">
                      {c} cols
                    </option>
                  ))}
                </select>
              )}
            </button>
          </div>

          {/* Limit & Resource Controls (shown when Follow Network Rules is ON) */}
          {followNetworkRules && (
            <>
              <select
                value={activePlayerLimit}
                onChange={(e) => onActiveLimitChange(Number(e.target.value))}
                aria-label="Active player limit"
                className="h-8 px-2.5 rounded-xl bg-[#070D1D] border border-[#1A2744] text-xs text-slate-200 font-mono-num"
                title="Maximum simultaneous iframe players"
              >
                <option value={1}>Limit: 1 player</option>
                <option value={2}>Limit: 2 players</option>
                <option value={4}>Limit: 4 players</option>
                <option value={6}>Limit: 6 players</option>
                <option value={9}>Limit: 9 players</option>
                <option value={12}>Limit: 12 players</option>
                <option value={16}>Limit: 16 players</option>
                <option value={25}>Limit: 25 players</option>
                <option value={50}>Limit: 50 players</option>
                <option value={100}>Limit: 100 players</option>
                <option value={150}>Limit: 150 players</option>
                <option value={200}>Limit: 200 players</option>
                <option value={250}>Limit: 250 players</option>
              </select>

              <button
                type="button"
                onClick={() => setResourceDrawerOpen((prev) => !prev)}
                className={`h-8 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  resourceDrawerOpen
                    ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                    : 'bg-[#0D162C] hover:bg-[#152244] border-[#23355E] text-slate-200'
                }`}
                title="Resource Management Controls"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
                Resources
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setPickerOpen((prev) => !prev)}
            className="h-8 px-3 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#23355E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <CopyPlus className="w-3.5 h-3.5 text-cyan-400" />
            Add / Duplicate
          </button>

          {onOpenRemoteBrowser && (
            <button
              type="button"
              onClick={onOpenRemoteBrowser}
              className="h-8 px-3 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-cyan-500/35 text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5 whitespace-nowrap"
              title="Open isolated InstaBox Linux Chromium Remote Desktop"
            >
              <MonitorPlay className="w-3.5 h-3.5 text-cyan-400" />
              Cloud Browser
            </button>
          )}

          {!embedded && (
            <button
              type="button"
              onClick={() => setSaveModalOpen(true)}
              disabled={slots.length === 0}
              className="h-8 px-3 rounded-xl bg-[#0D162C] hover:bg-[#152244] disabled:opacity-40 border border-[#23355E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 text-blue-400" />
              Save
            </button>
          )}
        </div>
      </div>

      {/* Sticky Upper Global Playback Controls Bar (Always accessible at top of Studio) */}
      <div className="sticky top-2 z-30 bg-[#0B1328]/95 backdrop-blur-md border border-cyan-500/35 rounded-2xl p-3 shadow-xl flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5 pr-1">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Global Playback:
          </span>
          <button
            type="button"
            onClick={handlePlayAll}
            disabled={slots.length === 0}
            className="h-8 px-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow"
          >
            <Play className="w-3.5 h-3.5 fill-white" />
            Play All ({slots.length})
          </button>
          <button
            type="button"
            onClick={handlePauseAll}
            disabled={slots.length === 0}
            className="h-8 px-3 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
          >
            <Pause className="w-3.5 h-3.5" />
            Pause All
          </button>
          <button
            type="button"
            onClick={handleRestartAll}
            disabled={slots.length === 0}
            className="h-8 px-3 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart All
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleMuteAll}
              disabled={slots.length === 0}
              className="h-8 px-2.5 rounded-lg bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs text-slate-300 inline-flex items-center gap-1"
              title="Mute all players"
            >
              <VolumeX className="w-3.5 h-3.5" />
              Mute
            </button>
            <button
              type="button"
              onClick={handleUnmuteAll}
              disabled={slots.length === 0}
              className="h-8 px-2.5 rounded-lg bg-[#070D1D] hover:bg-[#132040] border border-[#1E2E52] text-xs text-slate-300 inline-flex items-center gap-1"
              title="Unmute all players"
            >
              <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
              Unmute
            </button>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-400 hidden sm:inline">Speed:</span>
            <select
              value={playbackSpeed}
              onChange={(e) => handleGlobalSpeed(Number(e.target.value))}
              aria-label="Global playback speed"
              className="h-8 px-2 rounded-lg bg-[#070D1D] border border-[#1E2E52] text-xs text-white font-mono-num"
            >
              {[0.5, 0.75, 1, 1.25, 1.5, 2].map((s) => (
                <option key={s} value={s}>
                  {s}x
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Always-Visible Visual Live Network & Bandwidth Monitor */}
      <LiveNetworkMonitorStrip
        monitor={networkMonitor}
        runtimeStates={localRuntimeStates}
        totalSlots={slots.length}
        activeMountedCount={activeMountedCount}
        effectiveLimit={effectiveLimit}
        protectedCount={protectedCount}
        followNetworkRules={followNetworkRules}
        onToggleFollowRules={handleToggleFollowRules}
        onPauseInactive={() => sweepIdlePlayers(true)}
        onResumeProtected={() => onProtectionPauseChange(() => ({}))}
        onOpenFullMonitor={onOpenNetworkMonitor}
      />

      {/* Resource Management Drawer */}
      {followNetworkRules && resourceDrawerOpen && (
        <div className="p-4 rounded-xl bg-[#070D1D] border border-[#1E2E52] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#14203B]">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Cpu className="w-4 h-4 text-cyan-400" />
              <span>Resource Management &amp; Optimization</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono-num">
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Layers className="w-3.5 h-3.5 text-blue-400" />
                Mounted: {activeMountedCount} / {effectiveLimit}
              </span>
              {unloadedCount > 0 && (
                <span className="text-amber-300">Idle Unloaded: {unloadedCount}</span>
              )}
              <span className="inline-flex items-center gap-1 text-slate-300">
                {sysResources.online ? (
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <WifiOff className="w-3.5 h-3.5 text-red-400" />
                )}
                {networkPolicy.label}
              </span>
              <span className="inline-flex items-center gap-1 text-slate-300">
                <Activity className="w-3.5 h-3.5 text-cyan-400" />
                {sysResources.usedHeapMb !== null
                  ? `${sysResources.usedHeapMb} MB JS Heap${
                      sysResources.heapPercent !== null ? ` (${sysResources.heapPercent}%)` : ''
                    }`
                  : sysResources.deviceMemoryGb !== null
                    ? `${sysResources.deviceMemoryGb} GB Device RAM`
                    : 'Memory Guard Ready'}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B1328] border border-[#172442] cursor-pointer">
              <span className="text-slate-200">Lazy Player Initialization</span>
              <input
                type="checkbox"
                checked={resourcePrefs.lazyInit}
                onChange={(e) => onUpdateResourcePrefs({ lazyInit: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B1328] border border-[#172442] cursor-pointer">
              <span className="text-slate-200">Network-Aware Loading</span>
              <input
                type="checkbox"
                checked={resourcePrefs.networkAwareLoading}
                onChange={(e) => onUpdateResourcePrefs({ networkAwareLoading: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B1328] border border-[#172442] cursor-pointer">
              <span className="text-slate-200">Virtualized Grid (&gt;18 slots)</span>
              <input
                type="checkbox"
                checked={resourcePrefs.virtualizedGrid}
                onChange={(e) => onUpdateResourcePrefs({ virtualizedGrid: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B1328] border border-[#172442] cursor-pointer">
              <span className="text-slate-200">Memory-Conscious Guard</span>
              <input
                type="checkbox"
                checked={resourcePrefs.memoryGuardEnabled}
                onChange={(e) => onUpdateResourcePrefs({ memoryGuardEnabled: e.target.checked })}
                className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
              />
            </label>

            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B1328] border border-[#172442]">
              <span className="text-slate-200">Auto-Unload Idle</span>
              <select
                value={resourcePrefs.autoUnloadMinutes}
                onChange={(e) =>
                  onUpdateResourcePrefs({ autoUnloadMinutes: Number(e.target.value) })
                }
                aria-label="Auto unload idle timeout"
                className="h-7 px-2 rounded bg-[#070D1D] border border-[#1E2E52] text-xs font-mono-num text-white"
              >
                <option value={0}>Off</option>
                <option value={1}>1 min</option>
                <option value={2}>2 min</option>
                <option value={5}>5 min</option>
                <option value={10}>10 min</option>
                <option value={15}>15 min</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => sweepIdlePlayers(true)}
                disabled={slots.length === 0}
                className="flex-1 h-full px-3 py-2 rounded-lg bg-[#0B1328] hover:bg-[#142244] disabled:opacity-40 border border-[#1E2E52] text-xs font-medium text-amber-300"
              >
                Unload Idle Players
              </button>
              <button
                type="button"
                onClick={() => cleanupStudioSession(false)}
                disabled={slots.length === 0}
                className="flex-1 h-full px-3 py-2 rounded-lg bg-red-500/10 hover:bg-red-500/20 disabled:opacity-40 border border-red-500/30 text-xs font-medium text-red-300 inline-flex items-center justify-center gap-1"
                title="Destroy all mounted YouTube players cleanly without deleting slot links"
              >
                <PowerOff className="w-3.5 h-3.5" />
                End Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Network Congestion & Automatic Protection Notice (only shown when Follow Network Rules is ON) */}
      {followNetworkRules &&
        slots.length > 0 &&
        (networkMonitor.health.congestionDetected || protectedCount > 0) && (
          <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 font-semibold">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  {networkMonitor.health.congestionDetected
                    ? `${networkMonitor.health.stabilityLabel}: ${networkMonitor.health.congestionReasons[0]}`
                    : `${protectedCount} inactive player(s) paused by Automatic Network Protection`}
                </span>
              </div>
              <div className="text-[11px] text-amber-200/80">
                {networkMonitor.health.recommendations[0]}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => sweepIdlePlayers(true)}
                className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#24396B] text-[11px] font-medium text-amber-200 inline-flex items-center gap-1"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                Unload Inactive
              </button>
              {protectedCount > 0 && (
                <button
                  type="button"
                  onClick={() => onProtectionPauseChange(() => ({}))}
                  className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300"
                >
                  Resume Protected ({protectedCount})
                </button>
              )}
              {networkMonitor.config.protectionEnabled && (
                <button
                  type="button"
                  onClick={() => networkMonitor.setManualOverride(!networkMonitor.manualOverride)}
                  className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#24396B] text-[11px] font-medium text-white inline-flex items-center gap-1"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                  {networkMonitor.manualOverride ? 'Restore Auto Protection' : 'Manual Override'}
                </button>
              )}
              <button
                type="button"
                onClick={onOpenNetworkMonitor}
                className="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-[11px] font-semibold text-white"
              >
                Network Monitor
              </button>
            </div>
          </div>
        )}

      {/* High Active Player Limit / Queue / Unloaded Notice (only when Follow Network Rules is ON) */}
      {followNetworkRules &&
        sysResources.online &&
        (activeMountedCount > 6 || activeMountedCount < visibleWindowSlots.length || unloadedCount > 0) &&
        slots.length > 0 && (
          <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {activeMountedCount < visibleWindowSlots.length
                  ? `${activeMountedCount} of ${visibleWindowSlots.length} visible slots active (${
                      visibleWindowSlots.length - activeMountedCount
                    } queued/unloaded).`
                  : `${activeMountedCount} active YouTube iframe players mounted (${networkPolicy.label}).`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {unloadedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setUnloadedReasons({});
                    onProtectionPauseChange(() => ({}));
                  }}
                  className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 underline whitespace-nowrap"
                >
                  Resume Unloaded ({unloadedCount})
                </button>
              )}
              {activeMountedCount < slots.length && (
                <button
                  type="button"
                  onClick={() => {
                    setUnloadedReasons({});
                    onProtectionPauseChange(() => ({}));
                    onActiveLimitChange(Math.min(Math.max(slots.length, 16), 250));
                  }}
                  className="text-xs font-semibold text-cyan-300 hover:text-cyan-200 underline whitespace-nowrap"
                >
                  Activate Up To {slots.length}
                </button>
              )}
              {activeMountedCount > 6 && (
                <button
                  type="button"
                  onClick={() => {
                    setManuallyActivatedIds(new Set());
                    onActiveLimitChange(4);
                  }}
                  className="text-xs font-semibold underline whitespace-nowrap"
                >
                  Reset Limit to 4
                </button>
              )}
            </div>
          </div>
        )}

      {/* Quick Paste & Duplicate Bar */}
      {pickerOpen && (
        <div className="p-3.5 rounded-xl bg-[#070D1D] border border-[#1A2744] space-y-3">
          <form onSubmit={handleQuickAddSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              onPaste={handleQuickUrlPaste}
              placeholder="Paste any YouTube video URL to duplicate (e.g. 4, 25, 100, 150 copies)..."
              className="flex-1 h-9 px-3 rounded-lg bg-[#0B1328] border border-[#1E2E52] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={addingQuick || !quickUrl.trim()}
              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <CopyPlus className="w-3.5 h-3.5" />
              {addingQuick ? 'Loading...' : 'Duplicate / Add'}
            </button>
          </form>

          {libraryVideos.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-400">Quick Pick from Library:</div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {libraryVideos.slice(0, 12).map((v) => (
                  <button
                    key={v.youtubeId}
                    type="button"
                    onClick={() => {
                      if (onDuplicateVideo) {
                        onDuplicateVideo(v);
                        return;
                      }
                      onUpdateSlots((prev) => {
                        if (prev.length >= 250) return prev;
                        return [
                          ...prev,
                          {
                            slotId: `${v.youtubeId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                            youtubeId: v.youtubeId,
                            title: v.title,
                            channelTitle: v.channelTitle,
                            thumbnailUrl: v.thumbnailUrl,
                            duration: v.duration,
                            url: v.url,
                            order: prev.length,
                            muted: prev.length > 0,
                            volume: masterVolume,
                            speed: playbackSpeed,
                          },
                        ];
                      });
                    }}
                    className="flex items-center gap-2 p-1.5 pr-3 rounded-lg bg-[#0B1328] hover:bg-[#132040] border border-[#1E2E52] shrink-0 max-w-[220px] text-left"
                  >
                    <img
                      src={v.thumbnailUrl}
                      alt={v.title}
                      referrerPolicy="no-referrer"
                      className="w-10 h-7 rounded object-cover shrink-0"
                    />
                    <span className="text-[11px] text-white truncate">{v.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {workspaces.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#14203B]">
              <span className="text-[11px] text-slate-400 flex items-center gap-1">
                <FolderOpen className="w-3.5 h-3.5" />
                Saved Workspaces:
              </span>
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    cleanupStudioSession(false);
                    onLoadWorkspace(ws);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#24396B] text-[11px] text-cyan-300"
                >
                  {ws.name} ({ws.slots.length})
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Virtualized Player Window Header (when slots > 18) */}
      {isVirtualized && (
        <div className="px-3.5 py-2.5 rounded-xl bg-[#070D1D] border border-[#1B2B4F] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <Layers className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              Virtualized Grid: rendering slots{' '}
              <span className="font-mono-num text-white font-semibold">
                {clampedStart + 1}–{Math.min(clampedStart + VIRTUAL_WINDOW_SIZE, slots.length)}
              </span>{' '}
              of <span className="font-mono-num text-white font-semibold">{slots.length}</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={clampedStart === 0}
              onClick={() => setVirtualStart((cur) => Math.max(0, cur - VIRTUAL_WINDOW_SIZE))}
              className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] disabled:opacity-40 border border-[#1E2E52] text-slate-200 inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={clampedStart + VIRTUAL_WINDOW_SIZE >= slots.length}
              onClick={() =>
                setVirtualStart((cur) =>
                  Math.min(Math.max(0, slots.length - VIRTUAL_WINDOW_SIZE), cur + VIRTUAL_WINDOW_SIZE),
                )
              }
              className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] disabled:opacity-40 border border-[#1E2E52] text-slate-200 inline-flex items-center gap-1"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onUpdateResourcePrefs({ virtualizedGrid: false })}
              className="px-2.5 py-1 rounded-lg bg-[#0B1328] hover:bg-[#142244] border border-[#1E2E52] text-cyan-300"
            >
              Show All
            </button>
          </div>
        </div>
      )}

      {/* Video Player Grid */}
      {slots.length === 0 ? (
        <div className="rounded-2xl bg-[#070D1D] border border-dashed border-[#24396B] p-8 md:p-10 text-center space-y-4">
          <Tv2 className="w-9 h-9 text-blue-400 mx-auto opacity-80" />
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-white">Your Multi-View Grid is Ready</h3>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Paste any YouTube video link below to choose how many copies to duplicate (up to 250x), or pick videos from your library.
            </p>
          </div>
          <form
            onSubmit={handleQuickAddSubmit}
            className="max-w-lg mx-auto flex flex-col sm:flex-row gap-2"
          >
            <input
              type="text"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              onPaste={handleQuickUrlPaste}
              placeholder="Paste YouTube video link (e.g. youtube.com/watch?v=...)"
              className="flex-1 h-10 px-3.5 rounded-xl bg-[#0B1328] border border-[#24396B] text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={addingQuick || !quickUrl.trim()}
              className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <CopyPlus className="w-3.5 h-3.5" />
              Duplicate Video
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onOpenLibrary}
              className="px-4 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#23355E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5 text-cyan-400" />
              Browse Video Library
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {isVirtualized && clampedStart > 0 && (
            <div
              ref={topSentinelRef}
              className="py-2 text-center text-[11px] text-slate-400 bg-[#070D1D] border border-[#15213E] rounded-xl"
            >
              Scroll up or click Prev to view earlier slots (1–{clampedStart})
            </div>
          )}

          <div className={`grid gap-3.5 ${gridClass}`}>
            {visibleWindowSlots.map((slot, windowIdx) => {
              const globalIndex = clampedStart + windowIdx;
              const shouldMount = mountedSlotSet.has(slot.slotId);
              const staggerDelayMs =
                slots.length > 8
                  ? Math.min(Math.floor(windowIdx / networkPolicy.batchSize) * networkPolicy.staggerMs, 15000)
                  : 0;

              return (
                <YouTubePlayerCard
                  key={slot.slotId}
                  slot={slot}
                  index={globalIndex}
                  totalSlots={slots.length}
                  shouldMountPlayer={shouldMount}
                  lazyInitEnabled={followNetworkRules && resourcePrefs.lazyInit}
                  staggerDelayMs={followNetworkRules ? staggerDelayMs : 0}
                  unloadedReason={
                    followNetworkRules
                      ? protectionPausedIds[slot.slotId] || unloadedReasons[slot.slotId]
                      : undefined
                  }
                  isMaximized={maximizedSlotId === slot.slotId}
                  globalSpeed={playbackSpeed}
                  preferredQuality={networkMonitor.config.preferredQuality}
                  autoplayOnReady={settings.autoplay}
                  onRegisterHandle={registerHandle}
                  onRuntimeChange={handleRuntimeChange}
                  onVisibilityChange={handleVisibilityChange}
                  onUpdateSlot={handleUpdateSlot}
                  onRemoveSlot={handleRemoveSlot}
                  onMoveSlot={handleMoveSlot}
                  onToggleMaximize={(id) =>
                    setMaximizedSlotId((cur) => (cur === id ? null : id))
                  }
                  onManualActivate={handleManualActivate}
                  onRecordPlay={onRecordHistory}
                />
              );
            })}
          </div>

          {isVirtualized && clampedStart + VIRTUAL_WINDOW_SIZE < slots.length && (
            <div
              ref={bottomSentinelRef}
              className="py-2 text-center text-[11px] text-slate-400 bg-[#070D1D] border border-[#15213E] rounded-xl"
            >
              Scroll down or click Next to load more slots ({slots.length - (clampedStart + VIRTUAL_WINDOW_SIZE)} remaining)
            </div>
          )}
        </div>
      )}

      {/* Global ViewSync Playback Control Bar */}
      <div className="pt-2 border-t border-[#15213E] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handlePlayAll}
            disabled={slots.length === 0}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            Play All
          </button>
          <button
            type="button"
            onClick={handlePauseAll}
            disabled={slots.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Pause className="w-3.5 h-3.5" />
            Pause All
          </button>
          <button
            type="button"
            onClick={handleRestartAll}
            disabled={slots.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Restart All
          </button>
          <button
            type="button"
            onClick={handleMuteAll}
            disabled={slots.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <VolumeX className="w-3.5 h-3.5" />
            Mute All
          </button>
          <button
            type="button"
            onClick={handleUnmuteAll}
            disabled={slots.length === 0}
            className="px-3.5 py-2 rounded-xl bg-[#070D1D] hover:bg-[#132040] disabled:opacity-40 border border-[#1E2E52] text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Unmute All
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Master Volume */}
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Volume2 className="w-3.5 h-3.5" />
            <input
              type="range"
              min={0}
              max={100}
              value={masterVolume}
              onChange={(e) => handleMasterVolume(Number(e.target.value))}
              aria-label="Master volume"
              className="w-20 h-1.5 accent-blue-500 cursor-pointer"
            />
            <span className="font-mono-num text-slate-300 w-8">{masterVolume}%</span>
          </div>

          {/* Quality Selector */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Quality:</span>
            <select
              value={networkMonitor.config.preferredQuality}
              onChange={(e) => handleGlobalQuality(e.target.value)}
              aria-label="Global playback quality"
              className="h-8 px-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs font-mono-num text-cyan-300"
            >
              {YOUTUBE_QUALITY_PRESETS.map((q) => (
                <option key={q.value} value={q.value}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>

          {/* Speed Selector */}
          <div className="flex items-center gap-1.5 text-xs text-slate-400">
            <span>Speed:</span>
            <select
              value={playbackSpeed}
              onChange={(e) => handleGlobalSpeed(Number(e.target.value))}
              aria-label="Global playback speed"
              className="h-8 px-2.5 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs font-mono-num text-white"
            >
              <option value={0.25}>0.25x</option>
              <option value={0.5}>0.5x</option>
              <option value={0.75}>0.75x</option>
              <option value={1}>1.0x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
              <option value={2}>2.0x</option>
            </select>
          </div>

          {slots.length > 0 && (
            <button
              type="button"
              onClick={() => cleanupStudioSession(true)}
              className="h-8 px-3 rounded-xl bg-[#070D1D] hover:bg-red-500/15 border border-[#1E2E52] hover:border-red-500/40 text-xs text-slate-300 hover:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}

          {/* Fullscreen Toggle */}
          <button
            type="button"
            onClick={toggleFullscreen}
            className="h-8 px-3.5 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#23355E] text-xs font-medium text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {isFullscreen ? (
              <>
                <Minimize className="w-3.5 h-3.5 text-cyan-400" />
                Exit Fullscreen
              </>
            ) : (
              <>
                <Maximize className="w-3.5 h-3.5 text-cyan-400" />
                Fullscreen
              </>
            )}
          </button>
        </div>
      </div>

      {/* Save Workspace Modal */}
      {saveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Bookmark className="w-4 h-4 text-cyan-400" />
              <h3 className="text-base font-semibold text-white">Save Multi-View Workspace</h3>
            </div>
            <p className="text-xs text-slate-400">
              Saves your {Math.min(slots.length, 16)} selected video(s), {layout}-grid layout, player limit, speed ({playbackSpeed}x), and volume ({masterVolume}%).
            </p>
            <input
              type="text"
              value={workspaceName}
              onChange={(e) => setWorkspaceName(e.target.value)}
              placeholder="e.g., Live Comparison Setup"
              className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white placeholder-slate-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (!workspaceName.trim()) return;
                  setSavingWs(true);
                  try {
                    await onSaveWorkspace(workspaceName.trim());
                    setWorkspaceName('');
                    setSaveModalOpen(false);
                  } finally {
                    setSavingWs(false);
                  }
                }}
                disabled={savingWs || !workspaceName.trim()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {savingWs ? 'Saving...' : 'Save Workspace'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
