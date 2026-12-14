import { Activity, Bookmark, ExternalLink, Layers, PlaySquare, Zap } from 'lucide-react';
import { computeNetworkLoadingPolicy, useSystemResources } from '../lib/resourceManager.ts';
import type { PlayerRuntimeState } from '../types/viewsync.ts';

interface QuickStatsCardProps {
  totalVideos: number;
  externalLinksCount: number;
  collectionsCount: number;
  activePlayerLimit: number;
  runtimeStates: PlayerRuntimeState[];
  channelConnected: boolean;
  performanceMode: boolean;
  networkAwareLoading?: boolean;
}

export function QuickStatsCard({
  totalVideos,
  externalLinksCount,
  collectionsCount,
  activePlayerLimit,
  runtimeStates,
  channelConnected,
  performanceMode,
  networkAwareLoading = true,
}: QuickStatsCardProps) {
  const sysResources = useSystemResources();
  const networkPolicy = computeNetworkLoadingPolicy(sysResources, networkAwareLoading);

  const activeMounted = runtimeStates.filter(
    (s) => s.status !== 'deferred' && s.status !== 'unloaded',
  ).length;
  const unloadedCount = runtimeStates.filter((s) => s.status === 'unloaded').length;
  const bufferingCount = runtimeStates.filter((s) => s.status === 'buffering').length;
  const loadingCount = runtimeStates.filter((s) => s.status === 'loading').length;
  const failedCount = runtimeStates.filter((s) => s.status === 'error').length;

  let perfLabel: 'Excellent' | 'Good' | 'Heavy Load' | 'Reduce Active Players' = 'Excellent';
  let perfColor = 'text-emerald-400';

  if (!sysResources.online) {
    perfLabel = 'Heavy Load';
    perfColor = 'text-red-400';
  } else if (failedCount > 0 || activeMounted > 9 || (sysResources.heapPercent ?? 0) >= 82 || bufferingCount >= 3) {
    perfLabel = activeMounted > 9 || (sysResources.heapPercent ?? 0) >= 82 ? 'Reduce Active Players' : 'Heavy Load';
    perfColor = activeMounted > 9 || (sysResources.heapPercent ?? 0) >= 82 ? 'text-red-400' : 'text-amber-400';
  } else if (activeMounted >= 5 || loadingCount >= 3 || bufferingCount >= 1) {
    perfLabel = 'Heavy Load';
    perfColor = 'text-amber-400';
  } else if (activeMounted >= 3) {
    perfLabel = 'Good';
    perfColor = 'text-cyan-400';
  }

  const heapText =
    sysResources.usedHeapMb !== null
      ? `${sysResources.usedHeapMb} MB JS Heap`
      : sysResources.deviceMemoryGb !== null
        ? `${sysResources.deviceMemoryGb} GB RAM`
        : null;

  return (
    <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-3 h-full flex flex-col justify-between">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Quick Stats</h3>
        </div>
        <span className={`text-[11px] font-semibold ${perfColor}`}>{perfLabel}</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <PlaySquare className="w-3.5 h-3.5 text-blue-400" />
            <span>Total Videos</span>
          </div>
          <div className="text-base font-bold text-white font-mono-num mt-1">
            {totalVideos.toLocaleString()}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <ExternalLink className="w-3.5 h-3.5 text-cyan-400" />
            <span>External Links</span>
          </div>
          <div className="text-base font-bold text-white font-mono-num mt-1">
            {externalLinksCount.toLocaleString()}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Bookmark className="w-3.5 h-3.5 text-emerald-400" />
            <span>Collections</span>
          </div>
          <div className="text-base font-bold text-white font-mono-num mt-1">
            {collectionsCount.toLocaleString()}
          </div>
        </div>

        <div className="p-3 rounded-xl bg-[#070D1D] border border-[#162340]">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Layers className="w-3.5 h-3.5 text-amber-400" />
            <span>Active Players</span>
          </div>
          <div className="text-base font-bold text-white font-mono-num mt-1">
            {activeMounted}{' '}
            <span className="text-[11px] text-slate-500 font-normal">/ {activePlayerLimit}</span>
          </div>
        </div>
      </div>

      <div className="pt-2 border-t border-[#15213E] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <div className="flex items-center gap-2 font-mono-num">
          <span>Idle Unloaded: {unloadedCount}</span>
          <span>·</span>
          <span>Failed: {failedCount}</span>
        </div>
        <div className="flex items-center gap-1.5 truncate">
          <Zap className="w-3 h-3 text-cyan-400 shrink-0" />
          <span className="truncate">
            {performanceMode
              ? 'Eco Mode'
              : heapText || (channelConnected ? 'YouTube Synced' : networkPolicy.label)}
          </span>
        </div>
      </div>
    </div>
  );
}
