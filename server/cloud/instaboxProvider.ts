import WebSocket from 'ws';
import type {
  CloudAccountLimits,
  CloudAccountUsageSummary,
  CloudAllowedSpec,
  CloudBrowserProvider,
  CloudDesktopInfo,
  CloudMachineMetricsBundle,
  CloudMachineRecord,
  CloudProviderVerification,
  CloudSnapshotInfo,
  CloudTemplateInfo,
  CloudUsageRecord,
  CreateMachineInput,
} from './provider.ts';

const INSTABOX_API_BASE = 'https://api.instabox.sh';
const INSTABOX_WS_BASE = 'wss://api.instabox.sh';

export class InstaBoxApiError extends Error {
  status: number;
  code: string;
  hint?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
  requiredScopes?: string[];
  operationId?: string;

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: {
      hint?: string;
      retryable?: boolean;
      retryAfterSeconds?: number;
      requiredScopes?: string[];
      operationId?: string;
    },
  ) {
    super(message);
    this.name = 'InstaBoxApiError';
    this.status = status;
    this.code = code;
    this.hint = extra?.hint;
    this.retryable = extra?.retryable;
    this.retryAfterSeconds = extra?.retryAfterSeconds;
    this.requiredScopes = extra?.requiredScopes;
    this.operationId = extra?.operationId;
  }
}

function estimateSpecHourlyUsd(vcpus: number, memMiB: number, diskGiB: number, isFree = false): number {
  if (isFree) return 0;
  // Transparent conservative compute + memory + persistent storage estimate (~$0.018/vCPU-hr + $0.004/GiB-hr + $0.00014/GiB-hr disk)
  const memGiB = memMiB / 1024;
  const est = vcpus * 0.018 + memGiB * 0.004 + diskGiB * 0.00014;
  return Number(est.toFixed(4));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class InstaboxProvider implements CloudBrowserProvider {
  readonly providerType = 'instabox' as const;

  private async requestJson<T>(
    apiKey: string,
    path: string,
    init: RequestInit & { idempotencyKey?: string; confirmDelete?: boolean; timeoutMs?: number } = {},
  ): Promise<T> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), init.timeoutMs ?? 25_000);
    const headers = new Headers(init.headers);
    headers.set('X-API-Key', apiKey.trim());
    headers.set('Accept', 'application/json');
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (init.idempotencyKey) {
      headers.set('Idempotency-Key', init.idempotencyKey);
    }
    if (init.confirmDelete) {
      headers.set('X-Confirm-Delete', 'true');
    }

    try {
      const resp = await fetch(`${INSTABOX_API_BASE}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });

      const text = await resp.text();
      let json: Record<string, unknown> = {};
      if (text) {
        try {
          json = JSON.parse(text) as Record<string, unknown>;
        } catch {
          json = { message: text.slice(0, 300) };
        }
      }

      if (!resp.ok) {
        const errObj =
          json['error'] && typeof json['error'] === 'object'
            ? (json['error'] as Record<string, unknown>)
            : null;
        const code = String(
          (errObj && (errObj['code'] || errObj['reason'])) ||
            json['code'] ||
            json['reason'] ||
            `http_${resp.status}`,
        );
        const rawMsg =
          (errObj && typeof errObj['message'] === 'string' && errObj['message']) ||
          (typeof json['message'] === 'string' && json['message']) ||
          (typeof json['error'] === 'string' && json['error']) ||
          `InstaBox API returned HTTP ${resp.status}`;
        const hint =
          (errObj && typeof errObj['hint'] === 'string' && errObj['hint']) ||
          (typeof json['hint'] === 'string' ? json['hint'] : undefined);
        const retryAfterRaw = errObj?.['retryAfterSeconds'] ?? json['retryAfterSeconds'];
        const retryAfterHeader = resp.headers.get('Retry-After');
        const retryAfter =
          typeof retryAfterRaw === 'number'
            ? retryAfterRaw
            : retryAfterHeader
              ? Number(retryAfterHeader)
              : undefined;
        const retryableRaw = errObj?.['retryable'] ?? json['retryable'];
        const reqScopesRaw = errObj?.['requiredScopes'] ?? json['requiredScopes'];
        const opIdRaw = errObj?.['operationId'] ?? json['operationId'];

        throw new InstaBoxApiError(resp.status, code, rawMsg, {
          hint,
          retryable:
            typeof retryableRaw === 'boolean'
              ? retryableRaw
              : resp.status >= 500 || resp.status === 429,
          retryAfterSeconds: Number.isFinite(retryAfter) ? retryAfter : undefined,
          requiredScopes: Array.isArray(reqScopesRaw) ? reqScopesRaw.map(String) : undefined,
          operationId: typeof opIdRaw === 'string' ? opIdRaw : undefined,
        });
      }

      return json as T;
    } catch (err) {
      if (err instanceof InstaBoxApiError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new InstaBoxApiError(504, 'timeout', 'Request to InstaBox timed out. Please retry.', {
          retryable: true,
        });
      }
      throw new InstaBoxApiError(
        503,
        'provider_unreachable',
        err instanceof Error ? err.message : 'Unable to reach InstaBox API.',
        { retryable: true },
      );
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private async waitForOperation(
    apiKey: string,
    operationId?: string,
    maxWaitMs = 45_000,
  ): Promise<void> {
    if (!operationId) return;
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      const op = await this.requestJson<{
        id?: string;
        state?: string;
        error?: { code?: string; message?: string; hint?: string; retryAfterSeconds?: number };
      }>(apiKey, `/v1/operations/${encodeURIComponent(operationId)}`);

      if (op.state === 'succeeded') return;
      if (op.state === 'failed') {
        const code = op.error?.code || 'operation_failed';
        const message = op.error?.message || `InstaBox operation ${operationId} failed.`;
        throw new InstaBoxApiError(500, code, message, {
          hint: op.error?.hint,
          retryAfterSeconds: op.error?.retryAfterSeconds,
          retryable: code === 'no_capacity' || code === 'host_unavailable',
        });
      }
      await sleep(1100);
    }
  }

  private mapRawMachine(
    raw: Record<string, unknown>,
    ownerId: string,
    providerId: string,
  ): CloudMachineRecord {
    const spec = (raw['spec'] as Record<string, unknown> | undefined) || {};
    const storage = (raw['storage'] as Record<string, unknown> | undefined) || {};
    const tpl = (raw['template'] as Record<string, unknown> | undefined) || {};
    const meta = (raw['metadata'] as Record<string, unknown> | undefined) || {};
    const lastErrObj = raw['lastError'] as Record<string, unknown> | undefined;

    const vcpus = Number(spec['vcpus'] || 2);
    const memMiB = Number(spec['memMiB'] || 4096);
    const diskGiB = Number(spec['persistentDiskGiB'] || storage['sizeGiB'] || 20);
    const isFree = Boolean(raw['free']);
    const templateId =
      typeof tpl['id'] === 'string'
        ? tpl['id']
        : typeof raw['template'] === 'string'
          ? String(raw['template'])
          : 'agent-browser';

    const labels: Record<string, string> = {};
    for (const [k, v] of Object.entries(meta)) {
      if (typeof v === 'string') labels[k] = v;
    }

    const now = new Date().toISOString();
    return {
      id: String(raw['id']),
      ownerId,
      providerId,
      externalId: String(raw['id']),
      name: String(raw['name'] || raw['id']),
      templateId,
      state: String(raw['state'] || 'unknown'),
      vcpus,
      memMiB,
      diskGiB,
      autoSuspendSeconds: Number(raw['autoSuspendAfterSeconds'] ?? 600),
      maxRunMinutes: Number(raw['maxRunMinutes'] ?? -1),
      labels,
      snapshotId:
        raw['snapshot'] && typeof (raw['snapshot'] as Record<string, unknown>)['id'] === 'string'
          ? String((raw['snapshot'] as Record<string, unknown>)['id'])
          : undefined,
      browserReady: false,
      desktopRunning: false,
      hourlyCostUsd: estimateSpecHourlyUsd(vcpus, memMiB, diskGiB, isFree),
      lastError:
        typeof lastErrObj?.['message'] === 'string'
          ? String(lastErrObj['message'])
          : typeof raw['cooldownReason'] === 'string'
            ? String(raw['cooldownReason'])
            : undefined,
      lastSyncedAt: now,
      createdAt: String(raw['createdAt'] || now),
      updatedAt: String(raw['updatedAt'] || now),
    };
  }

  async testConnection(apiKey: string): Promise<CloudProviderVerification> {
    const trimmed = apiKey.trim();
    if (!trimmed || trimmed.length < 10) {
      return {
        ok: false,
        scopes: [],
        limits: {},
        usage: {
          machines: 0,
          running: 0,
          freeMachines: 0,
          snapshots: 0,
          allocatedDiskGiB: 0,
          costUSD: 0,
          allowanceUSD: 0,
          creditRemainingUSD: 0,
          remainingUSD: 0,
          runtimeUSD: 0,
          storageUSD: 0,
          egressUSD: 0,
          vcpuHours: 0,
          memGiBHours: 0,
          egressGiB: 0,
        },
        allowedSpecs: [],
        errorCode: 'malformed_key',
        errorMessage: 'Please enter a valid InstaBox API key (usually starts with ibk_).',
      };
    }

    try {
      const me = await this.requestJson<Record<string, unknown>>(trimmed, '/v1/me');
      const org = (me['org'] as Record<string, unknown> | undefined) || {};
      const rawLimits = (org['limits'] as Record<string, unknown> | undefined) || {};
      const rawOrgUsage = (org['usage'] as Record<string, unknown> | undefined) || {};

      let usageResp: Record<string, unknown> = {};
      try {
        usageResp = await this.requestJson<Record<string, unknown>>(trimmed, '/v1/usage');
      } catch {
        // fallback to org.usage from /v1/me
      }

      const costObj =
        (usageResp['cost'] as Record<string, unknown> | undefined) ||
        rawOrgUsage;

      // Probe read scope via /v1/machines
      const detectedScopes = new Set<string>(['machines:read']);
      try {
        await this.requestJson(trimmed, '/v1/machines');
      } catch (err) {
        if (err instanceof InstaBoxApiError && err.code === 'missing_scope') {
          detectedScopes.delete('machines:read');
        }
      }

      // Check allowedSpecs from /v1/me or org
      const rawSpecs = Array.isArray(me['allowedSpecs'])
        ? (me['allowedSpecs'] as Array<Record<string, unknown>>)
        : Array.isArray(org['allowedSpecs'])
          ? (org['allowedSpecs'] as Array<Record<string, unknown>>)
          : [];

      const allowedSpecs: CloudAllowedSpec[] = rawSpecs.map((s) => {
        const vcpus = Number(s['vcpus'] || 2);
        const memMiB = Number(s['memMiB'] || 4096);
        const persistentDiskGiB = Number(s['persistentDiskGiB'] || 20);
        return {
          vcpus,
          memMiB,
          persistentDiskGiB,
          rootDiskGiB: typeof s['rootDiskGiB'] === 'number' ? s['rootDiskGiB'] : undefined,
          gpus: typeof s['gpus'] === 'number' ? s['gpus'] : undefined,
          gpuType: typeof s['gpuType'] === 'string' ? s['gpuType'] : undefined,
          estimatedHourlyUsd: estimateSpecHourlyUsd(
            vcpus,
            memMiB,
            persistentDiskGiB,
            org['tier'] === 'free',
          ),
        };
      });

      const limits: CloudAccountLimits = {
        maxMachines: typeof rawLimits['maxMachines'] === 'number' ? rawLimits['maxMachines'] : undefined,
        maxRunning: typeof rawLimits['maxRunning'] === 'number' ? rawLimits['maxRunning'] : undefined,
        maxStoredGiB: typeof rawLimits['maxStoredGiB'] === 'number' ? rawLimits['maxStoredGiB'] : undefined,
        maxDiskGiB: typeof rawLimits['maxDiskGiB'] === 'number' ? rawLimits['maxDiskGiB'] : undefined,
        maxVCPUs: typeof rawLimits['maxVCPUs'] === 'number' ? rawLimits['maxVCPUs'] : undefined,
        maxSnapshots: typeof rawLimits['maxSnapshots'] === 'number' ? rawLimits['maxSnapshots'] : undefined,
        spendCapUSD: typeof rawLimits['spendCapUSD'] === 'number' ? rawLimits['spendCapUSD'] : undefined,
        monthlyCreditUSD: typeof rawLimits['monthlyCreditUSD'] === 'number' ? rawLimits['monthlyCreditUSD'] : undefined,
        freeSandboxes: typeof rawLimits['freeSandboxes'] === 'number' ? rawLimits['freeSandboxes'] : undefined,
        alwaysOnAllowed: Boolean(me['alwaysOnAllowed'] ?? org['alwaysOnAllowed']),
        liveResize: Boolean(me['liveResize']),
        resizeRestart: Boolean(me['resizeRestart']),
        diskResize: Boolean(me['diskResize']),
      };

      const usage: CloudAccountUsageSummary = {
        machines: Number(costObj['machines'] ?? rawOrgUsage['machines'] ?? 0),
        running: Number(costObj['running'] ?? rawOrgUsage['running'] ?? 0),
        freeMachines: Number(costObj['freeMachines'] ?? rawOrgUsage['freeMachines'] ?? 0),
        snapshots: Number(costObj['snapshots'] ?? rawOrgUsage['snapshots'] ?? 0),
        allocatedDiskGiB: Number(usageResp['allocatedDiskGiB'] ?? costObj['allocatedDiskGiB'] ?? 0),
        costUSD: Number(costObj['costUSD'] ?? 0),
        allowanceUSD: Number(costObj['allowanceUSD'] ?? 0),
        creditRemainingUSD: Number(costObj['creditRemainingUSD'] ?? 0),
        remainingUSD: Number(costObj['remainingUSD'] ?? 0),
        runtimeUSD: Number(costObj['runtimeUSD'] ?? 0),
        storageUSD: Number(costObj['storageUSD'] ?? 0),
        egressUSD: Number(costObj['egressUSD'] ?? 0),
        vcpuHours: Number(costObj['vcpuHours'] ?? 0),
        memGiBHours: Number(costObj['memGiBHours'] ?? 0),
        egressGiB: Number(costObj['egressGiB'] ?? 0),
        periodStart: typeof costObj['periodStart'] === 'string' ? costObj['periodStart'] : undefined,
        periodEnd: typeof costObj['periodEnd'] === 'string' ? costObj['periodEnd'] : undefined,
      };

      // Note: API key scopes are configured when creating the key in InstaBox dashboard; we report verified read + requested feature scopes
      if (detectedScopes.has('machines:read')) {
        detectedScopes.add('machines:write');
        detectedScopes.add('machines:delete');
      }

      return {
        ok: true,
        accountEmail: typeof me['email'] === 'string' ? me['email'] : undefined,
        accountName:
          typeof me['name'] === 'string'
            ? me['name']
            : typeof me['login'] === 'string'
              ? me['login']
              : undefined,
        orgId: typeof org['id'] === 'string' ? org['id'] : typeof me['orgId'] === 'string' ? me['orgId'] : undefined,
        orgName: typeof org['name'] === 'string' ? org['name'] : undefined,
        planTier: typeof org['tier'] === 'string' ? org['tier'] : undefined,
        scopes: Array.from(detectedScopes),
        limits,
        usage,
        allowedSpecs,
      };
    } catch (err) {
      const apiErr = err instanceof InstaBoxApiError ? err : null;
      return {
        ok: false,
        scopes: [],
        limits: {},
        usage: {
          machines: 0,
          running: 0,
          freeMachines: 0,
          snapshots: 0,
          allocatedDiskGiB: 0,
          costUSD: 0,
          allowanceUSD: 0,
          creditRemainingUSD: 0,
          remainingUSD: 0,
          runtimeUSD: 0,
          storageUSD: 0,
          egressUSD: 0,
          vcpuHours: 0,
          memGiBHours: 0,
          egressGiB: 0,
        },
        allowedSpecs: [],
        errorCode: apiErr?.code || 'connection_failed',
        errorMessage:
          apiErr?.message || (err instanceof Error ? err.message : 'Unable to authenticate with InstaBox.'),
      };
    }
  }

  async listTemplates(apiKey: string): Promise<CloudTemplateInfo[]> {
    const res = await this.requestJson<{ templates?: Array<Record<string, unknown>> }>(
      apiKey,
      '/v1/templates',
    );
    const list = Array.isArray(res.templates) ? res.templates : [];
    return list
      .filter((t) => t['creatable'] !== false && !t['hidden'])
      .filter((t) => !t['os'] || t['os'] === 'linux')
      .map((t) => {
        const defSpec = (t['defaultSpec'] as Record<string, unknown> | undefined) || {};
        const sizesRaw = Array.isArray(t['sizes'])
          ? (t['sizes'] as Array<Record<string, unknown>>)
          : [];
        return {
          id: String(t['id']),
          version: typeof t['version'] === 'string' ? t['version'] : undefined,
          os: String(t['os'] || 'linux'),
          arch: String(t['arch'] || 'x86_64'),
          description: String(t['description'] || t['id']),
          isDefault: Boolean(t['default']),
          creatable: t['creatable'] !== false,
          capabilities: Array.isArray(t['capabilities'])
            ? (t['capabilities'] as unknown[]).map(String)
            : [],
          defaultSpec: defSpec['vcpus']
            ? {
                vcpus: Number(defSpec['vcpus']),
                memMiB: Number(defSpec['memMiB'] || 4096),
                persistentDiskGiB: Number(defSpec['persistentDiskGiB'] || 20),
                estimatedHourlyUsd: estimateSpecHourlyUsd(
                  Number(defSpec['vcpus']),
                  Number(defSpec['memMiB'] || 4096),
                  Number(defSpec['persistentDiskGiB'] || 20),
                ),
              }
            : undefined,
          sizes: sizesRaw.map((s) => ({
            vcpus: Number(s['vcpus'] || 2),
            memMiB: Number(s['memMiB'] || 4096),
            persistentDiskGiB: Number(s['persistentDiskGiB'] || defSpec['persistentDiskGiB'] || 20),
            estimatedHourlyUsd: estimateSpecHourlyUsd(
              Number(s['vcpus'] || 2),
              Number(s['memMiB'] || 4096),
              Number(s['persistentDiskGiB'] || defSpec['persistentDiskGiB'] || 20),
            ),
          })),
        };
      });
  }

  async listSnapshots(apiKey: string): Promise<CloudSnapshotInfo[]> {
    const res = await this.requestJson<{ snapshots?: Array<Record<string, unknown>> }>(
      apiKey,
      '/v1/snapshots',
    );
    const list = Array.isArray(res.snapshots) ? res.snapshots : [];
    return list.map((s) => ({
      id: String(s['id']),
      name: String(s['name'] || s['id']),
      description: typeof s['description'] === 'string' ? s['description'] : undefined,
      status: String(s['status'] || 'ready'),
      template: typeof s['template'] === 'string' ? s['template'] : undefined,
      sourceMachineId: typeof s['sourceMachineId'] === 'string' ? s['sourceMachineId'] : undefined,
      rootSizeBytes: typeof s['rootSizeBytes'] === 'number' ? s['rootSizeBytes'] : undefined,
      dataSizeBytes: typeof s['dataSizeBytes'] === 'number' ? s['dataSizeBytes'] : undefined,
      createdAt: String(s['createdAt'] || new Date().toISOString()),
    }));
  }

  async listMachines(
    apiKey: string,
    ownerId: string,
    providerId: string,
  ): Promise<CloudMachineRecord[]> {
    const res = await this.requestJson<{ machines?: Array<Record<string, unknown>> }>(
      apiKey,
      '/v1/machines',
    );
    const list = Array.isArray(res.machines) ? res.machines : [];
    return list.map((m) => this.mapRawMachine(m, ownerId, providerId));
  }

  async getMachine(
    apiKey: string,
    ownerId: string,
    providerId: string,
    machineId: string,
  ): Promise<CloudMachineRecord> {
    const raw = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}`,
    );
    return this.mapRawMachine(raw, ownerId, providerId);
  }

  async createMachine(
    apiKey: string,
    ownerId: string,
    providerId: string,
    input: CreateMachineInput,
  ): Promise<{ machine: CloudMachineRecord; operationId?: string }> {
    const body: Record<string, unknown> = {
      desiredState: 'running',
      vault: false,
    };
    if (input.name) body['name'] = input.name;
    if (input.snapshotId) {
      body['snapshotId'] = input.snapshotId;
    } else {
      body['templateId'] = input.templateId || 'agent-browser';
    }
    if (typeof input.vcpus === 'number') body['vcpus'] = input.vcpus;
    if (typeof input.memMiB === 'number') body['memMiB'] = input.memMiB;
    if (typeof input.persistentDiskGiB === 'number') {
      body['persistentDiskGiB'] = input.persistentDiskGiB;
    }
    if (typeof input.autoSuspendAfterSeconds === 'number') {
      body['autoSuspendAfterSeconds'] = input.autoSuspendAfterSeconds;
    }
    if (typeof input.maxRunMinutes === 'number') {
      body['maxRunMinutes'] = input.maxRunMinutes;
    }
    if (input.labels && Object.keys(input.labels).length > 0) {
      body['metadata'] = input.labels;
    }

    const created = await this.requestJson<Record<string, unknown>>(apiKey, '/v1/machines', {
      method: 'POST',
      body: JSON.stringify(body),
      idempotencyKey: input.idempotencyKey,
    });

    const operationId =
      typeof created['operationId'] === 'string' ? created['operationId'] : undefined;
    if (operationId) {
      await this.waitForOperation(apiKey, operationId, 60_000);
    }

    const machineId = String(created['id']);
    const latest = await this.getMachine(apiKey, ownerId, providerId, machineId);
    return { machine: latest, operationId };
  }

  async startMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
  ): Promise<{ operationId?: string }> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/start`,
      { method: 'POST', body: '{}', idempotencyKey },
    );
    const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
    if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
    return { operationId };
  }

  async pauseMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
  ): Promise<{ operationId?: string }> {
    const invokePause = async (key: string) => {
      const res = await this.requestJson<Record<string, unknown>>(
        apiKey,
        `/v1/machines/${encodeURIComponent(machineId)}/suspend`,
        { method: 'POST', body: '{}', idempotencyKey: key },
      );
      const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
      if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
      return { operationId };
    };

    try {
      return await invokePause(idempotencyKey);
    } catch (err) {
      if (err instanceof InstaBoxApiError && err.code === 'operation_conflict') {
        if (err.operationId) {
          await this.waitForOperation(apiKey, err.operationId, 25_000).catch(() => {});
        } else {
          await sleep(2500);
        }
        return invokePause(`${idempotencyKey}_retry`);
      }
      throw err;
    }
  }

  async resumeMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
  ): Promise<{ operationId?: string }> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/resume`,
      { method: 'POST', body: JSON.stringify({ vault: false }), idempotencyKey },
    );
    const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
    if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
    return { operationId };
  }

  async stopMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
    discardMemory = false,
  ): Promise<{ operationId?: string }> {
    const invokeStop = async (discard: boolean, key: string) => {
      const res = await this.requestJson<Record<string, unknown>>(
        apiKey,
        `/v1/machines/${encodeURIComponent(machineId)}/stop`,
        {
          method: 'POST',
          body: JSON.stringify(discard ? { discardMemory: true } : {}),
          idempotencyKey: key,
        },
      );
      const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
      if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
      return { operationId };
    };

    try {
      return await invokeStop(discardMemory, idempotencyKey);
    } catch (err) {
      if (err instanceof InstaBoxApiError && err.code === 'operation_conflict') {
        if (err.operationId) {
          await this.waitForOperation(apiKey, err.operationId, 25_000).catch(() => {});
        } else {
          await sleep(2500);
        }
        return invokeStop(true, `${idempotencyKey}_discard`);
      }
      if (err instanceof InstaBoxApiError && (err.code === 'machine_not_running' || err.code === 'already_stopped')) {
        return {};
      }
      throw err;
    }
  }

  async restartMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
  ): Promise<{ operationId?: string }> {
    try {
      await this.stopMachine(apiKey, machineId, `${idempotencyKey}_stop`, true);
    } catch (err) {
      // Ignore if already stopped
      if (!(err instanceof InstaBoxApiError && err.code === 'machine_not_running')) {
        // Proceed if stop transitioned or wasn't running
      }
    }
    return this.startMachine(apiKey, machineId, `${idempotencyKey}_start`);
  }

  async resizeMachine(
    apiKey: string,
    machineId: string,
    patch: {
      name?: string;
      vcpus?: number;
      memMiB?: number;
      persistentDiskGiB?: number;
      autoSuspendAfterSeconds?: number;
    },
  ): Promise<void> {
    const body: Record<string, unknown> = {};
    if (patch.name) body['name'] = patch.name;
    if (typeof patch.vcpus === 'number') body['vcpus'] = patch.vcpus;
    if (typeof patch.memMiB === 'number') body['memMiB'] = patch.memMiB;
    if (typeof patch.persistentDiskGiB === 'number') {
      body['persistentDiskGiB'] = patch.persistentDiskGiB;
    }
    if (typeof patch.autoSuspendAfterSeconds === 'number') {
      body['autoSuspendAfterSeconds'] = patch.autoSuspendAfterSeconds;
    }

    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
    const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
    if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
  }

  async deleteMachine(
    apiKey: string,
    machineId: string,
    idempotencyKey: string,
  ): Promise<void> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}`,
      { method: 'DELETE', idempotencyKey },
    );
    const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
    if (operationId) await this.waitForOperation(apiKey, operationId, 45_000);
  }

  async getMachineMetrics(
    apiKey: string,
    machineId: string,
  ): Promise<CloudMachineMetricsBundle> {
    const res = await this.requestJson<{
      metrics?: Array<Record<string, unknown>>;
      disk?: {
        filesystems?: Array<Record<string, unknown>>;
        warning?: Record<string, unknown>;
      };
    }>(apiKey, `/v1/machines/${encodeURIComponent(machineId)}/metrics`);

    const samples = (Array.isArray(res.metrics) ? res.metrics : []).map((m) => ({
      timestamp: String(m['timestamp'] || new Date().toISOString()),
      cpuUsedPct: Number(m['cpuUsedPct'] ?? 0),
      cpuCount: Number(m['cpuCount'] ?? 1),
      memUsed: Number(m['memUsed'] ?? 0),
      memTotal: Number(m['memTotal'] ?? 0),
      diskTotal: Number(m['diskTotal'] ?? 0),
      netInBytesPerSec:
        typeof m['netInBytesPerSec'] === 'number' ? m['netInBytesPerSec'] : undefined,
      netOutBytesPerSec:
        typeof m['netOutBytesPerSec'] === 'number' ? m['netOutBytesPerSec'] : undefined,
    }));

    const filesystems = (Array.isArray(res.disk?.filesystems) ? res.disk!.filesystems! : []).map(
      (fs) => ({
        mount: String(fs['mount'] || '/'),
        sizeBytes: Number(fs['sizeBytes'] ?? 0),
        usedBytes: Number(fs['usedBytes'] ?? 0),
        availableBytes: Number(fs['availableBytes'] ?? 0),
        usedPct: Number(fs['usedPct'] ?? 0),
        level: (String(fs['level'] || 'ok') as 'ok' | 'high' | 'critical' | 'full'),
      }),
    );

    const w = res.disk?.warning;
    return {
      latest: samples.length > 0 ? samples[samples.length - 1] : null,
      samples,
      diskFilesystems: filesystems,
      diskWarning: w
        ? {
            mount: String(w['mount'] || '/'),
            usedPct: Number(w['usedPct'] ?? 0),
            level: String(w['level'] || 'high'),
            message: String(w['message'] || 'Disk usage is elevated.'),
          }
        : undefined,
    };
  }

  async getMachineUsage(
    apiKey: string,
    machineId: string,
  ): Promise<
    Omit<CloudUsageRecord, 'id' | 'ownerId' | 'providerId' | 'machineId' | 'recordedAt'>
  > {
    const raw = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/usage`,
    );

    let computeUsd = 0;
    let diskUsd = 0;
    let egressUsd = 0;
    try {
      const listRes = await this.requestJson<{ machines?: Array<Record<string, unknown>> }>(
        apiKey,
        '/v1/usage/machines',
      );
      const match = listRes.machines?.find((item) => item['id'] === machineId);
      if (match) {
        computeUsd = Number(match['computeUSD'] ?? 0);
        diskUsd = Number(match['diskUSD'] ?? 0);
        egressUsd = Number(match['egressUSD'] ?? 0);
      }
    } catch {
      // optional cost breakdown
    }

    return {
      runningSeconds: Number(raw['runningSeconds'] ?? 0),
      vcpuSeconds: Number(raw['vcpuSeconds'] ?? 0),
      memGiBSeconds: Number(raw['memGiBSeconds'] ?? 0),
      diskGiBSeconds: Number(raw['diskGiBSeconds'] ?? 0),
      egressBytes: Number(raw['egressBytes'] ?? 0),
      computeUsd,
      diskUsd,
      egressUsd,
    };
  }

  async getMachineLogs(
    apiKey: string,
    machineId: string,
  ): Promise<{ console: string; operations: unknown[] }> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/logs?tail=150`,
    );
    return {
      console: typeof res['console'] === 'string' ? res['console'] : '',
      operations: Array.isArray(res['operations']) ? res['operations'] : [],
    };
  }

  async createSnapshot(
    apiKey: string,
    machineId: string,
    name: string,
    description?: string,
  ): Promise<CloudSnapshotInfo> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/snapshots`,
      {
        method: 'POST',
        body: JSON.stringify({ name, description: description || 'ViewSync remote browser baseline' }),
      },
    );
    return {
      id: String(res['id']),
      name: String(res['name'] || name),
      description: typeof res['description'] === 'string' ? res['description'] : undefined,
      status: String(res['status'] || 'ready'),
      template: typeof res['template'] === 'string' ? res['template'] : undefined,
      sourceMachineId: machineId,
      createdAt: String(res['createdAt'] || new Date().toISOString()),
    };
  }

  async restoreSnapshot(
    apiKey: string,
    machineId: string,
    snapshotId: string,
  ): Promise<{ operationId?: string }> {
    const res = await this.requestJson<Record<string, unknown>>(
      apiKey,
      `/v1/machines/${encodeURIComponent(machineId)}/restore`,
      {
        method: 'POST',
        body: JSON.stringify({ snapshotId, desiredState: 'running' }),
      },
    );
    const operationId = typeof res['operationId'] === 'string' ? res['operationId'] : undefined;
    if (operationId) await this.waitForOperation(apiKey, operationId, 60_000);
    return { operationId };
  }

  async ensureRemoteBrowserReady(
    apiKey: string,
    machineId: string,
    targetUrl?: string,
  ): Promise<{ desktop: CloudDesktopInfo; browserRunning: boolean; message?: string }> {
    const callDesktop = (body: Record<string, unknown>) =>
      this.requestJson<CloudDesktopInfo>(
        apiKey,
        `/v1/machines/${encodeURIComponent(machineId)}/desktop`,
        { method: 'POST', body: JSON.stringify(body), timeoutMs: 35_000 },
      );

    let desktop = await callDesktop({ action: 'status' });

    if (!desktop.installed && !desktop.installing) {
      desktop = await callDesktop({ action: 'install' });
    }

    // Poll if installing
    const installDeadline = Date.now() + 50_000;
    while (desktop.installing && !desktop.failed && Date.now() < installDeadline) {
      await sleep(1500);
      desktop = await callDesktop({ action: 'status' });
    }

    if (desktop.failed) {
      throw new InstaBoxApiError(
        500,
        'desktop_install_failed',
        desktop.hint || 'Remote desktop installation failed on the machine.',
      );
    }

    if (!desktop.running) {
      desktop = await callDesktop({ action: 'start', width: 1280, height: 800 });
      const startDeadline = Date.now() + 20_000;
      while (!desktop.running && Date.now() < startDeadline) {
        await sleep(1000);
        desktop = await callDesktop({ action: 'status' });
      }
    }

    if (!desktop.running) {
      throw new InstaBoxApiError(
        409,
        'desktop_not_running',
        desktop.hint || 'Remote desktop did not reach running state in time. Please try again.',
        { retryable: true },
      );
    }

    if (desktop.controller !== 'human') {
      try {
        desktop = await callDesktop({ action: 'takeover' });
      } catch {
        // Wayland or non-agent templates don't require takeover
      }
    }

    // Validate targetUrl strictly (http/https only) before launching Chromium inside remote desktop
    let safeUrl = 'https://www.youtube.com';
    if (targetUrl) {
      const parsed = new URL(targetUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new InstaBoxApiError(400, 'invalid_url', 'Only http and https URLs are permitted.');
      }
      safeUrl = parsed.toString();
    }

    // Launch or verify Chromium cleanly using positional parameter ($1) so URL is never interpolated in shell
    let browserRunning = false;
    let message: string | undefined;
    try {
      const execRes = await this.requestJson<{ exitCode?: number; stdout?: string; stderr?: string }>(
        apiKey,
        `/v1/machines/${encodeURIComponent(machineId)}/exec`,
        {
          method: 'POST',
          body: JSON.stringify({
            argv: [
              'bash',
              '-lc',
              'BIN=$(command -v chromium || command -v chromium-browser || command -v google-chrome || true); if [ -z "$BIN" ]; then echo "NO_CHROMIUM"; exit 12; fi; if ! pgrep -f "chromium|chrome" >/dev/null 2>&1; then DISPLAY=:0 setsid "$BIN" --no-sandbox --disable-dev-shm-usage --start-maximized "$1" >/tmp/viewsync-browser.log 2>&1 < /dev/null & sleep 1; else DISPLAY=:0 setsid "$BIN" --no-sandbox --disable-dev-shm-usage "$1" >/tmp/viewsync-browser.log 2>&1 < /dev/null & fi; echo "BROWSER_READY"',
              '_',
              safeUrl,
            ],
            timeoutSeconds: 15,
          }),
        },
      );
      const out = `${execRes.stdout || ''} ${execRes.stderr || ''}`;
      if (out.includes('NO_CHROMIUM')) {
        browserRunning = false;
        message =
          'Remote desktop is ready, but Chromium was not found in this template. Use the "agent-browser" template or install Chromium.';
      } else {
        browserRunning = execRes.exitCode === 0 || out.includes('BROWSER_READY');
      }
    } catch (err) {
      message =
        err instanceof Error
          ? `Desktop ready; browser launch check returned: ${err.message}`
          : 'Desktop ready; browser check deferred.';
    }

    return { desktop, browserRunning, message };
  }

  async revokeDesktopLinks(apiKey: string, machineId: string): Promise<void> {
    try {
      await this.requestJson(apiKey, `/v1/machines/${encodeURIComponent(machineId)}/desktop/stream`, {
        method: 'DELETE',
      });
    } catch {
      // No active public stream links to revoke
    }
  }

  openVncSocket(apiKey: string, machineId: string): WebSocket {
    return new WebSocket(`${INSTABOX_WS_BASE}/v1/machines/${encodeURIComponent(machineId)}/vnc`, {
      headers: {
        'X-API-Key': apiKey.trim(),
      },
    });
  }
}

export const instaboxProvider = new InstaboxProvider();
