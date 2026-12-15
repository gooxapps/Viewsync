import { authFetch, readJsonResponse } from './firebase.ts';
import { extractYouTubeVideoId } from './youtubeUrl.ts';
import type { LibraryVideo } from '../types/viewsync.ts';

export type ResolvedVideoPayload = Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>;

export interface ResolveApiItem {
  input: string;
  youtubeId: string | null;
  status: 'resolved' | 'invalid_url' | 'private_or_unavailable' | 'non_embeddable';
  reason?: string;
  video?: ResolvedVideoPayload;
}

export interface ChannelSearchHitPayload {
  channelId: string;
  title: string;
  handle: string;
  description: string;
  thumbnailUrl: string;
  subscriberText: string;
  videoCountText: string;
  url: string;
}

export interface ChannelVideosPayload {
  channel: ChannelSearchHitPayload | null;
  videos: Array<Omit<ResolvedVideoPayload, 'source'> & { source?: 'channel' | 'external' }>;
  nextContinuation: string | null;
}

function shouldFallbackFromResponse(resp: Response): boolean {
  if (resp.status === 404 || resp.status === 502 || resp.status === 503 || resp.status === 504) {
    return true;
  }
  const contentType = resp.headers.get('content-type') || '';
  return !contentType.includes('application/json');
}

function detectVideoType(rawUrl: string): 'video' | 'short' | 'live' {
  const lower = rawUrl.toLowerCase();
  if (lower.includes('/shorts/')) return 'short';
  if (lower.includes('/live/')) return 'live';
  return 'video';
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 8000): Promise<{ ok: boolean; status: number; data: T | null }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: controller.signal });
    const text = await resp.text();
    let data: T | null = null;
    try {
      data = text ? (JSON.parse(text) as T) : null;
    } catch {
      data = null;
    }
    return { ok: resp.ok, status: resp.status, data };
  } finally {
    window.clearTimeout(timer);
  }
}

async function resolveSingleUrlClientSide(rawUrl: string): Promise<ResolveApiItem> {
  const youtubeId = extractYouTubeVideoId(rawUrl);
  if (!youtubeId) {
    return {
      input: rawUrl,
      youtubeId: null,
      status: 'invalid_url',
      reason: 'Not a valid YouTube video URL.',
    };
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
  const videoType = detectVideoType(rawUrl);
  const fallbackThumb = `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`;

  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const oembed = await fetchJsonWithTimeout<{
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
    }>(oembedUrl);

    if (oembed.ok && oembed.data?.title) {
      return {
        input: rawUrl,
        youtubeId,
        status: 'resolved',
        video: {
          youtubeId,
          title: oembed.data.title,
          description: '',
          channelId: '',
          channelTitle: oembed.data.author_name || 'YouTube',
          thumbnailUrl: oembed.data.thumbnail_url || fallbackThumb,
          url: canonicalUrl,
          duration: '',
          durationSeconds: 0,
          publishedAt: '',
          videoType,
          availability: 'available',
          embeddable: true,
          source: 'external',
        },
      };
    }

    if (oembed.status === 401 || oembed.status === 403) {
      const noembed = await fetchJsonWithTimeout<{
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
        error?: string;
      }>(`https://noembed.com/embed?url=${encodeURIComponent(canonicalUrl)}`).catch(() => null);

      return {
        input: rawUrl,
        youtubeId,
        status: 'non_embeddable',
        reason: 'Video owner disabled playback on external sites.',
        video: noembed?.data?.title
          ? {
              youtubeId,
              title: noembed.data.title,
              description: '',
              channelId: '',
              channelTitle: noembed.data.author_name || 'YouTube',
              thumbnailUrl: noembed.data.thumbnail_url || fallbackThumb,
              url: canonicalUrl,
              duration: '',
              durationSeconds: 0,
              publishedAt: '',
              videoType,
              availability: 'non_embeddable',
              embeddable: false,
              source: 'external',
            }
          : undefined,
      };
    }

    if (oembed.status === 404) {
      return {
        input: rawUrl,
        youtubeId,
        status: 'private_or_unavailable',
        reason: 'Video is private, deleted, or does not exist.',
      };
    }
  } catch {
    // Fall through to noembed / direct ID fallback
  }

  try {
    const noembed = await fetchJsonWithTimeout<{
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
      error?: string;
    }>(`https://noembed.com/embed?url=${encodeURIComponent(canonicalUrl)}`);

    if (noembed.ok && noembed.data?.title) {
      return {
        input: rawUrl,
        youtubeId,
        status: 'resolved',
        video: {
          youtubeId,
          title: noembed.data.title,
          description: '',
          channelId: '',
          channelTitle: noembed.data.author_name || 'YouTube',
          thumbnailUrl: noembed.data.thumbnail_url || fallbackThumb,
          url: canonicalUrl,
          duration: '',
          durationSeconds: 0,
          publishedAt: '',
          videoType,
          availability: 'available',
          embeddable: true,
          source: 'external',
        },
      };
    }
  } catch {
    // Network/CORS blocked: still return playable video metadata from valid ID
  }

  return {
    input: rawUrl,
    youtubeId,
    status: 'resolved',
    video: {
      youtubeId,
      title: `YouTube Video (${youtubeId})`,
      description: '',
      channelId: '',
      channelTitle: 'YouTube',
      thumbnailUrl: fallbackThumb,
      url: canonicalUrl,
      duration: '',
      durationSeconds: 0,
      publishedAt: '',
      videoType,
      availability: 'available',
      embeddable: true,
      source: 'external',
    },
  };
}

async function resolveUrlsClientSideBatch(urls: string[]): Promise<ResolveApiItem[]> {
  const results = new Array<ResolveApiItem>(urls.length);
  const CONCURRENCY = 6;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < urls.length) {
      const idx = nextIdx++;
      results[idx] = await resolveSingleUrlClientSide(urls[idx]);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, urls.length) }, () => worker()),
  );
  return results;
}

export async function resolveYouTubeUrlsWithFallback(urls: string[]): Promise<ResolveApiItem[]> {
  try {
    const resp = await authFetch('/api/videos/resolve', {
      method: 'POST',
      body: JSON.stringify({ urls }),
    });

    if (shouldFallbackFromResponse(resp)) {
      return resolveUrlsClientSideBatch(urls);
    }

    const data = await readJsonResponse<{ results?: ResolveApiItem[]; error?: string }>(resp);
    if (!resp.ok || !data.results) {
      throw new Error(data.error || 'Could not resolve this YouTube link.');
    }
    return data.results;
  } catch (err) {
    if (err instanceof TypeError) {
      return resolveUrlsClientSideBatch(urls);
    }
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('HTTP 404') || msg.includes('Unexpected non-JSON response')) {
      return resolveUrlsClientSideBatch(urls);
    }
    throw err;
  }
}

function extractChannelIdFromInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^UC[a-zA-Z0-9_-]{22}$/.test(trimmed)) {
    return trimmed;
  }
  const match = trimmed.match(/youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})/i);
  return match ? match[1] : null;
}

interface Rss2JsonResponse {
  status?: string;
  feed?: {
    title?: string;
    link?: string;
    author?: string;
  };
  items?: Array<{
    title?: string;
    pubDate?: string;
    link?: string;
    guid?: string;
    author?: string;
    thumbnail?: string;
    description?: string;
  }>;
}

async function fetchChannelRssClientSide(channelId: string): Promise<ChannelVideosPayload> {
  const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`;
  const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feedUrl)}`;
  const res = await fetchJsonWithTimeout<Rss2JsonResponse>(apiUrl, 10_000);

  if (!res.ok || res.data?.status !== 'ok' || !Array.isArray(res.data.items)) {
    throw new Error('Could not load videos for this channel.');
  }

  const channelTitle = res.data.feed?.title || res.data.feed?.author || 'YouTube Channel';
  const videos: ChannelVideosPayload['videos'] = [];

  for (const item of res.data.items) {
    const guidMatch = item.guid?.match(/yt:video:([a-zA-Z0-9_-]{11})/);
    const linkId = item.link ? extractYouTubeVideoId(item.link) : null;
    const youtubeId = guidMatch?.[1] || linkId;
    if (!youtubeId) continue;

    const cleanDesc = (item.description || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);

    videos.push({
      youtubeId,
      title: item.title || `YouTube Video (${youtubeId})`,
      description: cleanDesc,
      channelId,
      channelTitle: item.author || channelTitle,
      thumbnailUrl: item.thumbnail || `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${youtubeId}`,
      duration: '',
      durationSeconds: 0,
      publishedAt: item.pubDate ? new Date(item.pubDate.replace(' ', 'T') + 'Z').toISOString() : '',
      videoType: item.link?.includes('/shorts/') ? 'short' : 'video',
      availability: 'available',
      embeddable: true,
      source: 'external',
    });
  }

  return {
    channel: {
      channelId,
      title: channelTitle,
      handle: '',
      description: '',
      thumbnailUrl: videos[0]?.thumbnailUrl || '',
      subscriberText: '',
      videoCountText: videos.length > 0 ? `${videos.length} latest` : '',
      url: `https://www.youtube.com/channel/${channelId}`,
    },
    videos,
    nextContinuation: null,
  };
}

export async function searchYouTubeChannelsWithFallback(
  query: string,
): Promise<ChannelSearchHitPayload[]> {
  try {
    const resp = await authFetch(
      `/api/youtube/channels/search?q=${encodeURIComponent(query)}`,
    );

    if (shouldFallbackFromResponse(resp)) {
      const channelId = extractChannelIdFromInput(query);
      if (channelId) {
        const rssData = await fetchChannelRssClientSide(channelId);
        if (rssData.channel) {
          return [rssData.channel];
        }
      }
      throw new Error(
        'Channel search by name requires the ViewSync server (/api returned HTTP 404). Paste a YouTube channel ID (UC...) or switch to Paste Links to load any video URL directly.',
      );
    }

    const data = await readJsonResponse<{
      channels?: ChannelSearchHitPayload[];
      error?: string;
    }>(resp);
    if (!resp.ok || !data.channels) {
      throw new Error(data.error || 'Channel search failed.');
    }
    return data.channels;
  } catch (err) {
    if (err instanceof TypeError) {
      const channelId = extractChannelIdFromInput(query);
      if (channelId) {
        const rssData = await fetchChannelRssClientSide(channelId);
        if (rssData.channel) return [rssData.channel];
      }
      throw new Error(
        'Unable to reach channel search API. Paste a YouTube channel ID (UC...) or paste video links directly in Paste Links.',
      );
    }
    throw err;
  }
}

export async function fetchChannelVideosWithFallback(params: {
  channelId?: string;
  handle?: string;
  continuation?: string;
  maxPages?: number;
}): Promise<ChannelVideosPayload> {
  try {
    const resp = await authFetch('/api/youtube/channels/videos', {
      method: 'POST',
      body: JSON.stringify(params),
    });

    if (shouldFallbackFromResponse(resp)) {
      if (params.channelId && params.channelId.startsWith('UC') && !params.continuation) {
        return fetchChannelRssClientSide(params.channelId);
      }
      throw new Error(
        'Channel video browser requires the ViewSync server (/api returned HTTP 404). Paste video links directly in Paste Links to load them immediately.',
      );
    }

    const data = await readJsonResponse<{
      channel?: ChannelSearchHitPayload | null;
      videos?: ChannelVideosPayload['videos'];
      nextContinuation?: string | null;
      error?: string;
    }>(resp);

    if (!resp.ok || !data.videos) {
      throw new Error(data.error || 'Could not load videos for this channel.');
    }

    return {
      channel: data.channel ?? null,
      videos: data.videos,
      nextContinuation: data.nextContinuation ?? null,
    };
  } catch (err) {
    if (err instanceof TypeError && params.channelId?.startsWith('UC') && !params.continuation) {
      return fetchChannelRssClientSide(params.channelId);
    }
    throw err;
  }
}
