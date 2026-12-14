import { useEffect, useState } from 'react';

export interface ResourcePreferences {
  followNetworkRules: boolean;
  lazyInit: boolean;
  autoUnloadMinutes: number; // 0 = disabled, otherwise minutes of idle before auto-unload
  networkAwareLoading: boolean;
  virtualizedGrid: boolean;
  memoryGuardEnabled: boolean;
}

export const DEFAULT_RESOURCE_PREFS: ResourcePreferences = {
  followNetworkRules: false,
  lazyInit: true,
  autoUnloadMinutes: 5,
  networkAwareLoading: true,
  virtualizedGrid: true,
  memoryGuardEnabled: true,
};

const RESOURCE_PREFS_KEY = 'viewsync_resource_prefs_v1';

export function loadResourcePreferences(): ResourcePreferences {
  try {
    const raw = window.localStorage.getItem(RESOURCE_PREFS_KEY);
    if (!raw) return DEFAULT_RESOURCE_PREFS;
    const parsed = JSON.parse(raw) as Partial<ResourcePreferences>;
    return {
      followNetworkRules: parsed.followNetworkRules ?? false,
      lazyInit: parsed.lazyInit ?? DEFAULT_RESOURCE_PREFS.lazyInit,
      autoUnloadMinutes:
        typeof parsed.autoUnloadMinutes === 'number' && parsed.autoUnloadMinutes >= 0
          ? parsed.autoUnloadMinutes
          : DEFAULT_RESOURCE_PREFS.autoUnloadMinutes,
      networkAwareLoading:
        parsed.networkAwareLoading ?? DEFAULT_RESOURCE_PREFS.networkAwareLoading,
      virtualizedGrid: parsed.virtualizedGrid ?? DEFAULT_RESOURCE_PREFS.virtualizedGrid,
      memoryGuardEnabled:
        parsed.memoryGuardEnabled ?? DEFAULT_RESOURCE_PREFS.memoryGuardEnabled,
    };
  } catch {
    return DEFAULT_RESOURCE_PREFS;
  }
}

export function saveResourcePreferences(prefs: ResourcePreferences): void {
  try {
    window.localStorage.setItem(RESOURCE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

interface NetworkInformationLike extends EventTarget {
  effectiveType?: 'slow-2g' | '2g' | '3g' | '4g';
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

interface BrowserMemoryLike {
  usedJSHeapSize?: number;
  jsHeapSizeLimit?: number;
}

export interface SystemResourceSnapshot {
  online: boolean;
  effectiveType: 'offline' | 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';
  downlinkMbps: number | null;
  saveData: boolean;
  deviceMemoryGb: number | null;
  usedHeapMb: number | null;
  heapLimitMb: number | null;
  heapPercent: number | null;
}

export interface NetworkLoadingPolicy {
  tier: 'offline' | 'constrained' | 'moderate' | 'fast';
  label: string;
  maxRecommendedPlayers: number;
  staggerMs: number;
  batchSize: number;
}

function readSnapshot(): SystemResourceSnapshot {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & {
        connection?: NetworkInformationLike;
        mozConnection?: NetworkInformationLike;
        webkitConnection?: NetworkInformationLike;
        deviceMemory?: number;
      })
    : undefined;

  const conn = nav?.connection || nav?.mozConnection || nav?.webkitConnection;
  const online = nav ? nav.onLine : true;

  const perfMem =
    typeof performance !== 'undefined'
      ? (performance as Performance & { memory?: BrowserMemoryLike }).memory
      : undefined;

  const usedHeapMb =
    perfMem?.usedJSHeapSize && Number.isFinite(perfMem.usedJSHeapSize)
      ? Math.round(perfMem.usedJSHeapSize / (1024 * 1024))
      : null;
  const heapLimitMb =
    perfMem?.jsHeapSizeLimit && Number.isFinite(perfMem.jsHeapSizeLimit)
      ? Math.round(perfMem.jsHeapSizeLimit / (1024 * 1024))
      : null;
  const heapPercent =
    usedHeapMb !== null && heapLimitMb !== null && heapLimitMb > 0
      ? Math.min(100, Math.round((usedHeapMb / heapLimitMb) * 100))
      : null;

  return {
    online,
    effectiveType: !online ? 'offline' : conn?.effectiveType || 'unknown',
    downlinkMbps:
      typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null,
    saveData: Boolean(conn?.saveData),
    deviceMemoryGb:
      typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
        ? nav.deviceMemory
        : null,
    usedHeapMb,
    heapLimitMb,
    heapPercent,
  };
}

export function computeNetworkLoadingPolicy(
  snapshot: SystemResourceSnapshot,
  networkAwareEnabled: boolean,
): NetworkLoadingPolicy {
  if (!snapshot.online) {
    return {
      tier: 'offline',
      label: 'Offline (paused)',
      maxRecommendedPlayers: 0,
      staggerMs: 1000,
      batchSize: 1,
    };
  }

  if (!networkAwareEnabled) {
    return {
      tier: 'fast',
      label:
        snapshot.effectiveType !== 'unknown'
          ? `${snapshot.effectiveType.toUpperCase()} (Unthrottled)`
          : 'Unthrottled',
      maxRecommendedPlayers: 250,
      staggerMs: 140,
      batchSize: 4,
    };
  }

  if (snapshot.saveData || snapshot.effectiveType === 'slow-2g' || snapshot.effectiveType === '2g') {
    return {
      tier: 'constrained',
      label: snapshot.saveData ? 'Data Saver (Max 2)' : `${snapshot.effectiveType.toUpperCase()} (Max 2)`,
      maxRecommendedPlayers: 2,
      staggerMs: 700,
      batchSize: 1,
    };
  }

  if (
    snapshot.effectiveType === '3g' ||
    (snapshot.downlinkMbps !== null && snapshot.downlinkMbps < 2.5)
  ) {
    return {
      tier: 'moderate',
      label:
        snapshot.downlinkMbps !== null
          ? `3G / ${snapshot.downlinkMbps.toFixed(1)} Mbps (Max 4)`
          : '3G Connection (Max 4)',
      maxRecommendedPlayers: 4,
      staggerMs: 400,
      batchSize: 2,
    };
  }

  if (snapshot.deviceMemoryGb !== null && snapshot.deviceMemoryGb <= 2) {
    return {
      tier: 'moderate',
      label: `Low-RAM Device (${snapshot.deviceMemoryGb} GB · Max 6)`,
      maxRecommendedPlayers: 6,
      staggerMs: 320,
      batchSize: 2,
    };
  }

  const speedText =
    snapshot.downlinkMbps !== null ? ` · ${snapshot.downlinkMbps.toFixed(1)} Mbps` : '';
  return {
    tier: 'fast',
    label:
      snapshot.effectiveType !== 'unknown'
        ? `${snapshot.effectiveType.toUpperCase()}${speedText}`
        : `High Speed${speedText}`,
    maxRecommendedPlayers: 250,
    staggerMs: 160,
    batchSize: 4,
  };
}

export function useSystemResources(): SystemResourceSnapshot {
  const [snapshot, setSnapshot] = useState<SystemResourceSnapshot>(() => readSnapshot());

  useEffect(() => {
    const refresh = () => setSnapshot(readSnapshot());

    const nav = navigator as Navigator & {
      connection?: NetworkInformationLike;
      mozConnection?: NetworkInformationLike;
      webkitConnection?: NetworkInformationLike;
    };
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;

    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    conn?.addEventListener?.('change', refresh);

    const timer = window.setInterval(refresh, 5000);

    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      conn?.removeEventListener?.('change', refresh);
      window.clearInterval(timer);
    };
  }, []);

  return snapshot;
}
