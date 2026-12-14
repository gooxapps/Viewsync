import { estimateQualityBitrateMbps } from './youtubePlayerApi.ts';
import type { SystemResourceSnapshot } from './resourceManager.ts';
import type { PlayerRuntimeState } from '../types/viewsync.ts';

export interface NetworkConfig {
  protectionEnabled: boolean;
  preferredQuality: string;
  bufferingWarningThreshold: number;
  monitoringIntervalSec: number;
  autoRecoverOnHealthy: boolean;
  sharedNetworkReservePercent: number;
}

export const DEFAULT_NETWORK_CONFIG: NetworkConfig = {
  protectionEnabled: false,
  preferredQuality: 'tiny',
  bufferingWarningThreshold: 2,
  monitoringIntervalSec: 10,
  autoRecoverOnHealthy: false,
  sharedNetworkReservePercent: 25,
};

export interface SpeedTestResult {
  timestamp: number;
  downloadMbps: number | null;
  uploadMbps: number | null;
  latencyMs: number | null;
  minLatencyMs: number | null;
  maxLatencyMs: number | null;
  jitterMs: number | null;
  probeLossPercent: number;
  probesSent: number;
  probesFailed: number;
  stabilityRating: 'stable' | 'fair' | 'unstable' | 'disconnected';
  methodologyNote: string;
}

export interface SpeedTestProgress {
  phase: 'idle' | 'latency' | 'download' | 'upload' | 'complete' | 'cancelled' | 'error';
  percent: number;
  message: string;
  liveLatencyMs?: number | null;
  liveDownloadMbps?: number | null;
  liveUploadMbps?: number | null;
}

export interface NetworkHistorySample {
  timestamp: number;
  latencyMs: number | null;
  jitterMs: number | null;
  probeLossPercent: number;
  capacityMbps: number | null;
  capacitySource: 'speed_test' | 'browser_estimate' | 'unavailable';
  estimatedUsageMbps: number;
  activePlayers: number;
  bufferingPlayers: number;
  stalledPlayers: number;
  stabilityStatus: 'stable' | 'fair' | 'congested' | 'disconnected';
}

export interface DiagnosticDimension {
  severity: 'ok' | 'warning' | 'critical';
  title: string;
  summary: string;
}

export interface NetworkHealthEvaluation {
  stabilityStatus: 'stable' | 'fair' | 'congested' | 'disconnected';
  stabilityLabel: string;
  capacityMbps: number | null;
  capacitySource: 'speed_test' | 'browser_estimate' | 'unavailable';
  availableCapacityMbps: number | null;
  estimatedUsageMbps: number;
  usagePercentOfAvailable: number | null;
  activePlayersCount: number;
  playingPlayersCount: number;
  bufferingPlayersCount: number;
  stalledPlayersCount: number;
  failedPlayersCount: number;
  restrictionFailedCount: number;
  totalBufferingIncidents: number;
  congestionDetected: boolean;
  congestionReasons: string[];
  diagnostics: {
    network: DiagnosticDimension;
    memory: DiagnosticDimension;
    youtube: DiagnosticDimension;
  };
  recommendations: string[];
}

const NETWORK_CONFIG_KEY = 'viewsync_network_config_v1';
const QUALITY_144P_MIGRATION_KEY = 'viewsync_quality_default_144p_v1';
const SPEED_TEST_KEY = 'viewsync_speed_test_v1';
const NETWORK_HISTORY_KEY = 'viewsync_network_history_v1';

export function loadNetworkConfig(): NetworkConfig {
  try {
    const raw = window.localStorage.getItem(NETWORK_CONFIG_KEY);
    if (!raw) return DEFAULT_NETWORK_CONFIG;
    const parsed = JSON.parse(raw) as Partial<NetworkConfig>;
    let preferredQuality =
      typeof parsed.preferredQuality === 'string' && parsed.preferredQuality.trim()
        ? parsed.preferredQuality
        : DEFAULT_NETWORK_CONFIG.preferredQuality;

    if (!window.localStorage.getItem(QUALITY_144P_MIGRATION_KEY)) {
      window.localStorage.setItem(QUALITY_144P_MIGRATION_KEY, '1');
      if (preferredQuality === 'auto') {
        preferredQuality = 'tiny';
        saveNetworkConfig({
          ...DEFAULT_NETWORK_CONFIG,
          ...parsed,
          preferredQuality: 'tiny',
        });
      }
    }

    return {
      protectionEnabled: parsed.protectionEnabled ?? DEFAULT_NETWORK_CONFIG.protectionEnabled,
      preferredQuality,
      bufferingWarningThreshold:
        typeof parsed.bufferingWarningThreshold === 'number' &&
        parsed.bufferingWarningThreshold >= 1 &&
        parsed.bufferingWarningThreshold <= 20
          ? Math.round(parsed.bufferingWarningThreshold)
          : DEFAULT_NETWORK_CONFIG.bufferingWarningThreshold,
      monitoringIntervalSec:
        typeof parsed.monitoringIntervalSec === 'number' &&
        parsed.monitoringIntervalSec >= 5 &&
        parsed.monitoringIntervalSec <= 120
          ? Math.round(parsed.monitoringIntervalSec)
          : DEFAULT_NETWORK_CONFIG.monitoringIntervalSec,
      autoRecoverOnHealthy:
        parsed.autoRecoverOnHealthy ?? DEFAULT_NETWORK_CONFIG.autoRecoverOnHealthy,
      sharedNetworkReservePercent:
        typeof parsed.sharedNetworkReservePercent === 'number' &&
        parsed.sharedNetworkReservePercent >= 10 &&
        parsed.sharedNetworkReservePercent <= 60
          ? Math.round(parsed.sharedNetworkReservePercent)
          : DEFAULT_NETWORK_CONFIG.sharedNetworkReservePercent,
    };
  } catch {
    return DEFAULT_NETWORK_CONFIG;
  }
}

export function saveNetworkConfig(config: NetworkConfig): void {
  try {
    window.localStorage.setItem(NETWORK_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // ignore quota errors
  }
}

export function loadLastSpeedTest(): SpeedTestResult | null {
  try {
    const raw = window.localStorage.getItem(SPEED_TEST_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SpeedTestResult;
  } catch {
    return null;
  }
}

export function saveLastSpeedTest(result: SpeedTestResult): void {
  try {
    window.localStorage.setItem(SPEED_TEST_KEY, JSON.stringify(result));
  } catch {
    // ignore quota errors
  }
}

export function loadNetworkHistory(): NetworkHistorySample[] {
  try {
    const raw = window.localStorage.getItem(NETWORK_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as NetworkHistorySample[]).slice(-60) : [];
  } catch {
    return [];
  }
}

export function saveNetworkHistory(samples: NetworkHistorySample[]): void {
  try {
    window.localStorage.setItem(NETWORK_HISTORY_KEY, JSON.stringify(samples.slice(-60)));
  } catch {
    // ignore quota errors
  }
}

export async function measureQuickPing(
  timeoutMs = 3500,
): Promise<{ ok: boolean; latencyMs: number | null }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, latencyMs: null };
  }
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const start = performance.now();
  try {
    const resp = await fetch(`/api/network/ping?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    const elapsed = performance.now() - start;
    if (!resp.ok) {
      return { ok: false, latencyMs: null };
    }
    return { ok: true, latencyMs: Math.round(elapsed * 10) / 10 };
  } catch {
    return { ok: false, latencyMs: null };
  } finally {
    window.clearTimeout(timer);
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function computeJitter(rtts: number[]): number | null {
  if (rtts.length < 2) return null;
  let diffSum = 0;
  for (let i = 1; i < rtts.length; i++) {
    diffSum += Math.abs(rtts[i] - rtts[i - 1]);
  }
  return Math.round((diffSum / (rtts.length - 1)) * 10) / 10;
}

export async function runNetworkSpeedTest(
  onProgress: (progress: SpeedTestProgress) => void,
  signal?: AbortSignal,
): Promise<SpeedTestResult> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Device appears offline. Restore internet connectivity before running the speed test.');
  }

  // Phase 1: Latency, Jitter & HTTP Probe Loss (10 lightweight probes)
  const totalProbes = 10;
  const rtts: number[] = [];
  let probesFailed = 0;

  for (let i = 0; i < totalProbes; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    onProgress({
      phase: 'latency',
      percent: Math.round(((i + 1) / totalProbes) * 28),
      message: `Measuring latency & jitter (probe ${i + 1}/${totalProbes})...`,
      liveLatencyMs: rtts.length > 0 ? rtts[rtts.length - 1] : null,
    });

    const probeAbort = new AbortController();
    const timer = window.setTimeout(() => probeAbort.abort(), 3000);
    const onOuterAbort = () => probeAbort.abort();
    signal?.addEventListener('abort', onOuterAbort, { once: true });

    const start = performance.now();
    try {
      const resp = await fetch(`/api/network/ping?i=${i}&t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: probeAbort.signal,
      });
      const rtt = performance.now() - start;
      if (resp.ok) {
        rtts.push(Math.round(rtt * 10) / 10);
      } else {
        probesFailed += 1;
      }
    } catch (err) {
      if (signal?.aborted) {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', onOuterAbort);
        throw err;
      }
      probesFailed += 1;
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onOuterAbort);
    }

    if (i < totalProbes - 1) {
      await new Promise((r) => window.setTimeout(r, 80));
    }
  }

  const latencyMs = median(rtts);
  const minLatencyMs = rtts.length > 0 ? Math.min(...rtts) : null;
  const maxLatencyMs = rtts.length > 0 ? Math.max(...rtts) : null;
  const jitterMs = computeJitter(rtts);
  const probeLossPercent = Math.round((probesFailed / totalProbes) * 1000) / 10;

  // Phase 2: Download throughput (256 KB warmup + 1 MB + 2 MB)
  const downloadChunks = [256 * 1024, 1024 * 1024, 2 * 1024 * 1024];
  const dlSamples: number[] = [];

  for (let i = 0; i < downloadChunks.length; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const size = downloadChunks[i];
    onProgress({
      phase: 'download',
      percent: 30 + Math.round(((i + 1) / downloadChunks.length) * 35),
      message: `Measuring download throughput (${Math.round(size / 1024)} KB sample)...`,
      liveLatencyMs: latencyMs,
      liveDownloadMbps: dlSamples.length > 0 ? dlSamples[dlSamples.length - 1] : null,
    });

    const start = performance.now();
    const resp = await fetch(`/api/network/download?bytes=${size}&t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Download probe failed (HTTP ${resp.status})`);
    }
    const buf = await resp.arrayBuffer();
    const elapsedSec = Math.max((performance.now() - start) / 1000, 0.005);
    const mbps = Math.round(((buf.byteLength * 8) / elapsedSec / 1_000_000) * 100) / 100;
    // Skip tiny first sample if larger samples succeed, otherwise keep as fallback
    if (i > 0 || downloadChunks.length === 1) {
      dlSamples.push(mbps);
    }
  }

  const downloadMbps =
    dlSamples.length > 0
      ? Math.round((dlSamples.reduce((a, b) => a + b, 0) / dlSamples.length) * 100) / 100
      : null;

  // Phase 3: Upload throughput (256 KB + 768 KB)
  const uploadChunks = [256 * 1024, 768 * 1024];
  const ulSamples: number[] = [];

  for (let i = 0; i < uploadChunks.length; i++) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    const size = uploadChunks[i];
    onProgress({
      phase: 'upload',
      percent: 68 + Math.round(((i + 1) / uploadChunks.length) * 30),
      message: `Measuring upload throughput (${Math.round(size / 1024)} KB sample)...`,
      liveLatencyMs: latencyMs,
      liveDownloadMbps: downloadMbps,
      liveUploadMbps: ulSamples.length > 0 ? ulSamples[ulSamples.length - 1] : null,
    });

    const payload = new Uint8Array(size);
    // Fill slices quickly using crypto where small, deterministic pattern for speed
    for (let j = 0; j < payload.length; j += 65536) {
      const end = Math.min(j + 65536, payload.length);
      crypto.getRandomValues(payload.subarray(j, end));
    }

    const start = performance.now();
    const resp = await fetch(`/api/network/upload?t=${Date.now()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: payload,
      cache: 'no-store',
      signal,
    });
    if (!resp.ok) {
      throw new Error(`Upload probe failed (HTTP ${resp.status})`);
    }
    await resp.json();
    const elapsedSec = Math.max((performance.now() - start) / 1000, 0.005);
    const mbps = Math.round(((size * 8) / elapsedSec / 1_000_000) * 100) / 100;
    ulSamples.push(mbps);
  }

  const uploadMbps =
    ulSamples.length > 0
      ? Math.round((ulSamples.reduce((a, b) => a + b, 0) / ulSamples.length) * 100) / 100
      : null;

  let stabilityRating: SpeedTestResult['stabilityRating'] = 'stable';
  if (rtts.length === 0) {
    stabilityRating = 'disconnected';
  } else if (
    probeLossPercent >= 20 ||
    (latencyMs !== null && latencyMs >= 250) ||
    (jitterMs !== null && jitterMs >= 60)
  ) {
    stabilityRating = 'unstable';
  } else if (
    probeLossPercent > 0 ||
    (latencyMs !== null && latencyMs >= 110) ||
    (jitterMs !== null && jitterMs >= 25)
  ) {
    stabilityRating = 'fair';
  }

  const result: SpeedTestResult = {
    timestamp: Date.now(),
    downloadMbps,
    uploadMbps,
    latencyMs,
    minLatencyMs,
    maxLatencyMs,
    jitterMs,
    probeLossPercent,
    probesSent: totalProbes,
    probesFailed,
    stabilityRating,
    methodologyNote:
      'Browser-based HTTP throughput and RTT test against the ViewSync server. Reflects current shared-network path conditions, not raw ICMP packet loss or guaranteed YouTube CDN capacity.',
  };

  saveLastSpeedTest(result);
  onProgress({
    phase: 'complete',
    percent: 100,
    message: 'Network test complete.',
    liveLatencyMs: latencyMs,
    liveDownloadMbps: downloadMbps,
    liveUploadMbps: uploadMbps,
  });

  return result;
}

export function evaluateNetworkAndPlaybackHealth(params: {
  sysResources: SystemResourceSnapshot;
  lastSpeedTest: SpeedTestResult | null;
  latestPingMs: number | null;
  recentProbeLossPercent: number;
  recentJitterMs: number | null;
  connectionInterruptions: number;
  runtimeStates: PlayerRuntimeState[];
  config: NetworkConfig;
  activePlayerLimit: number;
}): NetworkHealthEvaluation {
  const {
    sysResources,
    lastSpeedTest,
    latestPingMs,
    recentProbeLossPercent,
    recentJitterMs,
    connectionInterruptions,
    runtimeStates,
    config,
    activePlayerLimit,
  } = params;

  const activePlayers = runtimeStates.filter(
    (s) => s.status !== 'deferred' && s.status !== 'unloaded',
  );
  const playingPlayers = runtimeStates.filter((s) => s.status === 'playing');
  const bufferingPlayers = runtimeStates.filter((s) => s.status === 'buffering');
  const stalledPlayers = runtimeStates.filter((s) => s.stalled);
  const failedPlayers = runtimeStates.filter((s) => s.status === 'error');
  const restrictionFailed = failedPlayers.filter((s) => s.errorCategory === 'youtube_restriction');
  const networkFailed = failedPlayers.filter((s) => s.errorCategory === 'network');

  const totalBufferingIncidents = runtimeStates.reduce(
    (acc, s) => acc + (s.bufferingCount || 0),
    0,
  );

  // Estimate current ViewSync stream demand based on playing + buffering streams & reported quality
  const estimatedUsageMbps =
    Math.round(
      runtimeStates
        .filter((s) => s.status === 'playing' || s.status === 'buffering' || s.status === 'loading')
        .reduce((sum, s) => {
          const quality = s.playbackQuality || s.selectedQuality || config.preferredQuality;
          return sum + estimateQualityBitrateMbps(quality);
        }, 0) * 100,
    ) / 100;

  // Determine capacity (prefer recent speed test within 30m, else browser NetworkInformation estimate)
  let capacityMbps: number | null = null;
  let capacitySource: NetworkHealthEvaluation['capacitySource'] = 'unavailable';

  const testAgeMs = lastSpeedTest ? Date.now() - lastSpeedTest.timestamp : Infinity;
  if (lastSpeedTest?.downloadMbps !== null && lastSpeedTest?.downloadMbps !== undefined && testAgeMs < 30 * 60_000) {
    capacityMbps = lastSpeedTest.downloadMbps;
    capacitySource = 'speed_test';
  } else if (sysResources.downlinkMbps !== null) {
    capacityMbps = sysResources.downlinkMbps;
    capacitySource = 'browser_estimate';
  } else if (lastSpeedTest?.downloadMbps !== null && lastSpeedTest?.downloadMbps !== undefined) {
    capacityMbps = lastSpeedTest.downloadMbps;
    capacitySource = 'speed_test';
  }

  const reserveFactor = 1 - Math.min(Math.max(config.sharedNetworkReservePercent, 10), 60) / 100;
  const availableCapacityMbps =
    capacityMbps !== null ? Math.round(capacityMbps * reserveFactor * 100) / 100 : null;

  const usagePercentOfAvailable =
    availableCapacityMbps !== null && availableCapacityMbps > 0
      ? Math.min(200, Math.round((estimatedUsageMbps / availableCapacityMbps) * 100))
      : null;

  const congestionReasons: string[] = [];

  if (!sysResources.online) {
    congestionReasons.push('Device is offline.');
  }
  if (bufferingPlayers.length >= config.bufferingWarningThreshold) {
    congestionReasons.push(
      `${bufferingPlayers.length} player(s) buffering simultaneously (threshold: ${config.bufferingWarningThreshold}).`,
    );
  }
  if (stalledPlayers.length > 0) {
    congestionReasons.push(`${stalledPlayers.length} player(s) stalled waiting for video data.`);
  }
  if (recentProbeLossPercent >= 15) {
    congestionReasons.push(`Elevated HTTP probe loss (${recentProbeLossPercent}%).`);
  }
  if (latestPingMs !== null && latestPingMs >= 250) {
    congestionReasons.push(`High server latency (${Math.round(latestPingMs)} ms).`);
  }
  if (recentJitterMs !== null && recentJitterMs >= 50) {
    congestionReasons.push(`High latency jitter (${Math.round(recentJitterMs)} ms).`);
  }
  if (usagePercentOfAvailable !== null && usagePercentOfAvailable >= 95 && activePlayers.length > 1) {
    congestionReasons.push(
      `Estimated stream demand (${estimatedUsageMbps.toFixed(1)} Mbps) approaches available shared headroom (${availableCapacityMbps?.toFixed(1)} Mbps).`,
    );
  }
  if (networkFailed.length > 0) {
    congestionReasons.push(`${networkFailed.length} player(s) failed due to network loading issues.`);
  }

  const congestionDetected = congestionReasons.length > 0;

  let stabilityStatus: NetworkHealthEvaluation['stabilityStatus'] = 'stable';
  let stabilityLabel = 'Stable';

  if (!sysResources.online || recentProbeLossPercent >= 50) {
    stabilityStatus = 'disconnected';
    stabilityLabel = 'Disconnected';
  } else if (
    stalledPlayers.length >= 2 ||
    bufferingPlayers.length >= config.bufferingWarningThreshold + 1 ||
    recentProbeLossPercent >= 20 ||
    (usagePercentOfAvailable !== null && usagePercentOfAvailable >= 115)
  ) {
    stabilityStatus = 'congested';
    stabilityLabel = 'Congested';
  } else if (congestionDetected || connectionInterruptions > 0 || sysResources.saveData) {
    stabilityStatus = 'fair';
    stabilityLabel = congestionDetected ? 'Congestion Warning' : 'Moderate';
  }

  // Separate Root-Cause Diagnostics: Network vs Device Memory vs YouTube Restrictions
  let networkDiag: DiagnosticDimension = {
    severity: 'ok',
    title: 'Network Path',
    summary:
      capacityMbps !== null
        ? `${capacitySource === 'speed_test' ? 'Measured' : 'Browser estimate'} ~${capacityMbps.toFixed(1)} Mbps (${availableCapacityMbps?.toFixed(1)} Mbps after ${config.sharedNetworkReservePercent}% shared-device reserve).`
        : 'Connection online; run Network Speed Test for measured throughput.',
  };

  if (!sysResources.online) {
    networkDiag = {
      severity: 'critical',
      title: 'Network Path',
      summary: 'Browser reports offline state. Playback cannot fetch new segments until reconnected.',
    };
  } else if (stabilityStatus === 'congested' || recentProbeLossPercent >= 15 || (latestPingMs ?? 0) >= 250) {
    networkDiag = {
      severity: 'critical',
      title: 'Network Path',
      summary:
        congestionReasons[0] ||
        'Network congestion detected; shared household traffic or ISP bottleneck is slowing video segments.',
    };
  } else if (bufferingPlayers.length > 0 || sysResources.saveData || sysResources.effectiveType === '3g' || sysResources.effectiveType === '2g') {
    networkDiag = {
      severity: 'warning',
      title: 'Network Path',
      summary:
        sysResources.saveData
          ? 'Browser Data Saver is active; bandwidth is constrained.'
          : `${bufferingPlayers.length} player(s) currently buffering. Shared network headroom may tighten under higher resolution.`,
    };
  }

  let memoryDiag: DiagnosticDimension = {
    severity: 'ok',
    title: 'Device Memory & Rendering',
    summary:
      sysResources.usedHeapMb !== null
        ? `JS Heap at ${sysResources.usedHeapMb} MB (${sysResources.heapPercent ?? 0}% of limit); ${activePlayers.length} iframe(s) mounted.`
        : sysResources.deviceMemoryGb !== null
          ? `${sysResources.deviceMemoryGb} GB device RAM detected; ${activePlayers.length} iframe(s) mounted.`
          : `${activePlayers.length} active iframe(s) mounted within limit (${activePlayerLimit}).`,
  };

  if ((sysResources.heapPercent ?? 0) >= 82 || activePlayers.length > 16) {
    memoryDiag = {
      severity: 'critical',
      title: 'Device Memory & Rendering',
      summary:
        (sysResources.heapPercent ?? 0) >= 82
          ? `High browser JS heap usage (${sysResources.heapPercent}%). Each YouTube iframe uses separate decoder memory; reduce active players or unload idle slots.`
          : `${activePlayers.length} simultaneous iframes mounted; high browser compositor and RAM pressure likely.`,
    };
  } else if (
    (sysResources.deviceMemoryGb !== null && sysResources.deviceMemoryGb <= 4 && activePlayers.length > 4) ||
    (sysResources.heapPercent ?? 0) >= 68
  ) {
    memoryDiag = {
      severity: 'warning',
      title: 'Device Memory & Rendering',
      summary: `Moderate memory load with ${activePlayers.length} mounted players. Keep Lazy Initialization and Auto-Unload enabled.`,
    };
  }

  let youtubeDiag: DiagnosticDimension = {
    severity: 'ok',
    title: 'YouTube Player & Restrictions',
    summary:
      'Active embeds are responding normally. Note: YouTube controls Adaptive Bitrate (ABR) and may override manual quality selections.',
  };

  if (restrictionFailed.length > 0) {
    youtubeDiag = {
      severity: 'warning',
      title: 'YouTube Player & Restrictions',
      summary: `${restrictionFailed.length} video(s) blocked by YouTube owner/privacy settings (error 100/101/150) — not caused by your internet connection.`,
    };
  } else if (config.preferredQuality !== 'auto') {
    youtubeDiag = {
      severity: 'ok',
      title: 'YouTube Player & Restrictions',
      summary: `Preferred quality set to ${config.preferredQuality}; YouTube's player honors requests opportunistically when supported.`,
    };
  }

  const recommendations: string[] = [];
  if (!sysResources.online) {
    recommendations.push('Reconnect to Wi-Fi or Ethernet. Your workspace slots and resume timestamps remain saved.');
  } else {
    if (congestionDetected) {
      recommendations.push(
        'Pause or unload inactive/offscreen players to free shared bandwidth for the videos you are actively watching.',
      );
      if (config.preferredQuality === 'auto' || config.preferredQuality === 'hd1080' || config.preferredQuality === 'hd720') {
        recommendations.push('Lower Preferred Playback Quality to 480p (large) or 360p (medium) where supported by YouTube.');
      }
    }
    if ((sysResources.heapPercent ?? 0) >= 75 || activePlayers.length > 9) {
      recommendations.push(
        'Reduce Maximum Active Player Limit or enable Auto-Unload Inactive Players to prevent browser tab memory exhaustion.',
      );
    }
    if (restrictionFailed.length > 0) {
      recommendations.push(
        'Videos showing YouTube embedding restrictions (codes 101/150/100) must be opened directly on YouTube or replaced.',
      );
    }
    if (recommendations.length === 0) {
      recommendations.push(
        'Playback and network conditions look healthy. Remember that other devices on your network share total bandwidth.',
      );
    }
  }

  return {
    stabilityStatus,
    stabilityLabel,
    capacityMbps,
    capacitySource,
    availableCapacityMbps,
    estimatedUsageMbps,
    usagePercentOfAvailable,
    activePlayersCount: activePlayers.length,
    playingPlayersCount: playingPlayers.length,
    bufferingPlayersCount: bufferingPlayers.length,
    stalledPlayersCount: stalledPlayers.length,
    failedPlayersCount: failedPlayers.length,
    restrictionFailedCount: restrictionFailed.length,
    totalBufferingIncidents,
    congestionDetected,
    congestionReasons,
    diagnostics: {
      network: networkDiag,
      memory: memoryDiag,
      youtube: youtubeDiag,
    },
    recommendations,
  };
}
