// Official YouTube IFrame Player API Singleton Loader & Types

export interface YTPlayer {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  setPlaybackRate: (suggestedRate: number) => void;
  getPlaybackRate: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string, startSeconds?: number) => void;
  getPlaybackQuality?: () => string;
  setPlaybackQuality?: (suggestedQuality: string) => void;
  getAvailableQualityLevels?: () => string[];
  getVideoLoadedFraction?: () => number;
  destroy: () => void;
}

export const YTPlayerState = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayer }) => void;
        onStateChange?: (event: { target: YTPlayer; data: number }) => void;
        onPlaybackQualityChange?: (event: { target: YTPlayer; data: string }) => void;
        onError?: (event: { target: YTPlayer; data: number }) => void;
      };
    },
  ) => YTPlayer;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIFrameApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment'));
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (apiPromise) {
    return apiPromise;
  }

  apiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (existingCallback) existingCallback();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        apiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API script'));
      };
      document.head.appendChild(tag);
    }

    // Fallback polling in case API already resolved between checks
    const timeoutId = window.setInterval(() => {
      if (window.YT?.Player) {
        window.clearInterval(timeoutId);
        resolve(window.YT);
      }
    }, 150);

    window.setTimeout(() => {
      window.clearInterval(timeoutId);
      if (!window.YT?.Player) {
        apiPromise = null;
        reject(new Error('YouTube IFrame API load timed out'));
      }
    }, 15000);
  });

  return apiPromise;
}

export function extractYouTubeVideoIdClient(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function getThumbnailForQuality(
  youtubeId: string,
  quality: 'default' | 'medium' | 'high' | 'maxres' = 'high',
  fallbackUrl?: string,
): string {
  if (!youtubeId) return fallbackUrl || '';
  switch (quality) {
    case 'default':
      return `https://i.ytimg.com/vi/${youtubeId}/default.jpg`;
    case 'medium':
      return `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg`;
    case 'maxres':
      return `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`;
    case 'high':
    default:
      return fallbackUrl || `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;
  }
}

export const YOUTUBE_QUALITY_PRESETS = [
  { value: 'auto', label: 'Auto (YouTube Adaptive)' },
  { value: 'highres', label: 'Highest Available' },
  { value: 'hd2160', label: '2160p (4K)' },
  { value: 'hd1440', label: '1440p (QHD)' },
  { value: 'hd1080', label: '1080p (HD)' },
  { value: 'hd720', label: '720p (HD)' },
  { value: 'large', label: '480p (SD)' },
  { value: 'medium', label: '360p' },
  { value: 'small', label: '240p' },
  { value: 'tiny', label: '144p (Low Data)' },
] as const;

export function formatYouTubeQualityLabel(quality?: string): string {
  if (!quality || quality === 'unknown') return 'Auto / Adaptive';
  switch (quality) {
    case 'auto':
      return 'Auto (Adaptive)';
    case 'highres':
      return '4K+ (High Res)';
    case 'hd2160':
      return '2160p (4K)';
    case 'hd1440':
      return '1440p (QHD)';
    case 'hd1080':
      return '1080p (HD)';
    case 'hd720':
      return '720p (HD)';
    case 'large':
      return '480p (SD)';
    case 'medium':
      return '360p';
    case 'small':
      return '240p';
    case 'tiny':
      return '144p';
    default:
      return quality;
  }
}

// Conservative approximate average bitrate per stream tier (Mbps) for bandwidth estimation only.
export function estimateQualityBitrateMbps(quality?: string): number {
  switch (quality) {
    case 'highres':
    case 'hd2160':
      return 20.0;
    case 'hd1440':
      return 11.0;
    case 'hd1080':
      return 5.5;
    case 'hd720':
      return 3.0;
    case 'large':
      return 1.6;
    case 'medium':
      return 0.9;
    case 'small':
      return 0.45;
    case 'tiny':
      return 0.25;
    case 'auto':
    default:
      return 2.5;
  }
}

