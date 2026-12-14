import crypto from 'node:crypto';

let cachedFallbackKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const configured = process.env['CLOUD_ENCRYPTION_KEY']?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured, 'utf8').digest();
  }
  if (!cachedFallbackKey) {
    cachedFallbackKey = crypto.randomBytes(32);
    console.warn(
      '[CloudCrypto] CLOUD_ENCRYPTION_KEY is not set; using an ephemeral in-memory key. Configure CLOUD_ENCRYPTION_KEY in Secrets so stored cloud provider credentials persist across server restarts.',
    );
  }
  return cachedFallbackKey;
}

export function isPersistentEncryptionConfigured(): boolean {
  const configured = process.env['CLOUD_ENCRYPTION_KEY']?.trim();
  return Boolean(configured && configured.length >= 16);
}

export function encryptProviderSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptProviderSecret(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Stored cloud credential format is invalid.');
  }
  const key = getEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64');
  const tag = Buffer.from(parts[2], 'base64');
  const encrypted = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function deriveKeyPrefix(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}****`;
  return `${trimmed.slice(0, 10)}...${trimmed.slice(-4)}`;
}

// Short-lived single-session signed WebSocket tickets for private VNC desktop proxy
export interface VncTicketPayload {
  jti: string;
  ownerId: string;
  providerId: string;
  machineId: string;
  sessionId: string;
  viewOnly: boolean;
  exp: number;
}

const usedTicketJtis = new Map<string, number>();

export function issueVncTicket(params: Omit<VncTicketPayload, 'jti' | 'exp'>): {
  ticket: string;
  expiresAt: string;
} {
  const now = Date.now();
  const exp = now + 60_000; // 60 seconds admission window
  const payload: VncTicketPayload = {
    ...params,
    jti: crypto.randomBytes(16).toString('hex'),
    exp,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getEncryptionKey())
    .update(encoded)
    .digest('base64url');
  return {
    ticket: `${encoded}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function verifyAndConsumeVncTicket(
  ticket: string,
  expectedOwnerId?: string,
): VncTicketPayload | null {
  const dotIdx = ticket.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = ticket.slice(0, dotIdx);
  const sig = ticket.slice(dotIdx + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getEncryptionKey())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  let payload: VncTicketPayload;
  try {
    payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as VncTicketPayload;
  } catch {
    return null;
  }

  const now = Date.now();
  if (!payload.jti || !payload.exp || payload.exp < now) {
    return null;
  }

  if (expectedOwnerId && payload.ownerId !== expectedOwnerId) {
    return null;
  }

  // Cleanup expired consumed JTIs
  for (const [k, expAt] of usedTicketJtis.entries()) {
    if (expAt < now) usedTicketJtis.delete(k);
  }
  if (usedTicketJtis.has(payload.jti)) {
    return null;
  }
  usedTicketJtis.set(payload.jti, payload.exp);
  return payload;
}
