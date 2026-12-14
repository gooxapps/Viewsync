import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Maximize2,
  Minimize2,
  MoreVertical,
  Pause,
  Play,
  Power,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  formatSeconds,
  formatYouTubeQualityLabel,
  loadYouTubeIFrameApi,
  YTPlayerState,
  type YTPlayer,
} from '../lib/youtubePlayerApi.ts';
import type {
  PlayerErrorCategory,
  PlayerRuntimeState,
  PlayerRuntimeStatus,
  WorkspaceSlot,
} from '../types/viewsync.ts';

interface YouTubePlayerCardProps {
  slot: WorkspaceSlot;
  index: number;
  totalSlots: number;
  shouldMountPlayer: boolean;
  lazyInitEnabled: boolean;
  staggerDelayMs: number;
  unloadedReason?: string;
  isMaximized: boolean;
  globalSpeed: number;
  preferredQuality: string;
  autoplayOnReady: boolean;
  onRegisterHandle: (slotId: string, player: YTPlayer | null) => void;
  onRuntimeChange: (state: PlayerRuntimeState) => void;
  onVisibilityChange?: (slotId: string, visible: boolean) => void;
  onUpdateSlot: (slotId: string, patch: Partial<WorkspaceSlot>) => void;
  onRemoveSlot: (slotId: string) => void;
  onMoveSlot: (slotId: string, direction: 'left' | 'right') => void;
  onToggleMaximize: (slotId: string) => void;
  onManualActivate: (slotId: string) => void;
  onRecordPlay?: (slot: WorkspaceSlot) => void;
}

function getYouTubeErrorDetails(code: number): {
  message: string;
  category: PlayerErrorCategory;
} {
  switch (code) {
    case 2:
      return {
        message: 'Invalid YouTube video ID or player parameters.',
        category: 'player',
      };
    case 5:
      return {
        message: 'HTML5 player error occurred for this video.',
        category: 'player',
      };
    case 100:
      return {
        message: 'Video not found (removed or set to private by uploader).',
        category: 'youtube_restriction',
      };
    case 101:
    case 150:
      return {
        message: 'Playback blocked: the video owner disabled external embedding.',
        category: 'youtube_restriction',
      };
    default:
      return {
        message: `YouTube player error (code ${code}).`,
        category: 'unknown',
      };
  }
}

export function YouTubePlayerCard({
  slot,
  index,
  totalSlots,
  shouldMountPlayer,
  lazyInitEnabled,
  staggerDelayMs,
  unloadedReason,
  isMaximized,
  globalSpeed,
  preferredQuality,
  autoplayOnReady,
  onRegisterHandle,
  onRuntimeChange,
  onVisibilityChange,
  onUpdateSlot,
  onRemoveSlot,
  onMoveSlot,
  onToggleMaximize,
  onManualActivate,
  onRecordPlay,
}: YouTubePlayerCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const recordedPlayRef = useRef(false);
  const hasBeenReadyRef = useRef(false);
  const lastKnownTimeRef = useRef(slot.resumeAt || 0);
  const bufferingStartRef = useRef<number | null>(null);

  const [hasEnteredViewport, setHasEnteredViewport] = useState(!lazyInitEnabled);
  const [status, setStatus] = useState<PlayerRuntimeStatus>(
    unloadedReason ? 'unloaded' : shouldMountPlayer && !lazyInitEnabled ? 'loading' : 'deferred',
  );
  const [errorMessage, setErrorMessage] = useState<string | undefined>(undefined);
  const [errorCode, setErrorCode] = useState<number | undefined>(undefined);
  const [errorCategory, setErrorCategory] = useState<PlayerErrorCategory | undefined>(undefined);
  const [currentTime, setCurrentTime] = useState(slot.resumeAt || 0);
  const [duration, setDuration] = useState(0);
  const [playbackQuality, setPlaybackQuality] = useState<string>('unknown');
  const [availableQualities, setAvailableQualities] = useState<string[]>([]);
  const [loadedFraction, setLoadedFraction] = useState<number>(0);
  const [bufferingCount, setBufferingCount] = useState(0);
  const [bufferingDurationMs, setBufferingDurationMs] = useState(0);
  const [stalled, setStalled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const qualityEnforceCountRef = useRef(0);

  const effectivePreferredQuality = slot.preferredQuality || preferredQuality || 'tiny';
  const qualityPrefRef = useRef(effectivePreferredQuality);
  qualityPrefRef.current = effectivePreferredQuality;

  const autoplayRef = useRef(slot.autoplay ?? autoplayOnReady);
  autoplayRef.current = slot.autoplay ?? autoplayOnReady;

  const resumeAtRef = useRef(slot.resumeAt || 0);
  resumeAtRef.current = slot.resumeAt || 0;

  const speedRef = useRef(slot.speed || globalSpeed);
  speedRef.current = slot.speed || globalSpeed;

  const volumeRef = useRef(slot.volume);
  volumeRef.current = slot.volume;

  const mutedRef = useRef(slot.muted);
  mutedRef.current = slot.muted;

  const onRuntimeRef = useRef(onRuntimeChange);
  onRuntimeRef.current = onRuntimeChange;

  const onVisibilityRef = useRef(onVisibilityChange);
  onVisibilityRef.current = onVisibilityChange;

  const onUpdateSlotRef = useRef(onUpdateSlot);
  onUpdateSlotRef.current = onUpdateSlot;

  const onRecordPlayRef = useRef(onRecordPlay);
  onRecordPlayRef.current = onRecordPlay;

  // Lazy Initialization & Viewport Visibility Observer
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setHasEnteredViewport(true);
      onVisibilityRef.current?.(slot.slotId, true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        const visible = entry.isIntersecting;
        onVisibilityRef.current?.(slot.slotId, visible);
        if (visible) {
          setHasEnteredViewport(true);
        }
      },
      { rootMargin: '220px 0px', threshold: 0.01 },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [slot.slotId]);

  useEffect(() => {
    if (!lazyInitEnabled) {
      setHasEnteredViewport(true);
    }
  }, [lazyInitEnabled]);

  useEffect(() => {
    onRuntimeRef.current({
      slotId: slot.slotId,
      status,
      currentTime,
      duration,
      muted: slot.muted,
      errorMessage,
      errorCode,
      errorCategory,
      playbackQuality: playbackQuality !== 'unknown' ? playbackQuality : undefined,
      availableQualities,
      selectedQuality: effectivePreferredQuality,
      loadedFraction,
      bufferingCount,
      bufferingDurationMs,
      stalled,
    });
  }, [
    slot.slotId,
    status,
    currentTime,
    duration,
    slot.muted,
    errorMessage,
    errorCode,
    errorCategory,
    playbackQuality,
    availableQualities,
    effectivePreferredQuality,
    loadedFraction,
    bufferingCount,
    bufferingDurationMs,
    stalled,
  ]);

  const effectiveMount = shouldMountPlayer && (!lazyInitEnabled || hasEnteredViewport);

  useEffect(() => {
    if (!effectiveMount) {
      if (playerRef.current) {
        try {
          const cur = playerRef.current.getCurrentTime();
          if (Number.isFinite(cur) && cur > 1) {
            lastKnownTimeRef.current = Math.floor(cur);
            onUpdateSlotRef.current(slot.slotId, { resumeAt: Math.floor(cur) });
          }
        } catch {
          // ignore
        }
        try {
          playerRef.current.destroy();
        } catch {
          // ignore destroy errors
        }
        playerRef.current = null;
        onRegisterHandle(slot.slotId, null);
      }
      setStatus(unloadedReason ? 'unloaded' : 'deferred');
      setErrorMessage(undefined);
      setErrorCode(undefined);
      setErrorCategory(undefined);
      setStalled(false);
      bufferingStartRef.current = null;
      hasBeenReadyRef.current = false;
      return;
    }

    let cancelled = false;
    let staggerTimer: number | null = null;
    setStatus('loading');
    setErrorMessage(undefined);
    setErrorCode(undefined);
    setErrorCategory(undefined);
    setStalled(false);
    hasBeenReadyRef.current = false;

    const applyQualityPreference = (p: YTPlayer, target: string) => {
      if (!target || target === 'auto') return;
      try {
        const levels = p.getAvailableQualityLevels?.();
        let resolved = target;
        if (Array.isArray(levels) && levels.length > 0 && !levels.includes(target)) {
          if (target === 'tiny') {
            resolved = levels[levels.length - 1];
          }
        }
        p.setPlaybackQuality?.(resolved);
      } catch {
        // ignore unsupported quality setters
      }
    };

    const readQualityInfo = (p: YTPlayer) => {
      try {
        const curQ = p.getPlaybackQuality?.();
        if (curQ) setPlaybackQuality(curQ);
        const levels = p.getAvailableQualityLevels?.();
        if (Array.isArray(levels) && levels.length > 0) {
          setAvailableQualities(levels);
        }
        const frac = p.getVideoLoadedFraction?.();
        if (typeof frac === 'number' && Number.isFinite(frac)) {
          setLoadedFraction(Math.max(0, Math.min(1, frac)));
        }
      } catch {
        // ignore unsupported quality getters
      }
    };

    qualityEnforceCountRef.current = 0;

    const initPlayer = () => {
      loadYouTubeIFrameApi()
        .then((YT) => {
          if (cancelled || !containerRef.current) return;
          const mountEl = document.createElement('div');
          mountEl.className = 'w-full h-full';
          containerRef.current.innerHTML = '';
          containerRef.current.appendChild(mountEl);

          const player = new YT.Player(mountEl, {
            videoId: slot.youtubeId,
            width: '100%',
            height: '100%',
            playerVars: {
              autoplay: autoplayRef.current ? 1 : 0,
              controls: 1,
              enablejsapi: 1,
              modestbranding: 1,
              rel: 0,
              playsinline: 1,
              origin: window.location.origin,
              ...(qualityPrefRef.current && qualityPrefRef.current !== 'auto'
                ? { vq: qualityPrefRef.current }
                : {}),
            },
            events: {
              onReady: (ev) => {
                if (cancelled) return;
                const p = ev.target;
                playerRef.current = p;
                hasBeenReadyRef.current = true;
                onRegisterHandle(slot.slotId, p);
                try {
                  p.setVolume(volumeRef.current);
                  if (mutedRef.current) p.mute();
                  else p.unMute();
                  p.setPlaybackRate(speedRef.current);
                  applyQualityPreference(p, qualityPrefRef.current);
                  const dur = p.getDuration();
                  if (Number.isFinite(dur) && dur > 0) setDuration(dur);
                  if (resumeAtRef.current > 1) {
                    p.seekTo(resumeAtRef.current, true);
                  }
                  readQualityInfo(p);
                } catch {
                  // ignore initial getter errors
                }
                setStatus('ready');
                if (autoplayRef.current) {
                  try {
                    p.playVideo();
                  } catch {
                    // autoplay may require interaction
                  }
                }
              },
              onStateChange: (ev) => {
                if (cancelled) return;
                const stateCode = ev.data;
                if (
                  stateCode === YTPlayerState.PLAYING ||
                  stateCode === YTPlayerState.BUFFERING ||
                  stateCode === YTPlayerState.CUED
                ) {
                  applyQualityPreference(ev.target, qualityPrefRef.current);
                }
                readQualityInfo(ev.target);

                if (stateCode === YTPlayerState.PLAYING) {
                  if (bufferingStartRef.current !== null) {
                    const delta = Date.now() - bufferingStartRef.current;
                    setBufferingDurationMs((prev) => prev + delta);
                    bufferingStartRef.current = null;
                  }
                  setStalled(false);
                  setStatus('playing');
                  if (!recordedPlayRef.current && onRecordPlayRef.current) {
                    recordedPlayRef.current = true;
                    onRecordPlayRef.current(slot);
                  }
                } else if (stateCode === YTPlayerState.PAUSED) {
                  if (bufferingStartRef.current !== null) {
                    const delta = Date.now() - bufferingStartRef.current;
                    setBufferingDurationMs((prev) => prev + delta);
                    bufferingStartRef.current = null;
                  }
                  setStalled(false);
                  setStatus('paused');
                } else if (stateCode === YTPlayerState.BUFFERING) {
                  if (hasBeenReadyRef.current) {
                    if (bufferingStartRef.current === null) {
                      bufferingStartRef.current = Date.now();
                      setBufferingCount((prev) => prev + 1);
                    }
                    setStatus('buffering');
                  } else {
                    setStatus('loading');
                  }
                } else if (stateCode === YTPlayerState.ENDED) {
                  bufferingStartRef.current = null;
                  setStalled(false);
                  setStatus('paused');
                } else if (stateCode === YTPlayerState.CUED) {
                  bufferingStartRef.current = null;
                  setStalled(false);
                  setStatus('ready');
                }
              },
              onPlaybackQualityChange: (ev) => {
                if (cancelled) return;
                if (
                  ev.data &&
                  qualityPrefRef.current === 'tiny' &&
                  ev.data !== 'tiny' &&
                  qualityEnforceCountRef.current < 3
                ) {
                  qualityEnforceCountRef.current += 1;
                  applyQualityPreference(ev.target, 'tiny');
                }
                if (ev.data) {
                  setPlaybackQuality(ev.data);
                }
                readQualityInfo(ev.target);
              },
              onError: (ev) => {
                if (cancelled) return;
                bufferingStartRef.current = null;
                setStalled(false);
                const details = getYouTubeErrorDetails(ev.data);
                setStatus('error');
                setErrorCode(ev.data);
                setErrorCategory(details.category);
                setErrorMessage(details.message);
              },
            },
          });
          playerRef.current = player;
        })
        .catch((err) => {
          if (cancelled) return;
          setStatus('error');
          setErrorCategory('network');
          setErrorMessage(err instanceof Error ? err.message : 'Unable to load YouTube Player API.');
        });
    };

    if (staggerDelayMs > 0) {
      staggerTimer = window.setTimeout(initPlayer, staggerDelayMs);
    } else {
      initPlayer();
    }

    return () => {
      cancelled = true;
      if (staggerTimer !== null) {
        window.clearTimeout(staggerTimer);
      }
      onRegisterHandle(slot.slotId, null);
      if (playerRef.current) {
        try {
          const cur = playerRef.current.getCurrentTime();
          if (Number.isFinite(cur) && cur > 1) {
            lastKnownTimeRef.current = Math.floor(cur);
          }
        } catch {
          // ignore
        }
        try {
          playerRef.current.destroy();
        } catch {
          // ignore destroy errors
        }
        playerRef.current = null;
      }
    };
  }, [effectiveMount, slot.youtubeId, slot.slotId, staggerDelayMs, unloadedReason, onRegisterHandle]);

  // Sync mute/volume/speed updates to mounted player
  useEffect(() => {
    const p = playerRef.current;
    if (!p || status === 'deferred' || status === 'unloaded' || status === 'error') return;
    try {
      p.setVolume(slot.volume);
      if (slot.muted) p.mute();
      else p.unMute();
    } catch {
      // player might still be initializing
    }
  }, [slot.muted, slot.volume, status]);

  useEffect(() => {
    const p = playerRef.current;
    if (!p || status === 'deferred' || status === 'unloaded' || status === 'error') return;
    try {
      p.setPlaybackRate(slot.speed || globalSpeed);
    } catch {
      // ignore unsupported rate error
    }
  }, [slot.speed, globalSpeed, status]);

  // Sync preferred playback quality updates to mounted player
  useEffect(() => {
    const p = playerRef.current;
    if (!p || status === 'deferred' || status === 'unloaded' || status === 'error') return;
    if (!effectivePreferredQuality || effectivePreferredQuality === 'auto') return;
    try {
      p.setPlaybackQuality?.(effectivePreferredQuality);
    } catch {
      // YouTube controls adaptive streaming dynamically
    }
  }, [effectivePreferredQuality, status]);

  // Poll playback progress + quality & loaded fraction while playing or buffering
  useEffect(() => {
    if (status !== 'playing' && status !== 'buffering' && status !== 'loading') return;
    const id = window.setInterval(() => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const cur = p.getCurrentTime();
        const dur = p.getDuration();
        if (Number.isFinite(cur)) {
          setCurrentTime(cur);
          lastKnownTimeRef.current = cur;
        }
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
        const curQ = p.getPlaybackQuality?.();
        if (curQ) setPlaybackQuality(curQ);
        const levels = p.getAvailableQualityLevels?.();
        if (Array.isArray(levels) && levels.length > 0) {
          setAvailableQualities(levels);
        }
        const frac = p.getVideoLoadedFraction?.();
        if (typeof frac === 'number' && Number.isFinite(frac)) {
          setLoadedFraction(Math.max(0, Math.min(1, frac)));
        }
        if (status === 'buffering' && bufferingStartRef.current !== null) {
          const elapsed = Date.now() - bufferingStartRef.current;
          if (elapsed >= 10_000) {
            setStalled(true);
          }
        }
      } catch {
        // ignore transient player getter errors
      }
    }, 650);
    return () => window.clearInterval(id);
  }, [status]);

  const togglePlay = () => {
    const p = playerRef.current;
    if (!p) {
      setHasEnteredViewport(true);
      onManualActivate(slot.slotId);
      return;
    }
    try {
      if (status === 'playing') p.pauseVideo();
      else p.playVideo();
    } catch {
      // ignore
    }
  };

  const handleSeek = (val: number) => {
    setCurrentTime(val);
    lastKnownTimeRef.current = val;
    const p = playerRef.current;
    if (!p) return;
    try {
      p.seekTo(val, true);
    } catch {
      // ignore
    }
  };

  const statusLabel =
    status === 'playing'
      ? slot.muted
        ? 'Playing · Muted'
        : 'Playing'
      : status === 'buffering'
        ? stalled
          ? 'Stalled'
          : 'Buffering'
        : status === 'paused'
          ? 'Paused'
          : status === 'loading'
            ? 'Loading'
            : status === 'ready'
              ? slot.muted
                ? 'Ready · Muted'
                : 'Ready'
              : status === 'unloaded'
                ? 'Unloaded (Idle)'
                : status === 'deferred'
                  ? lazyInitEnabled && !hasEnteredViewport && shouldMountPlayer
                    ? 'Lazy (Scroll/Click)'
                    : 'Queued (RAM Saver)'
                  : 'Error';

  const qualityChoices =
    availableQualities.length > 0
      ? availableQualities.filter((q) => q !== 'auto')
      : ['hd1080', 'hd720', 'large', 'medium', 'small', 'tiny'];

  return (
    <div
      ref={cardRef}
      className={`rounded-2xl bg-[#091024] border border-[#1E2E52] overflow-hidden flex flex-col transition-all ${
        isMaximized ? 'col-span-full' : ''
      }`}
    >
      {/* Card Top Header */}
      <div className="px-3 py-2 bg-[#0C152E] border-b border-[#172442] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              status === 'playing'
                ? 'bg-emerald-400'
                : status === 'buffering'
                  ? 'bg-amber-400'
                  : status === 'unloaded' || status === 'deferred'
                    ? 'bg-slate-400'
                    : status === 'error'
                      ? 'bg-red-500'
                      : 'bg-cyan-400'
            }`}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-white truncate" title={slot.title}>
            {slot.title}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 relative">
          <span
            className={`text-[10px] font-medium ${
              status === 'playing'
                ? 'text-emerald-300'
                : status === 'error'
                  ? 'text-red-300'
                  : status === 'buffering' || status === 'deferred' || status === 'unloaded'
                    ? 'text-amber-300'
                    : 'text-slate-300'
            }`}
          >
            {statusLabel}
            {playbackQuality !== 'unknown' && status !== 'deferred' && status !== 'unloaded'
              ? ` · ${formatYouTubeQualityLabel(playbackQuality).split(' ')[0]}`
              : ''}
          </span>

          <button
            type="button"
            onClick={() => onToggleMaximize(slot.slotId)}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80"
            title={isMaximized ? 'Restore size' : 'Maximize player'}
          >
            {isMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/80"
            title="Player settings"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {menuOpen && (
            <div
              onMouseLeave={() => setMenuOpen(false)}
              className="absolute right-0 top-7 w-44 bg-[#0B1328] border border-[#24396B] rounded-xl shadow-2xl py-1 z-30 text-xs"
            >
              <button
                type="button"
                disabled={index === 0}
                onClick={() => {
                  onMoveSlot(slot.slotId, 'left');
                  setMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-slate-200 hover:bg-[#142244] disabled:opacity-40 flex items-center gap-2"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Move Earlier
              </button>
              <button
                type="button"
                disabled={index === totalSlots - 1}
                onClick={() => {
                  onMoveSlot(slot.slotId, 'right');
                  setMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-slate-200 hover:bg-[#142244] disabled:opacity-40 flex items-center gap-2"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                Move Later
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateSlot(slot.slotId, { minimized: !slot.minimized });
                  setMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-slate-200 hover:bg-[#142244] flex items-center gap-2"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                {slot.minimized ? 'Expand Video' : 'Minimize Video'}
              </button>
              <a
                href={slot.url}
                target="_blank"
                rel="noreferrer"
                className="w-full px-3 py-1.5 text-left text-slate-200 hover:bg-[#142244] flex items-center gap-2"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open on YouTube
              </a>
              <div className="my-1 border-t border-[#182544]" />
              <button
                type="button"
                onClick={() => {
                  onRemoveSlot(slot.slotId);
                  setMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 text-left text-red-400 hover:bg-red-500/10 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Video
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Video Viewport */}
      {!slot.minimized && (
        <div className="relative aspect-video bg-black w-full overflow-hidden">
          {effectiveMount ? (
            <>
              <div ref={containerRef} className="w-full h-full" />
              {status === 'error' && (
                <div className="absolute inset-0 bg-[#070D1D]/95 p-4 flex flex-col items-center justify-center text-center gap-2.5">
                  <AlertTriangle className="w-7 h-7 text-amber-400" />
                  <p className="text-xs font-medium text-white max-w-xs">
                    {errorMessage || 'Unable to play this video.'}
                  </p>
                  <a
                    href={slot.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Watch on YouTube
                  </a>
                </div>
              )}
            </>
          ) : (
            <div className="relative w-full h-full">
              <img
                src={slot.thumbnailUrl}
                alt={slot.title}
                loading="lazy"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover opacity-70"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/30 flex flex-col items-center justify-center p-4 text-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setHasEnteredViewport(true);
                    onManualActivate(slot.slotId);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-lg"
                >
                  <Power className="w-3.5 h-3.5" />
                  {unloadedReason
                    ? lastKnownTimeRef.current > 1
                      ? `Resume (${formatSeconds(lastKnownTimeRef.current)})`
                      : 'Reload Player'
                    : 'Activate Player'}
                </button>
                <span className="text-[11px] text-slate-300">
                  {unloadedReason ||
                    (lazyInitEnabled && !hasEnteredViewport && shouldMountPlayer
                      ? 'Lazy init: loads automatically when scrolled into view'
                      : 'Paused in RAM-saver queue (active limit reached)')}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Individual Player Controls Bar */}
      <div className="px-3 py-2 bg-[#0B1328] border-t border-[#172442] space-y-1.5">
        {duration > 0 && (
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono-num text-slate-400 w-9">
              {formatSeconds(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration}
              step={1}
              value={Math.min(currentTime, duration)}
              onChange={(e) => handleSeek(Number(e.target.value))}
              aria-label={`Seek ${slot.title}`}
              className="flex-1 h-1 accent-blue-500 cursor-pointer"
            />
            <span className="text-[10px] font-mono-num text-slate-400 w-9 text-right">
              {formatSeconds(duration)}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={togglePlay}
              className="p-1.5 rounded-lg bg-[#132040] hover:bg-blue-600 text-white transition-colors"
              title={status === 'playing' ? 'Pause' : 'Play'}
            >
              {status === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => onUpdateSlot(slot.slotId, { muted: !slot.muted })}
              className="p-1.5 rounded-lg bg-[#132040] hover:bg-[#1B2C58] text-slate-200 transition-colors"
              title={slot.muted ? 'Unmute' : 'Mute'}
            >
              {slot.muted ? <VolumeX className="w-3.5 h-3.5 text-amber-400" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>

            <input
              type="range"
              min={0}
              max={100}
              value={slot.muted ? 0 : slot.volume}
              onChange={(e) => {
                const vol = Number(e.target.value);
                onUpdateSlot(slot.slotId, { volume: vol, muted: vol === 0 });
              }}
              aria-label={`Volume for ${slot.title}`}
              className="w-16 h-1 accent-cyan-400 cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1.5">
            <select
              value={effectivePreferredQuality}
              onChange={(e) => {
                const q = e.target.value;
                onUpdateSlot(slot.slotId, { preferredQuality: q });
                if (q !== 'auto') {
                  try {
                    playerRef.current?.setPlaybackQuality?.(q);
                  } catch {
                    // adaptive bitrate handled by YouTube
                  }
                }
              }}
              aria-label={`Preferred quality for ${slot.title}`}
              title={
                playbackQuality !== 'unknown'
                  ? `Active: ${formatYouTubeQualityLabel(playbackQuality)} (YouTube manages adaptive bitrate)`
                  : 'Preferred quality (YouTube manages adaptive bitrate)'
              }
              className="h-6 px-1.5 rounded bg-[#070D1D] border border-[#1E2E52] text-[11px] font-mono-num text-cyan-300 max-w-[82px]"
            >
              <option value="auto">
                {playbackQuality !== 'unknown'
                  ? `Auto (${formatYouTubeQualityLabel(playbackQuality).split(' ')[0]})`
                  : 'Auto'}
              </option>
              {qualityChoices.map((q) => (
                <option key={q} value={q}>
                  {formatYouTubeQualityLabel(q)}
                </option>
              ))}
            </select>

            <select
              value={slot.speed || globalSpeed}
              onChange={(e) => onUpdateSlot(slot.slotId, { speed: Number(e.target.value) })}
              aria-label={`Playback speed for ${slot.title}`}
              className="h-6 px-1.5 rounded bg-[#070D1D] border border-[#1E2E52] text-[11px] font-mono-num text-slate-200"
            >
              <option value={0.5}>0.5x</option>
              <option value={0.75}>0.75x</option>
              <option value={1}>1.0x</option>
              <option value={1.25}>1.25x</option>
              <option value={1.5}>1.5x</option>
              <option value={2}>2.0x</option>
            </select>

            <button
              type="button"
              onClick={() => onRemoveSlot(slot.slotId)}
              className="p-1 rounded-md text-slate-400 hover:text-red-400 hover:bg-red-500/10 transition-colors"
              title="Remove video"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
