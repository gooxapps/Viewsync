import type { YouTubeSessionEntry } from './oauthHelpers.ts';
import { saveYouTubeSession } from './oauthHelpers.ts';

export interface NormalizedChannel {
  channelId: string;
  title: string;
  customUrl: string;
  thumbnailUrl: string;
  subscriberCount: number;
  videoCount: number;
  uploadsPlaylistId: string;
}

export interface NormalizedVideo {
  youtubeId: string;
  title: string;
  description: string;
  channelId: string;
  channelTitle: string;
  thumbnailUrl: string;
  url: string;
  duration: string;
  durationSeconds: number;
  publishedAt: string;
  videoType: 'video' | 'short' | 'live';
  availability: 'available' | 'private' | 'deleted' | 'non_embeddable';
  embeddable: boolean;
}

export interface ResolveResult {
  input: string;
  youtubeId: string | null;
  status: 'resolved' | 'invalid_url' | 'private_or_unavailable' | 'non_embeddable';
  reason?: string;
  video?: NormalizedVideo;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0];
    return seg && /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
  }

  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
      return vParam;
    }

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
      const candidate = parts[1];
      return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
    }
  }

  return null;
}

export function parseIso8601Duration(iso?: string): { formatted: string; seconds: number } {
  if (!iso) return { formatted: '', seconds: 0 };
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso);
  if (!match) return { formatted: '', seconds: 0 };
  const hours = Number(match[1] || 0);
  const mins = Number(match[2] || 0);
  const secs = Number(match[3] || 0);
  const totalSeconds = hours * 3600 + mins * 60 + secs;

  const pad = (n: number) => String(n).padStart(2, '0');
  const formatted = hours > 0
    ? `${hours}:${pad(mins)}:${pad(secs)}`
    : `${mins}:${pad(secs)}`;
  return { formatted, seconds: totalSeconds };
}

export async function ensureFreshYouTubeAccessToken(
  sessionId: string,
  session: YouTubeSessionEntry,
): Promise<string> {
  if (Date.now() < session.expiresAt - 60_000) {
    return session.accessToken;
  }

  if (!session.refreshToken) {
    throw new Error('YOUTUBE_TOKEN_EXPIRED');
  }

  const clientId = process.env['GOOGLE_CLIENT_ID'] || '';
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) {
    throw new Error('YOUTUBE_OAUTH_NOT_CONFIGURED');
  }

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: session.refreshToken,
      grant_type: 'refresh_token',
    }),
  });

  const rawText = await resp.text();
  let data: {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  };
  try {
    data = JSON.parse(rawText);
  } catch {
    throw new Error('YOUTUBE_REFRESH_INVALID_RESPONSE');
  }

  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'YOUTUBE_REFRESH_FAILED');
  }

  const updated: YouTubeSessionEntry = {
    ownerUid: session.ownerUid,
    accessToken: data.access_token,
    refreshToken: session.refreshToken,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
    updatedAt: Date.now(),
  };
  saveYouTubeSession(sessionId, updated);
  return updated.accessToken;
}

async function ytFetchJson<T>(url: string, accessToken?: string): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`;
  }
  const resp = await fetch(url, { headers });
  const rawText = await resp.text();
  let body: T & {
    error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
  };
  try {
    body = JSON.parse(rawText) as T & {
      error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
    };
  } catch {
    const err = new Error(`YouTube API returned a non-JSON response (HTTP ${resp.status}).`);
    (err as Error & { status?: number }).status = resp.status;
    throw err;
  }
  if (!resp.ok) {
    const reason = body?.error?.errors?.[0]?.reason;
    const msg = body?.error?.message || `YouTube API error (${resp.status})`;
    const err = new Error(reason ? `${reason}: ${msg}` : msg);
    (err as Error & { status?: number }).status = resp.status;
    throw err;
  }
  return body;
}

interface YtChannelResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      description?: string;
      customUrl?: string;
      thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
    };
    statistics?: {
      subscriberCount?: string;
      videoCount?: string;
    };
    contentDetails?: {
      relatedPlaylists?: {
        uploads?: string;
      };
    };
  }>;
}

interface YtPlaylistItemsResponse {
  nextPageToken?: string;
  items?: Array<{
    snippet?: {
      title?: string;
      description?: string;
      publishedAt?: string;
      channelId?: string;
      channelTitle?: string;
      thumbnails?: { high?: { url?: string }; medium?: { url?: string }; default?: { url?: string } };
      resourceId?: { videoId?: string };
    };
    contentDetails?: {
      videoId?: string;
      videoPublishedAt?: string;
    };
    status?: {
      privacyStatus?: string;
    };
  }>;
}

interface YtVideosResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      description?: string;
      publishedAt?: string;
      channelId?: string;
      channelTitle?: string;
      liveBroadcastContent?: string;
      thumbnails?: {
        maxres?: { url?: string };
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
    contentDetails?: {
      duration?: string;
    };
    status?: {
      privacyStatus?: string;
      embeddable?: boolean;
      uploadStatus?: string;
    };
  }>;
}

export async function fetchAuthorizedChannelAndUploads(
  accessToken: string,
  maxPages = 50,
): Promise<{ channel: NormalizedChannel; videos: NormalizedVideo[]; pagesFetched: number; truncated: boolean }> {
  const channelData = await ytFetchJson<YtChannelResponse>(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics&mine=true',
    accessToken,
  );

  const ch = channelData.items?.[0];
  if (!ch) {
    throw new Error('No YouTube channel found on the authorized Google account.');
  }

  const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads || '';
  const channel: NormalizedChannel = {
    channelId: ch.id,
    title: ch.snippet?.title || 'YouTube Channel',
    customUrl: ch.snippet?.customUrl || '',
    thumbnailUrl:
      ch.snippet?.thumbnails?.high?.url ||
      ch.snippet?.thumbnails?.medium?.url ||
      ch.snippet?.thumbnails?.default?.url ||
      '',
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
    videoCount: Number(ch.statistics?.videoCount || 0),
    uploadsPlaylistId,
  };

  if (!uploadsPlaylistId) {
    return { channel, videos: [], pagesFetched: 0, truncated: false };
  }

  const rawItems: NonNullable<YtPlaylistItemsResponse['items']> = [];
  let pageToken: string | undefined;
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    const params = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      playlistId: uploadsPlaylistId,
      maxResults: '50',
    });
    if (pageToken) params.set('pageToken', pageToken);

    const page = await ytFetchJson<YtPlaylistItemsResponse>(
      `https://www.googleapis.com/youtube/v3/playlistItems?${params.toString()}`,
      accessToken,
    );
    pagesFetched += 1;
    if (page.items?.length) {
      rawItems.push(...page.items);
    }
    if (!page.nextPageToken) {
      pageToken = undefined;
      break;
    }
    pageToken = page.nextPageToken;
  }

  const truncated = Boolean(pageToken);
  const videoIds = rawItems
    .map((item) => item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '')
    .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));

  const detailsMap = new Map<string, NonNullable<YtVideosResponse['items']>[number]>();
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const params = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      id: batch.join(','),
    });
    const details = await ytFetchJson<YtVideosResponse>(
      `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
      accessToken,
    );
    for (const v of details.items || []) {
      detailsMap.set(v.id, v);
    }
  }

  const videos: NormalizedVideo[] = [];
  const seen = new Set<string>();

  for (const item of rawItems) {
    const vidId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
    if (!vidId || seen.has(vidId)) continue;
    seen.add(vidId);

    const detail = detailsMap.get(vidId);
    const title = detail?.snippet?.title || item.snippet?.title || 'Untitled Video';
    const privacy = detail?.status?.privacyStatus || item.status?.privacyStatus || 'public';
    const embeddable = detail?.status?.embeddable ?? true;
    const isDeletedTitle = title === 'Deleted video' || title === 'Private video';

    let availability: NormalizedVideo['availability'] = 'available';
    if (!detail || title === 'Deleted video') {
      availability = 'deleted';
    } else if (privacy === 'private' || isDeletedTitle) {
      availability = 'private';
    } else if (!embeddable) {
      availability = 'non_embeddable';
    }

    const { formatted: duration, seconds: durationSeconds } = parseIso8601Duration(
      detail?.contentDetails?.duration,
    );

    const liveStatus = detail?.snippet?.liveBroadcastContent || 'none';
    let videoType: NormalizedVideo['videoType'] = 'video';
    if (liveStatus === 'live' || liveStatus === 'upcoming') {
      videoType = 'live';
    } else if (durationSeconds > 0 && durationSeconds <= 60) {
      videoType = 'short';
    }

    const thumb =
      detail?.snippet?.thumbnails?.high?.url ||
      detail?.snippet?.thumbnails?.medium?.url ||
      item.snippet?.thumbnails?.high?.url ||
      item.snippet?.thumbnails?.medium?.url ||
      `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`;

    videos.push({
      youtubeId: vidId,
      title: title.slice(0, 300),
      description: (detail?.snippet?.description || item.snippet?.description || '').slice(0, 2000),
      channelId: detail?.snippet?.channelId || item.snippet?.channelId || channel.channelId,
      channelTitle: (detail?.snippet?.channelTitle || item.snippet?.channelTitle || channel.title).slice(0, 200),
      thumbnailUrl: thumb,
      url: `https://www.youtube.com/watch?v=${vidId}`,
      duration,
      durationSeconds,
      publishedAt: detail?.snippet?.publishedAt || item.contentDetails?.videoPublishedAt || item.snippet?.publishedAt || '',
      videoType,
      availability,
      embeddable,
    });
  }

  return { channel, videos, pagesFetched, truncated };
}

export async function resolveExternalYouTubeUrls(
  urls: string[],
  accessToken?: string,
): Promise<ResolveResult[]> {
  const apiKey = process.env['YOUTUBE_API_KEY'] || '';
  const parsed = urls.map((input) => ({
    input,
    youtubeId: extractYouTubeVideoId(input),
  }));

  const validIds = Array.from(
    new Set(parsed.map((p) => p.youtubeId).filter((id): id is string => Boolean(id))),
  );

  if (validIds.length === 0) {
    return parsed.map((p) => ({
      input: p.input,
      youtubeId: null,
      status: 'invalid_url',
      reason: 'Could not find a valid YouTube video URL or 11-character video ID.',
    }));
  }

  // Prefer YouTube Data API v3 when either OAuth access token or YOUTUBE_API_KEY is available
  if (accessToken || apiKey) {
    const detailsMap = new Map<string, NonNullable<YtVideosResponse['items']>[number]>();
    for (let i = 0; i < validIds.length; i += 50) {
      const batch = validIds.slice(i, i + 50);
      const params = new URLSearchParams({
        part: 'snippet,contentDetails,status',
        id: batch.join(','),
      });
      if (!accessToken && apiKey) {
        params.set('key', apiKey);
      }
      const data = await ytFetchJson<YtVideosResponse>(
        `https://www.googleapis.com/youtube/v3/videos?${params.toString()}`,
        accessToken,
      );
      for (const item of data.items || []) {
        detailsMap.set(item.id, item);
      }
    }

    return parsed.map((p) => {
      if (!p.youtubeId) {
        return {
          input: p.input,
          youtubeId: null,
          status: 'invalid_url',
          reason: 'Invalid YouTube URL format.',
        };
      }
      const item = detailsMap.get(p.youtubeId);
      if (!item) {
        return {
          input: p.input,
          youtubeId: p.youtubeId,
          status: 'private_or_unavailable',
          reason: 'Video is private, deleted, or does not exist.',
        };
      }

      const privacy = item.status?.privacyStatus || 'public';
      if (privacy === 'private') {
        return {
          input: p.input,
          youtubeId: p.youtubeId,
          status: 'private_or_unavailable',
          reason: 'This video is private and cannot be accessed.',
        };
      }

      const embeddable = item.status?.embeddable ?? true;
      const { formatted: duration, seconds: durationSeconds } = parseIso8601Duration(
        item.contentDetails?.duration,
      );
      const liveStatus = item.snippet?.liveBroadcastContent || 'none';
      const isShortUrl = /\/shorts\//i.test(p.input);
      let videoType: NormalizedVideo['videoType'] = 'video';
      if (liveStatus === 'live' || liveStatus === 'upcoming') {
        videoType = 'live';
      } else if (isShortUrl || (durationSeconds > 0 && durationSeconds <= 60)) {
        videoType = 'short';
      }

      const thumb =
        item.snippet?.thumbnails?.high?.url ||
        item.snippet?.thumbnails?.medium?.url ||
        `https://i.ytimg.com/vi/${p.youtubeId}/hqdefault.jpg`;

      const video: NormalizedVideo = {
        youtubeId: p.youtubeId,
        title: (item.snippet?.title || `YouTube Video (${p.youtubeId})`).slice(0, 300),
        description: (item.snippet?.description || '').slice(0, 2000),
        channelId: item.snippet?.channelId || '',
        channelTitle: (item.snippet?.channelTitle || 'YouTube Creator').slice(0, 200),
        thumbnailUrl: thumb,
        url: `https://www.youtube.com/watch?v=${p.youtubeId}`,
        duration,
        durationSeconds,
        publishedAt: item.snippet?.publishedAt || '',
        videoType,
        availability: embeddable ? 'available' : 'non_embeddable',
        embeddable,
      };

      if (!embeddable) {
        return {
          input: p.input,
          youtubeId: p.youtubeId,
          status: 'non_embeddable',
          reason: 'Video owner has disabled embedding on external websites.',
          video,
        };
      }

      return {
        input: p.input,
        youtubeId: p.youtubeId,
        status: 'resolved',
        video,
      };
    });
  }

  // Fallback without API key: Official YouTube oEmbed endpoint (bounded concurrency)
  const oembedMap = new Map<
    string,
    { ok: boolean; statusCode: number; title?: string; author_name?: string; thumbnail_url?: string }
  >();

  const CONCURRENCY = 8;
  for (let i = 0; i < validIds.length; i += CONCURRENCY) {
    const chunk = validIds.slice(i, i + CONCURRENCY);
    await Promise.all(
      chunk.map(async (id) => {
        try {
          const targetUrl = `https://www.youtube.com/watch?v=${id}`;
          const resp = await fetch(
            `https://www.youtube.com/oembed?url=${encodeURIComponent(targetUrl)}&format=json`,
          );
          if (!resp.ok) {
            oembedMap.set(id, { ok: false, statusCode: resp.status });
            return;
          }
          const json = (await resp.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          oembedMap.set(id, {
            ok: true,
            statusCode: 200,
            title: json.title,
            author_name: json.author_name,
            thumbnail_url: json.thumbnail_url,
          });
        } catch {
          oembedMap.set(id, { ok: false, statusCode: 500 });
        }
      }),
    );
  }

  return parsed.map((p) => {
    if (!p.youtubeId) {
      return {
        input: p.input,
        youtubeId: null,
        status: 'invalid_url',
        reason: 'Invalid YouTube URL format.',
      };
    }

    const res = oembedMap.get(p.youtubeId);
    if (!res || !res.ok) {
      if (res?.statusCode === 401 || res?.statusCode === 403) {
        return {
          input: p.input,
          youtubeId: p.youtubeId,
          status: 'non_embeddable',
          reason: 'Embedding is disabled by the video owner or video is restricted.',
        };
      }
      return {
        input: p.input,
        youtubeId: p.youtubeId,
        status: 'private_or_unavailable',
        reason: 'Video is private, deleted, or unavailable.',
      };
    }

    const isShortUrl = /\/shorts\//i.test(p.input);
    const isLiveUrl = /\/live\//i.test(p.input);
    const video: NormalizedVideo = {
      youtubeId: p.youtubeId,
      title: (res.title || `YouTube Video (${p.youtubeId})`).slice(0, 300),
      description: '',
      channelId: '',
      channelTitle: (res.author_name || 'YouTube Creator').slice(0, 200),
      thumbnailUrl: res.thumbnail_url || `https://i.ytimg.com/vi/${p.youtubeId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${p.youtubeId}`,
      duration: '',
      durationSeconds: 0,
      publishedAt: '',
      videoType: isLiveUrl ? 'live' : isShortUrl ? 'short' : 'video',
      availability: 'available',
      embeddable: true,
    };

    return {
      input: p.input,
      youtubeId: p.youtubeId,
      status: 'resolved',
      video,
    };
  });
}

export interface YouTubeChannelSearchResult {
  channelId: string;
  title: string;
  handle: string;
  description: string;
  thumbnailUrl: string;
  subscriberText: string;
  videoCountText: string;
  url: string;
}

const YT_WEB_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
};

let cachedInnertubeConfig: { apiKey: string; clientVersion: string; fetchedAt: number } | null = null;

function sanitizeYouTubeImageUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let candidate = raw.trim();
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return `https://${parsed.host}${parsed.pathname}${parsed.search}`;
  } catch {
    return '';
  }
}

function extractYtInitialData(html: string): Record<string, unknown> | null {
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = '];
  for (const marker of markers) {
    const idx = html.indexOf(marker);
    if (idx < 0) continue;
    const start = html.indexOf('{', idx + marker.length);
    if (start < 0) continue;
    const endMarker = html.indexOf(';</script>', start);
    if (endMarker < 0) continue;
    const jsonSlice = html.slice(start, endMarker).trim().replace(/;$/, '');
    try {
      return JSON.parse(jsonSlice) as Record<string, unknown>;
    } catch {
      // try next marker
    }
  }
  return null;
}

function extractInnertubeFromHtml(html: string): { apiKey: string; clientVersion: string } | null {
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1];
  const clientVersion = html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || '2.20241201.00.00';
  if (!apiKey) return null;
  cachedInnertubeConfig = { apiKey, clientVersion, fetchedAt: Date.now() };
  return { apiKey, clientVersion };
}

function parseDurationTextToSeconds(text: string): number {
  const cleaned = text.trim();
  if (!cleaned || !/^\d+(?::\d{1,2}){1,2}$/.test(cleaned)) return 0;
  const parts = cleaned.split(':').map((n) => Number(n));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseChannelInput(query: string): {
  raw: string;
  channelId?: string;
  handle?: string;
} {
  const raw = query.trim();
  if (!raw) return { raw: '' };

  if (/^UC[a-zA-Z0-9_-]{18,32}$/.test(raw)) {
    return { raw, channelId: raw };
  }

  if (/^@[a-zA-Z0-9._-]{2,64}$/.test(raw)) {
    return { raw, handle: raw };
  }

  try {
    const parsed = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtube.com') {
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (parts[0]?.startsWith('@') && /^@[a-zA-Z0-9._-]{2,64}$/.test(parts[0])) {
        return { raw, handle: parts[0] };
      }
      if (parts[0] === 'channel' && parts[1] && /^UC[a-zA-Z0-9_-]{18,32}$/.test(parts[1])) {
        return { raw, channelId: parts[1] };
      }
    }
  } catch {
    // Plain text channel name search
  }

  return { raw };
}

function readYtText(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const obj = field as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r) => r.text || '').join('');
  }
  return '';
}

function extractVideosFromBrowseNode(
  root: unknown,
  channelId: string,
  channelTitle: string,
  defaultType: 'video' | 'short' | 'live' = 'video',
): { videos: NormalizedVideo[]; continuation: string | null } {
  const videos: NormalizedVideo[] = [];
  const seen = new Set<string>();
  let continuation: string | null = null;

  const pushVideo = (vid: NormalizedVideo) => {
    if (!/^[a-zA-Z0-9_-]{11}$/.test(vid.youtubeId) || seen.has(vid.youtubeId)) return;
    seen.add(vid.youtubeId);
    videos.push(vid);
  };

  function walk(node: unknown): void {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const obj = node as Record<string, unknown>;

    if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object') {
      const cr = obj.continuationItemRenderer as {
        continuationEndpoint?: { continuationCommand?: { token?: string } };
      };
      const tok = cr.continuationEndpoint?.continuationCommand?.token;
      if (tok && typeof tok === 'string' && !continuation) {
        continuation = tok;
      }
    }

    if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
      const lm = obj.lockupViewModel as {
        contentId?: string;
        contentImage?: {
          thumbnailViewModel?: {
            image?: { sources?: Array<{ url?: string }> };
            overlays?: Array<{
              thumbnailBottomOverlayViewModel?: {
                badges?: Array<{ thumbnailBadgeViewModel?: { text?: string; badgeStyle?: string } }>;
              };
            }>;
          };
        };
        metadata?: {
          lockupMetadataViewModel?: {
            title?: { content?: string };
            metadata?: {
              contentMetadataViewModel?: {
                metadataRows?: Array<{ metadataParts?: Array<{ text?: { content?: string } }> }>;
              };
            };
          };
        };
      };

      const videoId = lm.contentId || '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        const title = lm.metadata?.lockupMetadataViewModel?.title?.content || `YouTube Video (${videoId})`;
        const badges =
          lm.contentImage?.thumbnailViewModel?.overlays
            ?.flatMap((o) => o.thumbnailBottomOverlayViewModel?.badges || [])
            .map((b) => b.thumbnailBadgeViewModel)
            .filter(Boolean) || [];
        const durationBadge = badges.find((b) => b?.text && /\d+:\d+/.test(b.text))?.text || '';
        const isLiveBadge = badges.some(
          (b) => b?.badgeStyle?.includes('LIVE') || b?.text?.toUpperCase() === 'LIVE',
        );
        const durationSeconds = parseDurationTextToSeconds(durationBadge);
        const metaParts =
          lm.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows
            ?.flatMap((r) => r.metadataParts || [])
            .map((p) => p.text?.content || '')
            .filter(Boolean) || [];
        const thumbSources = lm.contentImage?.thumbnailViewModel?.image?.sources || [];
        const rawThumb = thumbSources[thumbSources.length - 1]?.url || thumbSources[0]?.url;

        pushVideo({
          youtubeId: videoId,
          title: title.slice(0, 300),
          description: metaParts.join(' · '),
          channelId,
          channelTitle,
          thumbnailUrl: sanitizeYouTubeImageUrl(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          duration: durationBadge,
          durationSeconds,
          publishedAt: '',
          videoType: isLiveBadge
            ? 'live'
            : defaultType === 'short' || (durationSeconds > 0 && durationSeconds <= 60)
              ? 'short'
              : defaultType,
          availability: 'available',
          embeddable: true,
        });
      }
      return;
    }

    const renderer = (obj.videoRenderer || obj.gridVideoRenderer) as
      | {
          videoId?: string;
          title?: unknown;
          lengthText?: unknown;
          publishedTimeText?: unknown;
          thumbnail?: { thumbnails?: Array<{ url?: string }> };
        }
      | undefined;

    if (renderer && typeof renderer === 'object' && typeof renderer.videoId === 'string') {
      const videoId = renderer.videoId;
      const title = readYtText(renderer.title) || `YouTube Video (${videoId})`;
      const duration = readYtText(renderer.lengthText);
      const durationSeconds = parseDurationTextToSeconds(duration);
      const thumbs = renderer.thumbnail?.thumbnails || [];
      const rawThumb = thumbs[thumbs.length - 1]?.url || thumbs[0]?.url;

      pushVideo({
        youtubeId: videoId,
        title: title.slice(0, 300),
        description: readYtText(renderer.publishedTimeText),
        channelId,
        channelTitle,
        thumbnailUrl: sanitizeYouTubeImageUrl(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        duration,
        durationSeconds,
        publishedAt: '',
        videoType:
          defaultType === 'short' || (durationSeconds > 0 && durationSeconds <= 60)
            ? 'short'
            : defaultType,
        availability: 'available',
        embeddable: true,
      });
      return;
    }

    const reel = obj.reelItemRenderer as
      | {
          videoId?: string;
          headline?: unknown;
          thumbnail?: { thumbnails?: Array<{ url?: string }> };
        }
      | undefined;
    if (reel && typeof reel === 'object' && typeof reel.videoId === 'string') {
      const videoId = reel.videoId;
      const title = readYtText(reel.headline) || `YouTube Short (${videoId})`;
      const thumbs = reel.thumbnail?.thumbnails || [];
      pushVideo({
        youtubeId: videoId,
        title: title.slice(0, 300),
        description: 'YouTube Short',
        channelId,
        channelTitle,
        thumbnailUrl:
          sanitizeYouTubeImageUrl(thumbs[thumbs.length - 1]?.url) ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${videoId}`,
        duration: '',
        durationSeconds: 0,
        publishedAt: '',
        videoType: 'short',
        availability: 'available',
        embeddable: true,
      });
      return;
    }

    const shortsLockup = obj.shortsLockupViewModel as
      | {
          entityId?: string;
          accessibilityText?: string;
          onTap?: {
            innertubeCommand?: {
              reelWatchEndpoint?: {
                videoId?: string;
                thumbnail?: { thumbnails?: Array<{ url?: string }> };
              };
            };
          };
          overlayMetadata?: {
            primaryText?: { content?: string };
            secondRow?: {
              metadataParts?: Array<{ text?: { content?: string } }>;
            };
          };
          thumbnailViewModel?: {
            thumbnailViewModel?: {
              image?: { sources?: Array<{ url?: string }> };
            };
          };
        }
      | undefined;

    if (shortsLockup && typeof shortsLockup === 'object') {
      const videoId =
        shortsLockup.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
        shortsLockup.entityId?.replace(/^shorts-shelf-item-/, '') ||
        '';
      if (/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
        const title =
          shortsLockup.overlayMetadata?.primaryText?.content ||
          shortsLockup.accessibilityText?.replace(/,\s*[\d,.]+\s*views?\s*-\s*play Short$/i, '') ||
          `YouTube Short (${videoId})`;
        const descParts =
          shortsLockup.overlayMetadata?.secondRow?.metadataParts
            ?.map((p) => p.text?.content || '')
            .filter(Boolean) || [];
        const thumbSources =
          shortsLockup.thumbnailViewModel?.thumbnailViewModel?.image?.sources || [];
        const endpointThumbs =
          shortsLockup.onTap?.innertubeCommand?.reelWatchEndpoint?.thumbnail?.thumbnails || [];
        const rawThumb =
          thumbSources[thumbSources.length - 1]?.url ||
          thumbSources[0]?.url ||
          endpointThumbs[endpointThumbs.length - 1]?.url ||
          endpointThumbs[0]?.url;

        pushVideo({
          youtubeId: videoId,
          title: title.slice(0, 300),
          description: descParts.join(' · ') || 'YouTube Short',
          channelId,
          channelTitle,
          thumbnailUrl:
            sanitizeYouTubeImageUrl(rawThumb) || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${videoId}`,
          duration: '',
          durationSeconds: 0,
          publishedAt: '',
          videoType: 'short',
          availability: 'available',
          embeddable: true,
        });
      }
      return;
    }

    for (const val of Object.values(obj)) {
      walk(val);
    }
  }

  walk(root);
  return { videos, continuation };
}

export async function searchYouTubeChannels(
  query: string,
  accessToken?: string,
): Promise<YouTubeChannelSearchResult[]> {
  const parsedInput = parseChannelInput(query);
  if (!parsedInput.raw) return [];

  const apiKey = process.env['YOUTUBE_API_KEY'] || '';

  // 1. Official YouTube Data API v3 when OAuth accessToken or YOUTUBE_API_KEY is available
  if (accessToken || apiKey) {
    let candidateIds: string[] = [];

    if (parsedInput.channelId) {
      candidateIds = [parsedInput.channelId];
    } else if (parsedInput.handle) {
      const params = new URLSearchParams({
        part: 'snippet,statistics',
        forHandle: parsedInput.handle,
      });
      if (!accessToken && apiKey) params.set('key', apiKey);
      const data = await ytFetchJson<YtChannelResponse>(
        `https://www.googleapis.com/youtube/v3/channels?${params.toString()}`,
        accessToken,
      );
      if (data.items?.length) {
        return data.items.map((ch) => ({
          channelId: ch.id,
          title: ch.snippet?.title || parsedInput.handle || 'YouTube Channel',
          handle: ch.snippet?.customUrl || parsedInput.handle || '',
          description: '',
          thumbnailUrl: sanitizeYouTubeImageUrl(
            ch.snippet?.thumbnails?.high?.url ||
              ch.snippet?.thumbnails?.medium?.url ||
              ch.snippet?.thumbnails?.default?.url,
          ),
          subscriberText: ch.statistics?.subscriberCount
            ? `${Number(ch.statistics.subscriberCount).toLocaleString()} subscribers`
            : '',
          videoCountText: ch.statistics?.videoCount
            ? `${Number(ch.statistics.videoCount).toLocaleString()} videos`
            : '',
          url: `https://www.youtube.com/channel/${ch.id}`,
        }));
      }
    }

    if (candidateIds.length === 0) {
      const searchParams = new URLSearchParams({
        part: 'snippet',
        type: 'channel',
        q: parsedInput.raw.slice(0, 120),
        maxResults: '10',
      });
      if (!accessToken && apiKey) searchParams.set('key', apiKey);
      const searchRes = await ytFetchJson<{
        items?: Array<{ id?: { channelId?: string } }>;
      }>(`https://www.googleapis.com/youtube/v3/search?${searchParams.toString()}`, accessToken);

      candidateIds = (searchRes.items || [])
        .map((it) => it.id?.channelId || '')
        .filter((id) => /^UC[a-zA-Z0-9_-]{18,32}$/.test(id));
    }

    if (candidateIds.length > 0) {
      const detailParams = new URLSearchParams({
        part: 'snippet,statistics',
        id: candidateIds.join(','),
      });
      if (!accessToken && apiKey) detailParams.set('key', apiKey);
      const detailRes = await ytFetchJson<YtChannelResponse>(
        `https://www.googleapis.com/youtube/v3/channels?${detailParams.toString()}`,
        accessToken,
      );

      return (detailRes.items || []).map((ch) => ({
        channelId: ch.id,
        title: ch.snippet?.title || 'YouTube Channel',
        handle: ch.snippet?.customUrl || '',
        description: (ch.snippet?.description || '').slice(0, 220),
        thumbnailUrl: sanitizeYouTubeImageUrl(
          ch.snippet?.thumbnails?.high?.url ||
            ch.snippet?.thumbnails?.medium?.url ||
            ch.snippet?.thumbnails?.default?.url,
        ),
        subscriberText: ch.statistics?.subscriberCount
          ? `${Number(ch.statistics.subscriberCount).toLocaleString()} subscribers`
          : '',
        videoCountText: ch.statistics?.videoCount
          ? `${Number(ch.statistics.videoCount).toLocaleString()} videos`
          : '',
        url: `https://www.youtube.com/channel/${ch.id}`,
      }));
    }
  }

  // 2. Public YouTube channel lookup fallback (zero configuration required)
  const results: YouTubeChannelSearchResult[] = [];
  const seenIds = new Set<string>();

  const candidateHandle =
    parsedInput.handle ||
    (!parsedInput.channelId && /^[a-zA-Z0-9._-]{2,64}$/.test(parsedInput.raw)
      ? `@${parsedInput.raw}`
      : undefined);

  if (parsedInput.channelId || candidateHandle) {
    const directUrl = parsedInput.channelId
      ? `https://www.youtube.com/channel/${encodeURIComponent(parsedInput.channelId)}/videos`
      : `https://www.youtube.com/${encodeURIComponent(candidateHandle!)}/videos`;
    try {
      const resp = await fetch(directUrl, { headers: YT_WEB_HEADERS });
      if (resp.ok) {
        const html = await resp.text();
        extractInnertubeFromHtml(html);
        const data = extractYtInitialData(html) as {
          metadata?: {
            channelMetadataRenderer?: {
              externalId?: string;
              title?: string;
              description?: string;
              vanityChannelUrl?: string;
              avatar?: { thumbnails?: Array<{ url?: string }> };
            };
          };
        } | null;
        const meta = data?.metadata?.channelMetadataRenderer;
        if (meta?.externalId && /^UC[a-zA-Z0-9_-]{18,32}$/.test(meta.externalId)) {
          seenIds.add(meta.externalId);
          const vanityHandle =
            meta.vanityChannelUrl?.split('/').pop() || candidateHandle || '';
          results.push({
            channelId: meta.externalId,
            title: meta.title || vanityHandle || meta.externalId,
            handle: vanityHandle.startsWith('@') ? vanityHandle : '',
            description: (meta.description || '').slice(0, 220),
            thumbnailUrl: sanitizeYouTubeImageUrl(meta.avatar?.thumbnails?.[0]?.url),
            subscriberText: '',
            videoCountText: '',
            url: `https://www.youtube.com/channel/${meta.externalId}`,
          });
        }
      }
    } catch {
      // continue to search query fallback
    }
  }

  const searchResp = await fetch(
    `https://www.youtube.com/results?search_query=${encodeURIComponent(parsedInput.raw)}&sp=EgIQAg%3D%3D`,
    { headers: YT_WEB_HEADERS },
  );
  if (searchResp.ok) {
    const html = await searchResp.text();
    extractInnertubeFromHtml(html);
    const data = extractYtInitialData(html);

    const walkChannels = (node: unknown): void => {
      if (!node || typeof node !== 'object' || results.length >= 12) return;
      if (Array.isArray(node)) {
        for (const item of node) walkChannels(item);
        return;
      }
      const obj = node as Record<string, unknown>;
      if (obj.channelRenderer && typeof obj.channelRenderer === 'object') {
        const cr = obj.channelRenderer as {
          channelId?: string;
          title?: unknown;
          descriptionSnippet?: unknown;
          subscriberCountText?: unknown;
          videoCountText?: unknown;
          thumbnail?: { thumbnails?: Array<{ url?: string }> };
          navigationEndpoint?: { commandMetadata?: { webCommandMetadata?: { url?: string } } };
        };
        const chId = cr.channelId || '';
        if (/^UC[a-zA-Z0-9_-]{18,32}$/.test(chId) && !seenIds.has(chId)) {
          seenIds.add(chId);
          const subField = readYtText(cr.subscriberCountText);
          const vidField = readYtText(cr.videoCountText);
          const navUrl = cr.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
          const handleCandidate = navUrl.startsWith('/@')
            ? navUrl.slice(1)
            : subField.startsWith('@')
              ? subField
              : '';
          const subscriberText = subField.toLowerCase().includes('subscriber')
            ? subField
            : vidField.toLowerCase().includes('subscriber')
              ? vidField
              : '';
          const videoCountText = vidField.toLowerCase().includes('video')
            ? vidField
            : subField.toLowerCase().includes('video')
              ? subField
              : '';
          const thumbs = cr.thumbnail?.thumbnails || [];
          results.push({
            channelId: chId,
            title: readYtText(cr.title) || chId,
            handle: handleCandidate,
            description: readYtText(cr.descriptionSnippet).slice(0, 220),
            thumbnailUrl: sanitizeYouTubeImageUrl(thumbs[thumbs.length - 1]?.url || thumbs[0]?.url),
            subscriberText,
            videoCountText,
            url: `https://www.youtube.com/channel/${chId}`,
          });
        }
        return;
      }
      for (const val of Object.values(obj)) {
        walkChannels(val);
      }
    };

    if (data) walkChannels(data);
  }

  return results;
}

export async function fetchPublicChannelVideos(
  options: {
    channelId?: string;
    handle?: string;
    continuation?: string;
    maxPages?: number;
  },
  accessToken?: string,
): Promise<{
  channel: YouTubeChannelSearchResult | null;
  videos: NormalizedVideo[];
  nextContinuation: string | null;
}> {
  const safeChannelId =
    options.channelId && /^UC[a-zA-Z0-9_-]{18,32}$/.test(options.channelId.trim())
      ? options.channelId.trim()
      : undefined;
  const safeHandle =
    options.handle && /^@[a-zA-Z0-9._-]{2,64}$/.test(options.handle.trim())
      ? options.handle.trim()
      : undefined;

  if (!safeChannelId && !safeHandle) {
    throw new Error('Please provide a valid YouTube channel ID or @handle.');
  }

  const maxPages = Math.min(Math.max(Math.floor(options.maxPages ?? 3), 1), 6);
  const apiKey = process.env['YOUTUBE_API_KEY'] || '';
  const isApiContinuation = options.continuation?.startsWith('ytapi:');

  // 1. Official YouTube Data API v3 when OAuth token or YOUTUBE_API_KEY is available
  if ((accessToken || apiKey) && (!options.continuation || isApiContinuation)) {
    const chParams = new URLSearchParams({
      part: 'snippet,contentDetails,statistics',
    });
    if (safeChannelId) chParams.set('id', safeChannelId);
    else if (safeHandle) chParams.set('forHandle', safeHandle);
    if (!accessToken && apiKey) chParams.set('key', apiKey);

    const chData = await ytFetchJson<YtChannelResponse>(
      `https://www.googleapis.com/youtube/v3/channels?${chParams.toString()}`,
      accessToken,
    );
    const ch = chData.items?.[0];
    if (!ch) {
      throw new Error('Could not find that YouTube channel.');
    }

    const channelSummary: YouTubeChannelSearchResult = {
      channelId: ch.id,
      title: ch.snippet?.title || 'YouTube Channel',
      handle: ch.snippet?.customUrl || safeHandle || '',
      description: '',
      thumbnailUrl: sanitizeYouTubeImageUrl(
        ch.snippet?.thumbnails?.high?.url ||
          ch.snippet?.thumbnails?.medium?.url ||
          ch.snippet?.thumbnails?.default?.url,
      ),
      subscriberText: ch.statistics?.subscriberCount
        ? `${Number(ch.statistics.subscriberCount).toLocaleString()} subscribers`
        : '',
      videoCountText: ch.statistics?.videoCount
        ? `${Number(ch.statistics.videoCount).toLocaleString()} videos`
        : '',
      url: `https://www.youtube.com/channel/${ch.id}`,
    };

    const uploadsPlaylistId = ch.contentDetails?.relatedPlaylists?.uploads || '';
    if (!uploadsPlaylistId) {
      return { channel: channelSummary, videos: [], nextContinuation: null };
    }

    const rawItems: NonNullable<YtPlaylistItemsResponse['items']> = [];
    let pageToken: string | undefined = isApiContinuation
      ? options.continuation!.slice('ytapi:'.length)
      : undefined;
    let pagesFetched = 0;

    while (pagesFetched < maxPages) {
      const plParams = new URLSearchParams({
        part: 'snippet,contentDetails,status',
        playlistId: uploadsPlaylistId,
        maxResults: '50',
      });
      if (pageToken) plParams.set('pageToken', pageToken);
      if (!accessToken && apiKey) plParams.set('key', apiKey);

      const page = await ytFetchJson<YtPlaylistItemsResponse>(
        `https://www.googleapis.com/youtube/v3/playlistItems?${plParams.toString()}`,
        accessToken,
      );
      pagesFetched += 1;
      if (page.items?.length) rawItems.push(...page.items);
      if (!page.nextPageToken) {
        pageToken = undefined;
        break;
      }
      pageToken = page.nextPageToken;
    }

    const videoIds = rawItems
      .map((item) => item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '')
      .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));

    const detailsMap = new Map<string, NonNullable<YtVideosResponse['items']>[number]>();
    for (let i = 0; i < videoIds.length; i += 50) {
      const batch = videoIds.slice(i, i + 50);
      const vParams = new URLSearchParams({
        part: 'snippet,contentDetails,status',
        id: batch.join(','),
      });
      if (!accessToken && apiKey) vParams.set('key', apiKey);
      const details = await ytFetchJson<YtVideosResponse>(
        `https://www.googleapis.com/youtube/v3/videos?${vParams.toString()}`,
        accessToken,
      );
      for (const v of details.items || []) detailsMap.set(v.id, v);
    }

    const videos: NormalizedVideo[] = [];
    const seen = new Set<string>();
    for (const item of rawItems) {
      const vidId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
      if (!vidId || seen.has(vidId)) continue;
      seen.add(vidId);
      const detail = detailsMap.get(vidId);
      const privacy = detail?.status?.privacyStatus || item.status?.privacyStatus || 'public';
      if (privacy === 'private') continue;
      const embeddable = detail?.status?.embeddable ?? true;
      const { formatted: duration, seconds: durationSeconds } = parseIso8601Duration(
        detail?.contentDetails?.duration,
      );
      const liveStatus = detail?.snippet?.liveBroadcastContent || 'none';
      const thumb =
        detail?.snippet?.thumbnails?.high?.url ||
        detail?.snippet?.thumbnails?.medium?.url ||
        item.snippet?.thumbnails?.high?.url ||
        `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`;

      videos.push({
        youtubeId: vidId,
        title: (detail?.snippet?.title || item.snippet?.title || 'Untitled Video').slice(0, 300),
        description: (detail?.snippet?.description || item.snippet?.description || '').slice(0, 2000),
        channelId: ch.id,
        channelTitle: channelSummary.title,
        thumbnailUrl: sanitizeYouTubeImageUrl(thumb) || `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${vidId}`,
        duration,
        durationSeconds,
        publishedAt:
          detail?.snippet?.publishedAt ||
          item.contentDetails?.videoPublishedAt ||
          item.snippet?.publishedAt ||
          '',
        videoType:
          liveStatus === 'live' || liveStatus === 'upcoming'
            ? 'live'
            : durationSeconds > 0 && durationSeconds <= 60
              ? 'short'
              : 'video',
        availability: embeddable ? 'available' : 'non_embeddable',
        embeddable,
      });
    }

    return {
      channel: channelSummary,
      videos,
      nextContinuation: pageToken ? `ytapi:${pageToken}` : null,
    };
  }

  // 2. Public YouTube channel browse + continuation fallback
  let channelSummary: YouTubeChannelSearchResult | null = null;
  const collected: NormalizedVideo[] = [];
  const seenIds = new Set<string>();
  let nextContinuation: string | null =
    options.continuation && !isApiContinuation ? options.continuation : null;

  let innertube = cachedInnertubeConfig;

  const ensureInnertubeConfig = async () => {
    if (innertube && Date.now() - innertube.fetchedAt < 30 * 60_000) {
      return innertube;
    }
    const baseUrl = safeChannelId
      ? `https://www.youtube.com/channel/${encodeURIComponent(safeChannelId)}/videos`
      : `https://www.youtube.com/${encodeURIComponent(safeHandle!)}/videos`;
    const r = await fetch(baseUrl, { headers: YT_WEB_HEADERS });
    if (r.ok) {
      const html = await r.text();
      const parsed = extractInnertubeFromHtml(html);
      if (parsed) {
        innertube = { ...parsed, fetchedAt: Date.now() };
        return innertube;
      }
    }
    return null;
  };

  let pagesDone = 0;

  if (!nextContinuation) {
    const tabUrl = safeChannelId
      ? `https://www.youtube.com/channel/${encodeURIComponent(safeChannelId)}/videos`
      : `https://www.youtube.com/${encodeURIComponent(safeHandle!)}/videos`;

    const resp = await fetch(tabUrl, { headers: YT_WEB_HEADERS });
    if (!resp.ok) {
      throw new Error(`Could not load channel page from YouTube (${resp.status}).`);
    }
    const html = await resp.text();
    const cfg = extractInnertubeFromHtml(html);
    if (cfg) {
      innertube = { ...cfg, fetchedAt: Date.now() };
    }
    const initialData = extractYtInitialData(html) as {
      metadata?: {
        channelMetadataRenderer?: {
          externalId?: string;
          title?: string;
          description?: string;
          vanityChannelUrl?: string;
          avatar?: { thumbnails?: Array<{ url?: string }> };
        };
      };
      contents?: {
        twoColumnBrowseResultsRenderer?: {
          tabs?: Array<{
            tabRenderer?: { title?: string; selected?: boolean; content?: unknown };
          }>;
        };
      };
    } | null;

    const meta = initialData?.metadata?.channelMetadataRenderer;
    const resolvedId = meta?.externalId || safeChannelId || '';
    const resolvedTitle = meta?.title || safeHandle || resolvedId || 'YouTube Channel';
    const vanity = meta?.vanityChannelUrl?.split('/').pop() || safeHandle || '';

    if (resolvedId) {
      channelSummary = {
        channelId: resolvedId,
        title: resolvedTitle,
        handle: vanity.startsWith('@') ? vanity : '',
        description: (meta?.description || '').slice(0, 220),
        thumbnailUrl: sanitizeYouTubeImageUrl(meta?.avatar?.thumbnails?.[0]?.url),
        subscriberText: '',
        videoCountText: '',
        url: `https://www.youtube.com/channel/${resolvedId}`,
      };
    }

    const tabs = initialData?.contents?.twoColumnBrowseResultsRenderer?.tabs || [];
    const selectedTab = tabs.find(
      (t) => t.tabRenderer?.selected || t.tabRenderer?.title === 'Videos',
    );
    const extracted = extractVideosFromBrowseNode(
      selectedTab?.tabRenderer?.content || initialData,
      resolvedId,
      resolvedTitle,
      'video',
    );

    for (const v of extracted.videos) {
      if (!seenIds.has(v.youtubeId)) {
        seenIds.add(v.youtubeId);
        collected.push(v);
      }
    }
    nextContinuation = extracted.continuation;
    pagesDone = 1;
  }

  while (nextContinuation && pagesDone < maxPages) {
    const cfg = await ensureInnertubeConfig();
    if (!cfg) break;

    const browseResp = await fetch(
      `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': YT_WEB_HEADERS['User-Agent'],
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB',
              clientVersion: cfg.clientVersion,
              hl: 'en',
              gl: 'US',
            },
          },
          continuation: nextContinuation,
        }),
      },
    );

    if (!browseResp.ok) break;
    let browseJson: Record<string, unknown>;
    try {
      browseJson = JSON.parse(await browseResp.text()) as Record<string, unknown>;
    } catch {
      break;
    }
    const extracted = extractVideosFromBrowseNode(
      browseJson,
      channelSummary?.channelId || safeChannelId || '',
      channelSummary?.title || safeHandle || 'YouTube Channel',
      'video',
    );

    for (const v of extracted.videos) {
      if (!seenIds.has(v.youtubeId)) {
        seenIds.add(v.youtubeId);
        collected.push(v);
      }
    }
    nextContinuation = extracted.continuation;
    pagesDone += 1;
  }

  // Fallback to Shorts tab or official RSS feed if /videos yielded 0 videos
  if (!options.continuation && collected.length === 0 && (channelSummary?.channelId || safeChannelId)) {
    const cid = channelSummary?.channelId || safeChannelId!;
    try {
      const shortsResp = await fetch(
        `https://www.youtube.com/channel/${encodeURIComponent(cid)}/shorts`,
        { headers: YT_WEB_HEADERS },
      );
      if (shortsResp.ok) {
        const shortsHtml = await shortsResp.text();
        const shortsData = extractYtInitialData(shortsHtml);
        if (shortsData) {
          const extShorts = extractVideosFromBrowseNode(
            shortsData,
            cid,
            channelSummary?.title || 'YouTube Channel',
            'short',
          );
          for (const v of extShorts.videos) {
            if (!seenIds.has(v.youtubeId)) {
              seenIds.add(v.youtubeId);
              collected.push(v);
            }
          }
        }
      }
    } catch {
      // ignore fallback error
    }
  }

  if (!options.continuation && collected.length === 0 && (channelSummary?.channelId || safeChannelId)) {
    const cid = channelSummary?.channelId || safeChannelId!;
    try {
      const rssResp = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cid)}`,
        { headers: YT_WEB_HEADERS },
      );
      if (rssResp.ok) {
        const xml = await rssResp.text();
        const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
        let match: RegExpExecArray | null;
        while ((match = entryRegex.exec(xml)) !== null) {
          const entry = match[1];
          const vidId = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim() || '';
          if (!/^[a-zA-Z0-9_-]{11}$/.test(vidId) || seenIds.has(vidId)) continue;
          seenIds.add(vidId);
          const rawTitle = entry.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() || `YouTube Video (${vidId})`;
          const decodedTitle = rawTitle
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&#39;/g, "'");
          const published = entry.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() || '';
          const thumb = entry.match(/<media:thumbnail[^>]+url="([^"]+)"/)?.[1] || '';
          collected.push({
            youtubeId: vidId,
            title: decodedTitle.slice(0, 300),
            description: '',
            channelId: cid,
            channelTitle: channelSummary?.title || 'YouTube Channel',
            thumbnailUrl: sanitizeYouTubeImageUrl(thumb) || `https://i.ytimg.com/vi/${vidId}/hqdefault.jpg`,
            url: `https://www.youtube.com/watch?v=${vidId}`,
            duration: '',
            durationSeconds: 0,
            publishedAt: published,
            videoType: 'video',
            availability: 'available',
            embeddable: true,
          });
        }
      }
    } catch {
      // ignore RSS fallback error
    }
  }

  return {
    channel: channelSummary,
    videos: collected,
    nextContinuation,
  };
}

