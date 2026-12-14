import { useCallback, useEffect, useRef, useState } from 'react';
import RFB from '@novnc/novnc';
import {
  Activity,
  Cloud,
  Cpu,
  Eye,
  Globe,
  Maximize,
  Minimize,
  MonitorPlay,
  MousePointerClick,
  Plus,
  PowerOff,
  RefreshCw,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type {
  CloudMachineMetricsBundle,
  CloudMachineRecord,
  CloudProviderPublic,
  CloudSessionRecord,
  CloudUserSettings,
} from '../types/viewsync.ts';
import {
  buildDesktopWsUrl,
  fetchCloudMachineDetails,
  formatBytesCompact,
  formatDurationCompact,
  formatMiB,
  launchRemoteDesktopSession,
  navigateRemoteDesktopSession,
  reconnectRemoteDesktopSession,
  terminateRemoteDesktopSession,
} from '../lib/cloudApi.ts';

interface RemoteDesktopPageProps {
  provider: CloudProviderPublic | null;
  machines: CloudMachineRecord[];
  sessions: CloudSessionRecord[];
  settings: CloudUserSettings;
  preselectedMachineId: string | null;
  autoLaunchNonce?: number;
  activeSession: CloudSessionRecord | null;
  onActiveSessionChange: (session: CloudSessionRecord | null) => void;
  onRefreshCloud: () => Promise<void>;
  onOpenCloudManager: () => void;
  onOpenCreateMachine?: () => void;
  onOpenSettings: () => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function RemoteDesktopPage({
  provider,
  machines,
  sessions,
  settings,
  preselectedMachineId,
  autoLaunchNonce = 0,
  activeSession,
  onActiveSessionChange,
  onRefreshCloud,
  onOpenCloudManager,
  onOpenCreateMachine,
  onOpenSettings,
  onNotify,
}: RemoteDesktopPageProps) {
  const desktopContainerRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const rfbRef = useRef<RFB | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const lastAutoLaunchNonceRef = useRef(0);

  const [selectedMachineId, setSelectedMachineId] = useState<string>(
    preselectedMachineId || activeSession?.machineId || machines[0]?.externalId || '',
  );
  const [targetUrl, setTargetUrl] = useState(
    activeSession?.startUrl || 'https://www.youtube.com',
  );
  const [viewOnly, setViewOnly] = useState(false);
  const [stopOnClose, setStopOnClose] = useState(settings.autoStopOnSessionClose);
  const [connState, setConnState] = useState<
    'idle' | 'starting' | 'connected' | 'reconnecting' | 'disconnected' | 'error'
  >('idle');
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [desktopName, setDesktopName] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [metrics, setMetrics] = useState<CloudMachineMetricsBundle | null>(null);
  const [tick, setTick] = useState(0);
  const [navBusy, setNavBusy] = useState(false);
  const [terminating, setTerminating] = useState(false);

  useEffect(() => {
    if (preselectedMachineId) {
      setSelectedMachineId(preselectedMachineId);
    } else if (!selectedMachineId && machines[0]?.externalId) {
      setSelectedMachineId(machines[0].externalId);
    }
  }, [preselectedMachineId, machines, selectedMachineId]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((t) => t + 1), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const destroyRfb = useCallback(() => {
    intentionalCloseRef.current = true;
    if (rfbRef.current) {
      try {
        rfbRef.current.disconnect();
      } catch {
        // ignore cleanup disconnect
      }
      rfbRef.current = null;
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen((prev) => prev);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
      destroyRfb();
    };
  }, [destroyRfb, isFullscreen]);

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next) {
        if (desktopContainerRef.current?.requestFullscreen && !document.fullscreenElement) {
          await desktopContainerRef.current.requestFullscreen();
        }
      } else if (document.fullscreenElement && document.exitFullscreen) {
        await document.exitFullscreen();
      }
    } catch {
      // In-app fixed fullscreen overlay remains active when browser fullscreen is blocked in iframes
    }
  }, [isFullscreen]);

  const attachRfb = useCallback(
    (wsTicket: string, isViewOnly: boolean, sessionObj: CloudSessionRecord) => {
      const container = viewportRef.current;
      if (!container) return;

      destroyRfb();
      intentionalCloseRef.current = false;
      container.innerHTML = '';

      const wsUrl = buildDesktopWsUrl(wsTicket);
      const rfb = new RFB(container, wsUrl, { shared: true });
      rfb.viewOnly = isViewOnly;
      rfb.scaleViewport = true;
      rfb.resizeSession = true;
      rfb.focusOnClick = true;
      rfb.qualityLevel = 6;
      rfb.compressionLevel = 2;
      rfb.background = '#050914';

      rfb.addEventListener('connect', () => {
        reconnectAttemptRef.current = 0;
        setConnState('connected');
        setStatusNote(null);
      });

      rfb.addEventListener('desktopname', (ev) => {
        if (ev.detail?.name) setDesktopName(ev.detail.name);
      });

      rfb.addEventListener('securityfailure', (ev) => {
        setConnState('error');
        setStatusNote(`Desktop authentication failed (${ev.detail?.reason || ev.detail?.status}).`);
      });

      rfb.addEventListener('disconnect', (ev) => {
        rfbRef.current = null;
        if (intentionalCloseRef.current) {
          setConnState('disconnected');
          return;
        }
        if (!ev.detail?.clean && reconnectAttemptRef.current < 2) {
          reconnectAttemptRef.current += 1;
          setConnState('reconnecting');
          setStatusNote(
            `Temporary network interruption detected. Reconnecting (${reconnectAttemptRef.current}/2)...`,
          );
          window.setTimeout(async () => {
            try {
              const res = await reconnectRemoteDesktopSession(sessionObj.id, {
                viewOnly: isViewOnly,
              });
              onActiveSessionChange(res.session);
              attachRfb(res.wsTicket, isViewOnly, res.session);
            } catch (err) {
              setConnState('disconnected');
              setStatusNote(
                err instanceof Error ? err.message : 'Auto-reconnect failed. Click Reconnect.',
              );
            }
          }, 1800);
        } else {
          setConnState('disconnected');
          setStatusNote('Remote desktop connection closed. Click Reconnect to resume.');
        }
      });

      rfbRef.current = rfb;
    },
    [destroyRfb, onActiveSessionChange],
  );

  // Sync live viewOnly property immediately on mounted RFB instance
  useEffect(() => {
    if (rfbRef.current) {
      rfbRef.current.viewOnly = viewOnly;
    }
  }, [viewOnly]);

  // Poll remote cloud machine CPU/RAM/Network telemetry while connected (explicitly separate from local PC)
  useEffect(() => {
    if (!activeSession || connState !== 'connected') return;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetchCloudMachineDetails(activeSession.machineId);
        if (active && res.metrics) setMetrics(res.metrics);
      } catch {
        // non-blocking telemetry
      }
    };
    poll();
    const id = window.setInterval(poll, 10_000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [activeSession, connState]);

  const startMachineSession = useCallback(
    async (machineIdOverride?: string) => {
      const targetMachine = machineIdOverride || selectedMachineId;
      if (!targetMachine || connState === 'starting') return;
      setConnState('starting');
      setStatusNote('Starting cloud desktop and launching Chromium...');
      try {
        const res = await launchRemoteDesktopSession({
          machineId: targetMachine,
          targetUrl: targetUrl.trim() || undefined,
          viewOnly,
          stopOnClose,
        });
        onActiveSessionChange(res.session);
        if (res.notice) setStatusNote(res.notice);
        attachRfb(res.wsTicket, viewOnly, res.session);
        await onRefreshCloud();
      } catch (err) {
        setConnState('error');
        const msg = err instanceof Error ? err.message : 'Failed to start remote desktop.';
        setStatusNote(msg);
        onNotify('error', msg);
      }
    },
    [
      selectedMachineId,
      connState,
      targetUrl,
      viewOnly,
      stopOnClose,
      onActiveSessionChange,
      attachRfb,
      onRefreshCloud,
      onNotify,
    ],
  );

  const handleStartSession = () => startMachineSession();

  const handleManualReconnect = useCallback(async () => {
    if (!activeSession) {
      await startMachineSession();
      return;
    }
    setConnState('reconnecting');
    setStatusNote('Requesting fresh authenticated desktop channel...');
    try {
      const res = await reconnectRemoteDesktopSession(activeSession.id, {
        viewOnly,
      });
      onActiveSessionChange(res.session);
      attachRfb(res.wsTicket, viewOnly, res.session);
      await onRefreshCloud();
    } catch (err) {
      setConnState('error');
      const msg = err instanceof Error ? err.message : 'Reconnect failed.';
      setStatusNote(msg);
      onNotify('error', msg);
    }
  }, [activeSession, startMachineSession, viewOnly, onActiveSessionChange, attachRfb, onRefreshCloud, onNotify]);

  // Auto-start or reconnect desktop when user explicitly clicks "Open Remote Browser" from Dashboard/Settings/Cloud Manager
  useEffect(() => {
    if (!autoLaunchNonce || autoLaunchNonce === lastAutoLaunchNonceRef.current) return;
    if (!provider || provider.status !== 'connected') return;
    const targetId = preselectedMachineId || selectedMachineId || machines[0]?.externalId;
    if (!targetId) return;

    lastAutoLaunchNonceRef.current = autoLaunchNonce;
    setSelectedMachineId(targetId);

    const existingOpen = sessions.find(
      (s) => s.machineId === targetId && s.connectionStatus !== 'closed',
    );
    if (activeSession?.machineId === targetId && connState === 'connected' && rfbRef.current) {
      return;
    }
    if (existingOpen) {
      setConnState('reconnecting');
      setStatusNote('Connecting to active remote Chromium desktop...');
      reconnectRemoteDesktopSession(existingOpen.id, { viewOnly })
        .then((res) => {
          onActiveSessionChange(res.session);
          attachRfb(res.wsTicket, viewOnly, res.session);
          return onRefreshCloud();
        })
        .catch(() => startMachineSession(targetId));
    } else {
      void startMachineSession(targetId);
    }
  }, [
    autoLaunchNonce,
    provider,
    preselectedMachineId,
    selectedMachineId,
    machines,
    sessions,
    activeSession,
    connState,
    viewOnly,
    onActiveSessionChange,
    attachRfb,
    onRefreshCloud,
    startMachineSession,
  ]);

  const handleNavigateUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || !targetUrl.trim() || navBusy) return;
    setNavBusy(true);
    try {
      const res = await navigateRemoteDesktopSession(activeSession.id, targetUrl.trim());
      onActiveSessionChange(res.session);
      if (res.notice) setStatusNote(res.notice);
      onNotify('success', 'Opened URL in remote Chromium browser.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to open URL in remote Chromium.');
    } finally {
      setNavBusy(false);
    }
  };

  const handleCloseSession = async () => {
    if (terminating) return;
    setTerminating(true);
    destroyRfb();
    try {
      let warningMsg: string | undefined;
      if (activeSession) {
        const res = await terminateRemoteDesktopSession(activeSession.id, {
          stopMachine: stopOnClose,
        });
        warningMsg = res.warning;
      }
      onActiveSessionChange(null);
      setConnState('idle');
      if (warningMsg) {
        setStatusNote(warningMsg);
        onNotify('error', warningMsg);
      } else {
        setStatusNote(
          stopOnClose
            ? 'Remote desktop closed and cloud machine stopped to prevent idle charges.'
            : 'Remote desktop session closed.',
        );
      }
      await onRefreshCloud();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to close remote session.');
    } finally {
      setTerminating(false);
    }
  };

  if (!provider || provider.status === 'disconnected') {
    return (
      <div className="max-w-3xl bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-6 space-y-3">
        <div className="flex items-center gap-2.5 text-white font-semibold text-base">
          <Cloud className="w-5 h-5 text-cyan-400" />
          Remote Cloud Browser Desktop
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Connect your InstaBox API key in Settings first to launch private remote Chromium desktop
          sessions inside ViewSync.
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
        >
          Configure InstaBox in Settings
        </button>
      </div>
    );
  }

  const selectedMachine = machines.find((m) => m.externalId === (activeSession?.machineId || selectedMachineId));
  const liveMetric = metrics?.latest || selectedMachine?.lastMetrics?.latest;
  const openSessions = sessions.filter((s) => s.connectionStatus !== 'closed');

  void tick;
  const elapsedHours = activeSession
    ? Math.max(0, (Date.now() - new Date(activeSession.startedAt).getTime()) / 3_600_000)
    : 0;
  const liveEstCost = activeSession ? elapsedHours * activeSession.hourlyCostUsd : 0;

  return (
    <div
      ref={desktopContainerRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-[#050914] p-2.5 sm:p-3 flex flex-col gap-2.5 overflow-hidden'
          : 'space-y-4 min-w-0'
      }
    >
      {/* Session & Browser Controls Bar */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <MonitorPlay className="w-4 h-4 text-cyan-400" />
            <div>
              <h1 className="text-sm font-bold text-white leading-tight">
                Private Remote Chromium Desktop
              </h1>
              <p className="text-[11px] text-slate-400 leading-tight">
                Authenticated WebSocket proxy stream — zero public URLs or browser-exposed keys
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-lg border ${
                connState === 'connected'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : connState === 'reconnecting' || connState === 'starting'
                    ? 'bg-cyan-500/10 border-cyan-500/30 text-cyan-300'
                    : connState === 'error'
                      ? 'bg-red-500/10 border-red-500/30 text-red-300'
                      : 'bg-[#070D1D] border-[#1E2E52] text-slate-400'
              }`}
            >
              {connState === 'connected' ? (
                <Wifi className="w-3.5 h-3.5" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              {connState === 'connected'
                ? `Connected${desktopName ? ` · ${desktopName}` : ''}`
                : connState === 'starting'
                  ? 'Starting Desktop...'
                  : connState === 'reconnecting'
                    ? 'Reconnecting...'
                    : connState === 'error'
                      ? 'Connection Error'
                      : 'Not Streaming'}
            </span>

            <button
              type="button"
              onClick={() => setViewOnly((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border text-xs inline-flex items-center gap-1.5 ${
                viewOnly
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#070D1D] border-[#1E2E52] text-slate-200'
              }`}
              title="Toggle interactive mouse/keyboard vs view-only"
            >
              {viewOnly ? <Eye className="w-3.5 h-3.5" /> : <MousePointerClick className="w-3.5 h-3.5" />}
              {viewOnly ? 'View Only' : 'Interactive'}
            </button>

            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 ${
                isFullscreen
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
                  : 'bg-[#070D1D] hover:bg-[#132040] border-[#1E2E52] text-slate-200'
              }`}
              title={isFullscreen ? 'Exit Full Screen mode' : 'Expand desktop to Full Screen mode'}
            >
              {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
              <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
            </button>
          </div>
        </div>

        {/* Machine selector, Target URL & Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedMachineId}
            onChange={(e) => setSelectedMachineId(e.target.value)}
            disabled={connState === 'connected' || connState === 'starting'}
            className="h-9 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white min-w-[200px]"
          >
            {machines.length === 0 ? (
              <option value="">No machines — create one in Cloud Manager</option>
            ) : (
              machines.map((m) => (
                <option key={m.externalId} value={m.externalId}>
                  {m.name} ({m.state} · {m.vcpus} vCPU / {formatMiB(m.memMiB)})
                </option>
              ))
            )}
          </select>

          <form onSubmit={handleNavigateUrl} className="flex-1 min-w-[240px] flex gap-1.5">
            <div className="relative flex-1">
              <Globe className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                placeholder="https://www.youtube.com"
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-white"
              />
            </div>
            {connState === 'connected' && activeSession && (
              <button
                type="submit"
                disabled={navBusy}
                className="h-9 px-3 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-cyan-300 shrink-0"
              >
                {navBusy ? 'Opening...' : 'Open in Chromium'}
              </button>
            )}
          </form>

          {connState !== 'connected' ? (
            <button
              type="button"
              onClick={activeSession ? handleManualReconnect : handleStartSession}
              disabled={!selectedMachineId || connState === 'starting'}
              className="h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <MonitorPlay className="w-3.5 h-3.5" />
              {connState === 'starting'
                ? 'Starting Desktop...'
                : activeSession
                  ? 'Reconnect Desktop'
                  : 'Start Remote Desktop'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleManualReconnect}
              className="h-9 px-3 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reconnect
            </button>
          )}

          {(activeSession || connState === 'connected') && (
            <button
              type="button"
              onClick={handleCloseSession}
              disabled={terminating}
              className="h-9 px-3.5 rounded-xl bg-red-600/90 hover:bg-red-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {stopOnClose ? <PowerOff className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
              {terminating ? 'Closing...' : stopOnClose ? 'Close & Stop VM' : 'Close Session'}
            </button>
          )}
        </div>

        {/* Remote Cloud Resource Strip + Stop-on-close Option */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#162340] text-[11px]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-slate-300">
            <span className="text-cyan-300 font-semibold font-sans">Cloud VM Resources:</span>
            <span className="inline-flex items-center gap-1">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              {liveMetric
                ? `CPU ${liveMetric.cpuUsedPct.toFixed(1)}% (${selectedMachine?.vcpus || liveMetric.cpuCount} vCPU)`
                : selectedMachine
                  ? `${selectedMachine.vcpus} vCPU`
                  : '—'}
            </span>
            <span>
              Cloud RAM:{' '}
              {liveMetric && liveMetric.memTotal > 0
                ? `${formatBytesCompact(liveMetric.memUsed)} / ${formatBytesCompact(liveMetric.memTotal)}`
                : selectedMachine
                  ? formatMiB(selectedMachine.memMiB)
                  : '—'}
            </span>
            {liveMetric && (
              <span>
                Net: ↓{formatBytesCompact(liveMetric.netInBytesPerSec || 0)}/s
              </span>
            )}
            {activeSession && (
              <span className="inline-flex items-center gap-1 text-emerald-300">
                <Activity className="w-3.5 h-3.5" />
                {formatDurationCompact(activeSession.startedAt)} · Est. ${liveEstCost.toFixed(4)}
              </span>
            )}
          </div>

          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={stopOnClose}
              onChange={(e) => setStopOnClose(e.target.checked)}
              className="rounded border-slate-600 bg-[#070D1D] text-blue-600"
            />
            Stop cloud machine when ending session
          </label>
        </div>

        {statusNote && (
          <div className="px-3 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-cyan-200">
            {statusNote}
          </div>
        )}
      </div>

      {/* Private Authenticated Remote Desktop Canvas */}
      <div
        className={`relative bg-[#050914] border border-[#1B2A4A] rounded-2xl overflow-hidden ${
          isFullscreen ? 'flex-1 min-h-0' : 'h-[68vh] min-h-[480px]'
        }`}
      >
        <div ref={viewportRef} className="w-full h-full" />

        {connState === 'connected' && (
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="absolute bottom-3 right-3 z-10 h-8 px-3 rounded-lg bg-[#0B1328]/90 hover:bg-[#132040] border border-[#23355E] text-xs font-medium text-slate-100 inline-flex items-center gap-1.5 shadow-lg"
            title={isFullscreen ? 'Exit Full Screen' : 'Toggle Full Screen'}
          >
            {isFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
            <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        )}

        {connState !== 'connected' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#050914]/90 pointer-events-none">
            <MonitorPlay className="w-10 h-10 text-cyan-400/80 mb-3" />
            <div className="text-sm font-semibold text-white">
              {machines.length === 0
                ? 'No Cloud Browser Machines Available'
                : connState === 'starting'
                  ? 'Preparing Linux Desktop & Chromium...'
                  : 'Remote Desktop Ready to Connect'}
            </div>
            <p className="text-xs text-slate-400 max-w-md mt-1.5">
              {machines.length === 0
                ? 'Create an InstaBox cloud machine in Cloud Manager first, then click Remote Browser.'
                : 'Click "Start Remote Desktop" to establish a private authenticated RFB desktop stream to Chromium.'}
            </p>
            {machines.length === 0 && (
              <div className="pointer-events-auto mt-4 flex flex-wrap items-center justify-center gap-2">
                {onOpenCreateMachine && (
                  <button
                    type="button"
                    onClick={onOpenCreateMachine}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Create Cloud Browser Machine
                  </button>
                )}
                <button
                  type="button"
                  onClick={onOpenCloudManager}
                  className="px-4 py-2 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-slate-200 text-xs font-semibold"
                >
                  Open Cloud Manager
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Reconnect Bar for Other Open Sessions */}
      {openSessions.length > 0 && !isFullscreen && (
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-3 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400">Open Cloud Sessions:</span>
          {openSessions.slice(0, 5).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={async () => {
                setSelectedMachineId(s.machineId);
                onActiveSessionChange(s);
                setConnState('reconnecting');
                try {
                  const res = await reconnectRemoteDesktopSession(s.id, { viewOnly });
                  onActiveSessionChange(res.session);
                  attachRfb(res.wsTicket, viewOnly, res.session);
                } catch (err) {
                  setConnState('error');
                  onNotify('error', err instanceof Error ? err.message : 'Unable to switch session.');
                }
              }}
              className={`px-2.5 py-1 rounded-lg border font-mono text-[11px] ${
                activeSession?.id === s.id
                  ? 'bg-blue-600/20 border-blue-500/40 text-blue-300'
                  : 'bg-[#070D1D] border-[#1E2E52] text-slate-300 hover:text-white'
              }`}
            >
              {s.machineName} ({s.connectionStatus})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
