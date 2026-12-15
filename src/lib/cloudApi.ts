import { authFetch } from './firebase.ts';
import type {
  CloudAccountTestResult,
  CloudDashboardResponse,
  CloudMachineDetailsResponse,
  CloudMachineRecord,
  CloudProviderPublic,
  CloudSessionLaunchResponse,
  CloudSnapshotInfo,
  CloudStateResponse,
  CloudUserSettings,
  CreateCloudMachinePayload,
} from '../types/viewsync.ts';

export class CloudClientError extends Error {
  status: number;
  code?: string;
  hint?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  requiredScopes?: string[];

  constructor(
    status: number,
    message: string,
    extra?: {
      code?: string;
      hint?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
      requiredScopes?: string[];
    },
  ) {
    super(message);
    this.name = 'CloudClientError';
    this.status = status;
    this.code = extra?.code;
    this.hint = extra?.hint;
    this.retryable = extra?.retryable;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.requiredScopes = extra?.requiredScopes;
  }
}

function extractReadableError(data: Record<string, unknown>, status: number): string {
  const errVal = data['error'];
  let msg = '';
  if (typeof errVal === 'string' && errVal.trim() && errVal !== '[object Object]') {
    msg = errVal.trim();
  } else if (errVal && typeof errVal === 'object') {
    const obj = errVal as Record<string, unknown>;
    if (typeof obj['message'] === 'string' && obj['message'].trim()) {
      msg = obj['message'].trim();
    } else if (typeof obj['code'] === 'string') {
      msg = `InstaBox error: ${obj['code']}`;
    }
  } else if (typeof data['message'] === 'string' && data['message'].trim()) {
    msg = data['message'].trim();
  }
  if (!msg) {
    msg = `Cloud request failed (HTTP ${status}).`;
  }
  const hint =
    typeof data['hint'] === 'string' && data['hint'].trim()
      ? data['hint'].trim()
      : errVal && typeof errVal === 'object' && typeof (errVal as Record<string, unknown>)['hint'] === 'string'
        ? String((errVal as Record<string, unknown>)['hint']).trim()
        : '';
  if (hint && !msg.includes(hint)) {
    return `${msg} (${hint})`;
  }
  return msg;
}

async function parseCloudJson<T>(resp: Response): Promise<T> {
  const rawText = await resp.text();
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      if (!resp.ok) {
        const msg =
          resp.status === 404
            ? 'Cloud API endpoint unavailable (HTTP 404). Make sure the ViewSync Node server is running.'
            : `Unexpected non-JSON response from server (HTTP ${resp.status}).`;
        throw new CloudClientError(resp.status, msg);
      }
      throw new CloudClientError(resp.status, 'Unexpected non-JSON response from cloud server.');
    }
  }
  if (!resp.ok) {
    throw new CloudClientError(resp.status, extractReadableError(data, resp.status), {
      code: typeof data['code'] === 'string' ? data['code'] : undefined,
      hint: typeof data['hint'] === 'string' ? data['hint'] : undefined,
      retryable: typeof data['retryable'] === 'boolean' ? data['retryable'] : undefined,
      retryAfterSeconds:
        typeof data['retryAfterSeconds'] === 'number' ? data['retryAfterSeconds'] : undefined,
      requiredScopes: Array.isArray(data['requiredScopes'])
        ? (data['requiredScopes'] as unknown[]).map(String)
        : undefined,
    });
  }
  return data as T;
}

export function buildDesktopWsUrl(ticket: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/api/cloud/desktop-ws?ticket=${encodeURIComponent(ticket)}`;
}

export async function fetchCloudState(): Promise<CloudStateResponse> {
  const resp = await authFetch('/api/cloud/state');
  return parseCloudJson<CloudStateResponse>(resp);
}

export async function testInstaBoxConnection(apiKey?: string): Promise<CloudAccountTestResult> {
  const resp = await authFetch('/api/cloud/providers/instabox/test', {
    method: 'POST',
    body: JSON.stringify(apiKey ? { apiKey } : {}),
  });
  return parseCloudJson<CloudAccountTestResult>(resp);
}

export async function connectInstaBoxProvider(
  apiKey: string,
  label = 'InstaBox Cloud',
): Promise<{ provider: CloudProviderPublic; encryptionPersistent: boolean }> {
  const resp = await authFetch('/api/cloud/providers/instabox/connect', {
    method: 'POST',
    body: JSON.stringify({ apiKey, label }),
  });
  return parseCloudJson<{ provider: CloudProviderPublic; encryptionPersistent: boolean }>(resp);
}

export async function disconnectInstaBoxProvider(): Promise<{ disconnected: boolean }> {
  const resp = await authFetch('/api/cloud/providers/instabox', {
    method: 'DELETE',
  });
  return parseCloudJson<{ disconnected: boolean }>(resp);
}

export async function fetchCloudDashboard(): Promise<CloudDashboardResponse> {
  const resp = await authFetch('/api/cloud/dashboard');
  return parseCloudJson<CloudDashboardResponse>(resp);
}

export async function createCloudMachine(
  payload: CreateCloudMachinePayload,
): Promise<{ machine: CloudMachineRecord }> {
  const resp = await authFetch('/api/cloud/machines', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return parseCloudJson<{ machine: CloudMachineRecord }>(resp);
}

export async function runCloudMachineAction(
  machineId: string,
  action: 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'delete',
  options?: { discardMemory?: boolean; idempotencyKey?: string },
): Promise<{ ok: boolean; machines: CloudMachineRecord[] }> {
  const idempotencyKey = options?.idempotencyKey || crypto.randomUUID();
  if (action === 'delete') {
    const resp = await authFetch(`/api/cloud/machines/${encodeURIComponent(machineId)}`, {
      method: 'DELETE',
      body: JSON.stringify({ idempotencyKey }),
    });
    return parseCloudJson<{ ok: boolean; machines: CloudMachineRecord[] }>(resp);
  }
  const resp = await authFetch(
    `/api/cloud/machines/${encodeURIComponent(machineId)}/${action}`,
    {
      method: 'POST',
      body: JSON.stringify({
        idempotencyKey,
        discardMemory: options?.discardMemory,
      }),
    },
  );
  return parseCloudJson<{ ok: boolean; machines: CloudMachineRecord[] }>(resp);
}

export async function resizeCloudMachine(
  machineId: string,
  patch: {
    name?: string;
    vcpus?: number;
    memMiB?: number;
    persistentDiskGiB?: number;
    autoSuspendAfterSeconds?: number;
  },
): Promise<{ ok: boolean; machines: CloudMachineRecord[] }> {
  const resp = await authFetch(`/api/cloud/machines/${encodeURIComponent(machineId)}/resize`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
  return parseCloudJson<{ ok: boolean; machines: CloudMachineRecord[] }>(resp);
}

export async function fetchCloudMachineDetails(
  machineId: string,
): Promise<CloudMachineDetailsResponse> {
  const resp = await authFetch(`/api/cloud/machines/${encodeURIComponent(machineId)}/details`);
  return parseCloudJson<CloudMachineDetailsResponse>(resp);
}

export async function createCloudMachineSnapshot(
  machineId: string,
  name: string,
  description?: string,
): Promise<{ snapshot: CloudSnapshotInfo }> {
  const resp = await authFetch(`/api/cloud/machines/${encodeURIComponent(machineId)}/snapshots`, {
    method: 'POST',
    body: JSON.stringify({ name, description }),
  });
  return parseCloudJson<{ snapshot: CloudSnapshotInfo }>(resp);
}

export async function restoreCloudMachineSnapshot(
  machineId: string,
  snapshotId: string,
): Promise<{ ok: boolean; machines: CloudMachineRecord[] }> {
  const resp = await authFetch(`/api/cloud/machines/${encodeURIComponent(machineId)}/restore`, {
    method: 'POST',
    body: JSON.stringify({ snapshotId }),
  });
  return parseCloudJson<{ ok: boolean; machines: CloudMachineRecord[] }>(resp);
}

export async function launchRemoteDesktopSession(params: {
  machineId: string;
  targetUrl?: string;
  viewOnly?: boolean;
  stopOnClose?: boolean;
}): Promise<CloudSessionLaunchResponse> {
  const resp = await authFetch('/api/cloud/sessions/launch', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  return parseCloudJson<CloudSessionLaunchResponse>(resp);
}

export async function reconnectRemoteDesktopSession(
  sessionId: string,
  params?: { targetUrl?: string; viewOnly?: boolean },
): Promise<CloudSessionLaunchResponse> {
  const resp = await authFetch(`/api/cloud/sessions/${encodeURIComponent(sessionId)}/reconnect`, {
    method: 'POST',
    body: JSON.stringify(params || {}),
  });
  return parseCloudJson<CloudSessionLaunchResponse>(resp);
}

export async function navigateRemoteDesktopSession(
  sessionId: string,
  targetUrl: string,
): Promise<{ session: CloudSessionLaunchResponse['session']; browserRunning: boolean; notice?: string }> {
  const resp = await authFetch(`/api/cloud/sessions/${encodeURIComponent(sessionId)}/navigate`, {
    method: 'POST',
    body: JSON.stringify({ targetUrl }),
  });
  return parseCloudJson(resp);
}

export async function terminateRemoteDesktopSession(
  sessionId: string,
  options?: { stopMachine?: boolean; pauseMachine?: boolean },
): Promise<{
  session: CloudSessionLaunchResponse['session'];
  machines: CloudMachineRecord[];
  warning?: string;
}> {
  const resp = await authFetch(`/api/cloud/sessions/${encodeURIComponent(sessionId)}/terminate`, {
    method: 'POST',
    body: JSON.stringify(options || {}),
  });
  return parseCloudJson(resp);
}

export async function saveCloudSettings(
  patch: Partial<Omit<CloudUserSettings, 'ownerId' | 'updatedAt'>>,
): Promise<{ settings: CloudUserSettings }> {
  const resp = await authFetch('/api/cloud/settings', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
  return parseCloudJson<{ settings: CloudUserSettings }>(resp);
}

export function formatMiB(memMiB: number): string {
  if (!Number.isFinite(memMiB) || memMiB <= 0) return '0 GiB';
  if (memMiB >= 1024) {
    const gib = memMiB / 1024;
    return `${Number.isInteger(gib) ? gib : gib.toFixed(1)} GiB`;
  }
  return `${Math.round(memMiB)} MiB`;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatDurationCompact(startedAt: string, endedAt?: string): string {
  const start = new Date(startedAt).getTime();
  const end = endedAt ? new Date(endedAt).getTime() : Date.now();
  const sec = Math.max(0, Math.floor((end - start) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}
