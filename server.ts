import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { createServer as createViteServer } from 'vite';
import { WebSocketServer, WebSocket, type RawData } from 'ws';
import { adminAuth } from './server/firebaseAdmin.ts';
import { createCloudRouter } from './server/cloudRoutes.ts';
import { decryptProviderSecret, verifyAndConsumeVncTicket } from './server/cloudCrypto.ts';
import { getProviderWithSecret } from './server/cloudStore.ts';
import { instaboxProvider } from './server/cloud/instaboxProvider.ts';
import {
  STATE_COOKIE_NAME,
  YT_SESSION_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteYouTubeSession,
  getRedirectUri,
  getYouTubeSession,
  isAllowedRequestOrigin,
  renderOAuthCallbackHtml,
  saveYouTubeSession,
} from './server/oauthHelpers.ts';
import {
  ensureFreshYouTubeAccessToken,
  fetchAuthorizedChannelAndUploads,
  fetchPublicChannelVideos,
  resolveExternalYouTubeUrls,
  searchYouTubeChannels,
} from './server/youtubeService.ts';

dotenv.config();

interface AuthRequest extends Request {
  user?: DecodedIdToken;
  workspaceOwnerId?: string;
}

const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const GUEST_COOKIE_NAME = 'viewsync_guest_id';

// Simple sliding-window rate limiter per IP (120 req/min)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(req: Request, res: Response, next: NextFunction): void {
  const key = req.ip || 'unknown';
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || entry.resetAt <= now) {
    if (rateBuckets.size > 5000) rateBuckets.clear();
    rateBuckets.set(key, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  if (entry.count >= 120) {
    res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    return;
  }
  entry.count += 1;
  next();
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api', rateLimit);

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

async function resolveWorkspaceOwner(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      try {
        const decoded = await adminAuth.verifyIdToken(token);
        req.user = decoded;
        req.workspaceOwnerId = `fb_${decoded.uid}`;
        next();
        return;
      } catch (err) {
        console.error('Firebase token verification error:', err);
        res.status(401).json({ error: 'Unauthorized: Invalid or expired authentication token' });
        return;
      }
    }
  }

  // No login required: bind session to a secure HttpOnly guest cookie
  let guestId = req.cookies?.[GUEST_COOKIE_NAME] as string | undefined;
  if (!guestId || !/^[a-f0-9]{32,64}$/.test(guestId)) {
    guestId = crypto.randomBytes(24).toString('hex');
    res.cookie(GUEST_COOKIE_NAME, guestId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });
  }
  req.workspaceOwnerId = `guest_${guestId}`;
  next();
}

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Controlled Network Speed & Latency Probe Endpoints
app.get('/api/network/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.json({ ok: true, serverTime: Date.now() });
});

app.head('/api/network/ping', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.status(204).end();
});

app.get('/api/network/download', (req, res) => {
  const requestedRaw = Number(req.query['bytes'] ?? 512 * 1024);
  const sizeBytes = Number.isFinite(requestedRaw)
    ? Math.min(Math.max(Math.floor(requestedRaw), 1024), 2 * 1024 * 1024)
    : 512 * 1024;

  // Deterministic pseudo-random buffer avoids transparent gzip inflation while staying fast
  const payload = crypto.randomBytes(sizeBytes);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Length', String(payload.byteLength));
  res.send(payload);
});

app.post(
  '/api/network/upload',
  express.raw({ type: 'application/octet-stream', limit: '2mb' }),
  (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    const receivedBytes = Buffer.isBuffer(req.body) ? req.body.byteLength : 0;
    res.json({ ok: true, receivedBytes, serverTime: Date.now() });
  },
);

app.get('/api/youtube/config-status', (_req, res) => {
  const oauthConfigured = Boolean(
    process.env['GOOGLE_CLIENT_ID'] && process.env['GOOGLE_CLIENT_SECRET'],
  );
  const apiKeyConfigured = Boolean(process.env['YOUTUBE_API_KEY']);
  res.json({
    oauthConfigured,
    apiKeyConfigured,
    callbackUrl: getRedirectUri('/auth/callback'),
  });
});

app.get('/api/youtube/auth/url', resolveWorkspaceOwner, (req: AuthRequest, res) => {
  const clientId = process.env['GOOGLE_CLIENT_ID'];
  const clientSecret = process.env['GOOGLE_CLIENT_SECRET'];
  if (!clientId || !clientSecret) {
    res.status(400).json({
      error:
        'YouTube OAuth credentials are not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Settings > Secrets.',
      needsSetup: true,
      callbackUrl: getRedirectUri('/auth/callback'),
    });
    return;
  }

  const { state, nonce } = createOAuthState(req.workspaceOwnerId!);
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri('/auth/callback'),
    response_type: 'code',
    scope: YOUTUBE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  });

  res.json({ url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const oauthError = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

  const stateCheck = consumeOAuthState(state, stateNonce);
  if (oauthError || !code || !stateCheck.valid || !stateCheck.ownerUid) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, oauthError || 'Invalid or expired OAuth state'));
    return;
  }

  try {
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: process.env['GOOGLE_CLIENT_ID'] || '',
        client_secret: process.env['GOOGLE_CLIENT_SECRET'] || '',
        redirect_uri: getRedirectUri('/auth/callback'),
        grant_type: 'authorization_code',
      }),
    });

    const tokenText = await tokenResp.text();
    let tokenData: {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    try {
      tokenData = JSON.parse(tokenText);
    } catch {
      throw new Error('Invalid response received from Google OAuth token endpoint.');
    }

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveYouTubeSession(sessionId, {
      ownerUid: stateCheck.ownerUid,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
    });

    res.cookie(YT_SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000,
    });

    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('YouTube OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Failed to exchange YouTube authorization code.'));
  }
});

app.get('/api/youtube/status', resolveWorkspaceOwner, (req: AuthRequest, res) => {
  const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
  const session = getYouTubeSession(sid, req.workspaceOwnerId);
  res.json({
    connected: Boolean(session),
    expiresAt: session?.expiresAt,
    hasRefreshToken: Boolean(session?.refreshToken),
  });
});

app.post('/api/youtube/sync', resolveWorkspaceOwner, async (req: AuthRequest, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
  const session = getYouTubeSession(sid, req.workspaceOwnerId);
  if (!sid || !session) {
    res.status(401).json({
      error: 'YouTube channel session not connected or expired. Please reconnect your YouTube channel.',
      needsReconnect: true,
    });
    return;
  }

  try {
    const accessToken = await ensureFreshYouTubeAccessToken(sid, session);
    const maxPagesRaw = Number(req.body?.maxPages ?? 50);
    const maxPages = Number.isFinite(maxPagesRaw) ? Math.min(Math.max(maxPagesRaw, 1), 100) : 50;

    const result = await fetchAuthorizedChannelAndUploads(accessToken, maxPages);
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to synchronize YouTube channel';
    console.error('YouTube sync failed:', err);
    const status = message.includes('YOUTUBE_TOKEN_EXPIRED') || message.includes('401') ? 401 : 500;
    res.status(status).json({
      error: message,
      needsReconnect: status === 401,
    });
  }
});

app.post('/api/youtube/disconnect', resolveWorkspaceOwner, async (req: AuthRequest, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
  const session = getYouTubeSession(sid, req.workspaceOwnerId);

  if (session?.accessToken) {
    try {
      await fetch(
        `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(session.accessToken)}`,
        { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
    } catch {
      // Ignore upstream revoke errors so local disconnect always completes
    }
  }

  deleteYouTubeSession(sid);
  res.clearCookie(YT_SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ disconnected: true });
});

app.post('/api/videos/resolve', resolveWorkspaceOwner, async (req: AuthRequest, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const urlsInput = req.body?.urls;
  if (!Array.isArray(urlsInput) || urlsInput.length === 0) {
    res.status(400).json({ error: 'Please provide at least one YouTube URL.' });
    return;
  }

  const urls = urlsInput
    .filter((u): u is string => typeof u === 'string')
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 200);

  if (urls.length === 0) {
    res.status(400).json({ error: 'No valid link strings provided.' });
    return;
  }

  try {
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const session = getYouTubeSession(sid, req.workspaceOwnerId);
    let accessToken: string | undefined;
    if (sid && session) {
      try {
        accessToken = await ensureFreshYouTubeAccessToken(sid, session);
      } catch {
        accessToken = undefined;
      }
    }

    const results = await resolveExternalYouTubeUrls(urls, accessToken);
    res.json({ results });
  } catch (err) {
    console.error('External video resolution error:', err);
    res.status(500).json({ error: 'Failed to resolve YouTube links. Please try again.' });
  }
});

app.get('/api/youtube/channels/search', resolveWorkspaceOwner, async (req: AuthRequest, res) => {
  const q = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  if (!q) {
    res.status(400).json({ error: 'Please enter a YouTube channel name, @handle, or channel link.' });
    return;
  }
  if (q.length > 180) {
    res.status(400).json({ error: 'Search query is too long.' });
    return;
  }

  try {
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const session = getYouTubeSession(sid, req.workspaceOwnerId);
    let accessToken: string | undefined;
    if (sid && session) {
      try {
        accessToken = await ensureFreshYouTubeAccessToken(sid, session);
      } catch {
        accessToken = undefined;
      }
    }

    const channels = await searchYouTubeChannels(q, accessToken);
    res.json({ channels });
  } catch (err) {
    console.error('YouTube channel search error:', err);
    res.status(500).json({ error: 'Failed to search YouTube channels. Please try again.' });
  }
});

app.post('/api/youtube/channels/videos', resolveWorkspaceOwner, async (req: AuthRequest, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }

  const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : undefined;
  const handle = typeof req.body?.handle === 'string' ? req.body.handle.trim() : undefined;
  const continuation =
    typeof req.body?.continuation === 'string' && req.body.continuation.length <= 2048
      ? req.body.continuation
      : undefined;
  const maxPagesRaw = Number(req.body?.maxPages ?? 3);
  const maxPages = Number.isFinite(maxPagesRaw) ? Math.min(Math.max(Math.floor(maxPagesRaw), 1), 6) : 3;

  if (!channelId && !handle) {
    res.status(400).json({ error: 'Please specify a YouTube channel ID or @handle.' });
    return;
  }

  try {
    const sid = req.cookies?.[YT_SESSION_COOKIE_NAME] as string | undefined;
    const session = getYouTubeSession(sid, req.workspaceOwnerId);
    let accessToken: string | undefined;
    if (sid && session) {
      try {
        accessToken = await ensureFreshYouTubeAccessToken(sid, session);
      } catch {
        accessToken = undefined;
      }
    }

    const payload = await fetchPublicChannelVideos(
      { channelId, handle, continuation, maxPages },
      accessToken,
    );
    res.json(payload);
  } catch (err) {
    console.error('Channel videos fetch error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to load videos from YouTube channel.',
    });
  }
});

app.use('/api/cloud', createCloudRouter(resolveWorkspaceOwner));

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  void _next;
  console.error('Unhandled /api error:', err);
  if (res.headersSent) return;
  const status =
    typeof (err as { status?: unknown })?.status === 'number'
      ? (err as { status: number }).status
      : 500;
  const message =
    err instanceof Error && err.message ? err.message : 'Unexpected server error.';
  res.status(status).json({ error: message });
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const desktopWss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    let ticket = '';
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      pathname = parsed.pathname;
      ticket = parsed.searchParams.get('ticket') || '';
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/api/cloud/desktop-ws') {
      return;
    }

    if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const ticketPayload = verifyAndConsumeVncTicket(ticket);
    if (!ticketPayload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const providerRow = getProviderWithSecret(ticketPayload.ownerId, 'instabox');
    if (!providerRow || providerRow.id !== ticketPayload.providerId) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    let apiKey: string;
    try {
      apiKey = decryptProviderSecret(providerRow.encryptedApiKey);
    } catch {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    desktopWss.handleUpgrade(req, socket, head, (clientWs) => {
      const upstreamWs = instaboxProvider.openVncSocket(apiKey, ticketPayload.machineId);
      const pendingFrames: Array<{ data: RawData; isBinary: boolean }> = [];
      let upstreamReady = false;

      const pingInterval = setInterval(() => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.ping();
        }
        if (upstreamWs.readyState === WebSocket.OPEN) {
          upstreamWs.ping();
        }
      }, 25_000);

      const closeBoth = () => {
        clearInterval(pingInterval);
        if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
          clientWs.close();
        }
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.close();
        }
      };

      upstreamWs.on('open', () => {
        upstreamReady = true;
        while (pendingFrames.length > 0) {
          const item = pendingFrames.shift()!;
          if (upstreamWs.readyState === WebSocket.OPEN) {
            upstreamWs.send(item.data, { binary: item.isBinary });
          }
        }
      });

      upstreamWs.on('message', (data, isBinary) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data, { binary: isBinary });
        }
      });

      clientWs.on('message', (data, isBinary) => {
        // Server-side viewOnly enforcement: drop RFB KeyEvent (4), PointerEvent (5), ClientCutText (6)
        if (ticketPayload.viewOnly && isBinary && Buffer.isBuffer(data) && data.length > 0) {
          const msgType = data[0];
          if (msgType === 4 || msgType === 5 || msgType === 6) {
            return;
          }
        }
        if (!upstreamReady || upstreamWs.readyState !== WebSocket.OPEN) {
          if (pendingFrames.length < 64) {
            pendingFrames.push({ data, isBinary });
          }
          return;
        }
        upstreamWs.send(data, { binary: isBinary });
      });

      upstreamWs.on('close', closeBoth);
      upstreamWs.on('error', closeBoth);
      clientWs.on('close', closeBoth);
      clientWs.on('error', closeBoth);
    });
  });

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`ViewSync server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
