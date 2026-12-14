import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const MAX_SESSIONS = 5000;

export interface PendingStateEntry {
  nonceHash: string;
  ownerUid: string;
  expiresAt: number;
}

export interface YouTubeSessionEntry {
  ownerUid: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  updatedAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __vsPendingStates?: Map<string, PendingStateEntry>;
  __vsYtSessions?: Map<string, YouTubeSessionEntry>;
};

const pendingStates = (globalStore.__vsPendingStates ??= new Map());
const ytSessions = (globalStore.__vsYtSessions ??= new Map());

export const STATE_COOKIE_NAME = 'viewsync_oauth_nonce';
export const YT_SESSION_COOKIE_NAME = 'viewsync_yt_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  try {
    return new URL(getAppUrl()).origin;
  } catch {
    return 'http://localhost:3000';
  }
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  reqHeaders?: Record<string, string | string[] | undefined>,
): boolean {
  if (!originHeader) return true; // Same-origin fetch without Origin header or server-side call
  const expected = getExpectedOrigin();
  if (originHeader === expected) return true;
  if (process.env['NODE_ENV'] !== 'production' && originHeader.startsWith('http://localhost:')) {
    return true;
  }
  if (reqHeaders) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      const rawFwdHost = reqHeaders['x-forwarded-host'];
      const fwdHost = (Array.isArray(rawFwdHost) ? rawFwdHost[0] : rawFwdHost)
        ?.split(',')[0]
        ?.trim()
        .toLowerCase();
      const rawHost = reqHeaders['host'];
      const host = (Array.isArray(rawHost) ? rawHost[0] : rawHost)?.trim().toLowerCase();
      if (originHost && (originHost === fwdHost || originHost === host)) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(ownerUid: string): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    ownerUid,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { valid: boolean; ownerUid?: string } {
  if (!incomingState || !cookieNonce) return { valid: false };
  const entry = pendingStates.get(incomingState);
  if (!entry) return { valid: false };
  pendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return { valid: false };

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  const match =
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf);

  return match ? { valid: true, ownerUid: entry.ownerUid } : { valid: false };
}

export function saveYouTubeSession(sessionId: string, entry: Omit<YouTubeSessionEntry, 'updatedAt'>): void {
  const now = Date.now();
  for (const [key, item] of ytSessions.entries()) {
    if (item.updatedAt + SESSION_TTL_MS <= now) ytSessions.delete(key);
  }
  while (ytSessions.size >= MAX_SESSIONS) {
    const oldestKey = ytSessions.keys().next().value;
    if (!oldestKey) break;
    ytSessions.delete(oldestKey);
  }
  ytSessions.set(sessionId, { ...entry, updatedAt: now });
}

export function getYouTubeSession(
  sessionId: string | undefined,
  expectedUid?: string,
): YouTubeSessionEntry | null {
  if (!sessionId) return null;
  const entry = ytSessions.get(sessionId);
  if (!entry) return null;
  if (entry.updatedAt + SESSION_TTL_MS <= Date.now()) {
    ytSessions.delete(sessionId);
    return null;
  }
  if (expectedUid && entry.ownerUid !== expectedUid) {
    return null;
  }
  return entry;
}

export function deleteYouTubeSession(sessionId: string | undefined): void {
  if (sessionId) ytSessions.delete(sessionId);
}

export function renderOAuthCallbackHtml(success: boolean, errorMessage?: string): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Authentication failed' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const statusText = success
    ? 'YouTube channel connected. This window will close automatically.'
    : 'Connection failed. You can close this window and return to ViewSync.';

  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>ViewSync Authorization</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #060B18; color: #E2E8F0; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
      .card { background: #0D162C; border: 1px solid #1E293B; border-radius: 12px; padding: 24px 28px; max-width: 380px; text-align: center; }
      p { margin: 0; font-size: 14px; line-height: 1.5; color: #94A3B8; }
    </style>
  </head>
  <body>
    <div class="card">
      <p>${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
