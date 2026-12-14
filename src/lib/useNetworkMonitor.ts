import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_NETWORK_CONFIG,
  evaluateNetworkAndPlaybackHealth,
  loadLastSpeedTest,
  loadNetworkConfig,
  loadNetworkHistory,
  measureQuickPing,
  runNetworkSpeedTest,
  saveNetworkConfig,
  saveNetworkHistory,
  type NetworkConfig,
  type NetworkHealthEvaluation,
  type NetworkHistorySample,
  type SpeedTestProgress,
  type SpeedTestResult,
} from './networkManager.ts';
import { useSystemResources, type SystemResourceSnapshot } from './resourceManager.ts';
import type { PlayerRuntimeState } from '../types/viewsync.ts';

export interface NetworkMonitorController {
  config: NetworkConfig;
  updateConfig: (patch: Partial<NetworkConfig>) => void;
  resetConfig: () => void;
  sysResources: SystemResourceSnapshot;
  speedTestResult: SpeedTestResult | null;
  speedTestProgress: SpeedTestProgress;
  speedTestError: string | null;
  isTesting: boolean;
  startSpeedTest: () => Promise<void>;
  cancelSpeedTest: () => void;
  latestPingMs: number | null;
  recentJitterMs: number | null;
  recentProbeLossPercent: number;
  connectionInterruptions: number;
  lastSampleAt: number | null;
  history: NetworkHistorySample[];
  clearHistory: () => void;
  health: NetworkHealthEvaluation;
  manualOverride: boolean;
  setManualOverride: (override: boolean) => void;
}

const IDLE_PROGRESS: SpeedTestProgress = {
  phase: 'idle',
  percent: 0,
  message: 'Ready to run network diagnostics.',
};

export function useNetworkMonitor(params: {
  runtimeStates: PlayerRuntimeState[];
  activePlayerLimit: number;
}): NetworkMonitorController {
  const { runtimeStates, activePlayerLimit } = params;
  const sysResources = useSystemResources();

  const [config, setConfig] = useState<NetworkConfig>(() => loadNetworkConfig());
  const [speedTestResult, setSpeedTestResult] = useState<SpeedTestResult | null>(() =>
    loadLastSpeedTest(),
  );
  const [speedTestProgress, setSpeedTestProgress] = useState<SpeedTestProgress>(IDLE_PROGRESS);
  const [speedTestError, setSpeedTestError] = useState<string | null>(null);
  const [history, setHistory] = useState<NetworkHistorySample[]>(() => loadNetworkHistory());

  const [latestPingMs, setLatestPingMs] = useState<number | null>(
    () => speedTestResult?.latencyMs ?? null,
  );
  const [recentJitterMs, setRecentJitterMs] = useState<number | null>(
    () => speedTestResult?.jitterMs ?? null,
  );
  const [recentProbeLossPercent, setRecentProbeLossPercent] = useState<number>(
    () => speedTestResult?.probeLossPercent ?? 0,
  );
  const [connectionInterruptions, setConnectionInterruptions] = useState(0);
  const [lastSampleAt, setLastSampleAt] = useState<number | null>(null);
  const [manualOverride, setManualOverride] = useState(false);

  const testAbortRef = useRef<AbortController | null>(null);
  const recentPingsRef = useRef<Array<{ ok: boolean; latencyMs: number | null }>>([]);
  const wasOnlineRef = useRef<boolean>(sysResources.online);

  const runtimeRef = useRef(runtimeStates);
  runtimeRef.current = runtimeStates;

  const limitRef = useRef(activePlayerLimit);
  limitRef.current = activePlayerLimit;

  const configRef = useRef(config);
  configRef.current = config;

  const speedTestRef = useRef(speedTestResult);
  speedTestRef.current = speedTestResult;

  const sysRef = useRef(sysResources);
  sysRef.current = sysResources;

  const interruptionsRef = useRef(connectionInterruptions);
  interruptionsRef.current = connectionInterruptions;

  const updateConfig = useCallback((patch: Partial<NetworkConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveNetworkConfig(next);
      return next;
    });
  }, []);

  const resetConfig = useCallback(() => {
    setConfig(DEFAULT_NETWORK_CONFIG);
    saveNetworkConfig(DEFAULT_NETWORK_CONFIG);
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    saveNetworkHistory([]);
  }, []);

  // Track browser online/offline interruptions
  useEffect(() => {
    if (wasOnlineRef.current && !sysResources.online) {
      setConnectionInterruptions((c) => c + 1);
    }
    wasOnlineRef.current = sysResources.online;
  }, [sysResources.online]);

  // Periodic lightweight background network monitoring & history recording
  useEffect(() => {
    let active = true;

    const sampleOnce = async () => {
      const probe = await measureQuickPing(3500);
      if (!active) return;

      const prevWindow = recentPingsRef.current;
      const lastWasOk = prevWindow.length > 0 ? prevWindow[prevWindow.length - 1].ok : true;
      if (lastWasOk && !probe.ok && sysRef.current.online) {
        setConnectionInterruptions((c) => c + 1);
      }

      const nextWindow = [...prevWindow.slice(-9), probe];
      recentPingsRef.current = nextWindow;

      const okRtts = nextWindow
        .filter((p) => p.ok && p.latencyMs !== null)
        .map((p) => p.latencyMs as number);
      const failedCount = nextWindow.filter((p) => !p.ok).length;
      const lossPct = Math.round((failedCount / nextWindow.length) * 1000) / 10;

      let jitter: number | null = null;
      if (okRtts.length >= 2) {
        let sum = 0;
        for (let i = 1; i < okRtts.length; i++) {
          sum += Math.abs(okRtts[i] - okRtts[i - 1]);
        }
        jitter = Math.round((sum / (okRtts.length - 1)) * 10) / 10;
      }

      const pingVal = probe.latencyMs;
      setLatestPingMs(pingVal);
      setRecentJitterMs(jitter);
      setRecentProbeLossPercent(lossPct);
      setLastSampleAt(Date.now());

      const evalNow = evaluateNetworkAndPlaybackHealth({
        sysResources: sysRef.current,
        lastSpeedTest: speedTestRef.current,
        latestPingMs: pingVal,
        recentProbeLossPercent: lossPct,
        recentJitterMs: jitter,
        connectionInterruptions: interruptionsRef.current,
        runtimeStates: runtimeRef.current,
        config: configRef.current,
        activePlayerLimit: limitRef.current,
      });

      const sample: NetworkHistorySample = {
        timestamp: Date.now(),
        latencyMs: pingVal,
        jitterMs: jitter,
        probeLossPercent: lossPct,
        capacityMbps: evalNow.capacityMbps,
        capacitySource: evalNow.capacitySource,
        estimatedUsageMbps: evalNow.estimatedUsageMbps,
        activePlayers: evalNow.activePlayersCount,
        bufferingPlayers: evalNow.bufferingPlayersCount,
        stalledPlayers: evalNow.stalledPlayersCount,
        stabilityStatus: evalNow.stabilityStatus,
      };

      setHistory((prev) => {
        const next = [...prev.slice(-59), sample];
        saveNetworkHistory(next);
        return next;
      });
    };

    sampleOnce();
    const intervalMs = Math.max(5, config.monitoringIntervalSec) * 1000;
    const timer = window.setInterval(sampleOnce, intervalMs);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [config.monitoringIntervalSec]);

  const startSpeedTest = useCallback(async () => {
    if (testAbortRef.current) {
      testAbortRef.current.abort();
    }
    const controller = new AbortController();
    testAbortRef.current = controller;
    setSpeedTestError(null);
    setSpeedTestProgress({
      phase: 'latency',
      percent: 5,
      message: 'Starting controlled network speed test...',
    });

    try {
      const result = await runNetworkSpeedTest(
        (prog) => setSpeedTestProgress(prog),
        controller.signal,
      );
      setSpeedTestResult(result);
      setLatestPingMs(result.latencyMs);
      setRecentJitterMs(result.jitterMs);
      setRecentProbeLossPercent(result.probeLossPercent);
      setLastSampleAt(result.timestamp);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setSpeedTestProgress({
          phase: 'cancelled',
          percent: 0,
          message: 'Network test cancelled.',
        });
      } else {
        const msg = err instanceof Error ? err.message : 'Network test failed.';
        setSpeedTestError(msg);
        setSpeedTestProgress({
          phase: 'error',
          percent: 0,
          message: msg,
        });
      }
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
      }
    }
  }, []);

  const cancelSpeedTest = useCallback(() => {
    testAbortRef.current?.abort();
  }, []);

  useEffect(() => {
    return () => {
      testAbortRef.current?.abort();
    };
  }, []);

  const health = useMemo(
    () =>
      evaluateNetworkAndPlaybackHealth({
        sysResources,
        lastSpeedTest: speedTestResult,
        latestPingMs,
        recentProbeLossPercent,
        recentJitterMs,
        connectionInterruptions,
        runtimeStates,
        config,
        activePlayerLimit,
      }),
    [
      sysResources,
      speedTestResult,
      latestPingMs,
      recentProbeLossPercent,
      recentJitterMs,
      connectionInterruptions,
      runtimeStates,
      config,
      activePlayerLimit,
    ],
  );

  const isTesting =
    speedTestProgress.phase === 'latency' ||
    speedTestProgress.phase === 'download' ||
    speedTestProgress.phase === 'upload';

  return {
    config,
    updateConfig,
    resetConfig,
    sysResources,
    speedTestResult,
    speedTestProgress,
    speedTestError,
    isTesting,
    startSpeedTest,
    cancelSpeedTest,
    latestPingMs,
    recentJitterMs,
    recentProbeLossPercent,
    connectionInterruptions,
    lastSampleAt,
    history,
    clearHistory,
    health,
    manualOverride,
    setManualOverride,
  };
}
