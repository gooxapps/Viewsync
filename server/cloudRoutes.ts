import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  decryptProviderSecret,
  deriveKeyPrefix,
  encryptProviderSecret,
  isPersistentEncryptionConfigured,
  issueVncTicket,
} from './cloudCrypto.ts';
import {
  createCloudOperation,
  deleteProviderConnection,
  finishCloudOperation,
  getCloudSession,
  getCloudUserSettings,
  getProviderPublic,
  getProviderWithSecret,
  listCloudOperations,
  listCloudSessions,
  listCloudUsage,
  listCostHistory,
  listStoredMachines,
  markMachineBrowserState,
  recordCloudUsageSnapshot,
  recordCostHistoryEntry,
  saveCloudUserSettings,
  syncOwnerMachines,
  updateProviderTelemetry,
  updateSessionStatusesForMachine,
  upsertCloudSession,
  upsertProviderConnection,
} from './cloudStore.ts';
import { InstaBoxApiError, instaboxProvider } from './cloud/instaboxProvider.ts';
import type { CloudAccountLimits, CloudAccountUsageSummary } from './cloud/provider.ts';
import { isAllowedRequestOrigin } from './oauthHelpers.ts';

export interface CloudAuthRequest extends Request {
  workspaceOwnerId?: string;
}

// Prevent duplicate machine creation or conflicting mutations from rapid double-clicks
const inflightOps = new Set<string>();

function sanitizeHttpUrl(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

function normalizeMachineName(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
  if (!cleaned) return undefined;
  return /^[a-z]/.test(cleaned) ? cleaned : `vs-${cleaned}`.slice(0, 63);
}

function sendCloudError(res: Response, err: unknown, fallbackMessage: string): void {
  if (err instanceof InstaBoxApiError) {
    const combined =
      err.hint && !err.message.includes(err.hint)
        ? `${err.message} (${err.hint})`
        : err.message;
    res.status(err.status >= 400 && err.status < 600 ? err.status : 500).json({
      error: combined || fallbackMessage,
      code: err.code,
      hint: err.hint,
      retryable: err.retryable,
      retryAfterSeconds: err.retryAfterSeconds,
      requiredScopes: err.requiredScopes,
    });
    return;
  }
  const message =
    err instanceof Error && typeof err.message === 'string' && err.message !== '[object Object]'
      ? err.message
      : fallbackMessage;
  res.status(500).json({ error: message });
}

export function createCloudRouter(
  resolveOwner: (req: CloudAuthRequest, res: Response, next: NextFunction) => Promise<void>,
): express.Router {
  const router = express.Router();

  router.use(resolveOwner);

  const requireSafeOrigin = (req: Request, res: Response, next: NextFunction) => {
    if (!isAllowedRequestOrigin(req.headers.origin, req.headers)) {
      res.status(403).json({ error: 'Forbidden origin' });
      return;
    }
    next();
  };

  // GET /api/cloud/state - Fast local store summary (zero credentials exposed)
  router.get('/state', (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const provider = getProviderPublic(ownerId, 'instabox');
    const settings = getCloudUserSettings(ownerId);
    const machines = listStoredMachines(ownerId);
    const sessions = listCloudSessions(ownerId, 40);
    const operations = listCloudOperations(ownerId, 40);
    const costHistory = listCostHistory(ownerId, 30);
    const usageRecords = listCloudUsage(ownerId, 40);

    res.json({
      provider,
      encryptionPersistent: isPersistentEncryptionConfigured(),
      settings,
      machines,
      sessions,
      operations,
      costHistory,
      usageRecords,
    });
  });

  // POST /api/cloud/providers/instabox/test - Verify key against api.instabox.sh without saving
  router.post('/providers/instabox/test', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const ownerId = req.workspaceOwnerId!;
    let keyToTest = apiKey;

    if (!keyToTest) {
      const stored = getProviderWithSecret(ownerId, 'instabox');
      if (!stored) {
        res.status(400).json({ error: 'Please enter your InstaBox API key to test the connection.' });
        return;
      }
      try {
        keyToTest = decryptProviderSecret(stored.encryptedApiKey);
      } catch {
        res.status(400).json({
          error: 'Stored API key could not be decrypted. Please re-enter and reconnect your InstaBox key.',
        });
        return;
      }
    }

    const result = await instaboxProvider.testConnection(keyToTest);
    if (!result.ok) {
      res.status(result.errorCode === 'malformed_key' ? 400 : 401).json({
        ok: false,
        code: result.errorCode,
        error: result.errorMessage || 'InstaBox rejected this API key.',
      });
      return;
    }

    res.json({
      ok: true,
      accountEmail: result.accountEmail,
      accountName: result.accountName,
      orgId: result.orgId,
      orgName: result.orgName,
      planTier: result.planTier,
      scopes: result.scopes,
      limits: result.limits,
      usage: result.usage,
      allowedSpecs: result.allowedSpecs,
    });
  });

  // POST /api/cloud/providers/instabox/connect - Verify & encrypt key in server DB
  router.post('/providers/instabox/connect', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    const label =
      typeof req.body?.label === 'string' && req.body.label.trim()
        ? req.body.label.trim().slice(0, 80)
        : 'InstaBox Cloud';

    if (!apiKey || apiKey.length < 10) {
      res.status(400).json({ error: 'Please provide a valid InstaBox API key.' });
      return;
    }

    const verify = await instaboxProvider.testConnection(apiKey);
    if (!verify.ok) {
      res.status(401).json({
        ok: false,
        code: verify.errorCode,
        error: verify.errorMessage || 'Authentication with InstaBox failed.',
      });
      return;
    }

    const providerId = `instabox_${crypto.createHash('sha256').update(ownerId).digest('hex').slice(0, 16)}`;
    const encryptedApiKey = encryptProviderSecret(apiKey);
    const provider = upsertProviderConnection({
      id: providerId,
      ownerId,
      providerType: 'instabox',
      label,
      encryptedApiKey,
      keyPrefix: deriveKeyPrefix(apiKey),
      scopes: verify.scopes,
      accountEmail: verify.accountEmail,
      accountName: verify.accountName,
      orgId: verify.orgId,
      orgName: verify.orgName,
      planTier: verify.planTier,
      status: 'connected',
      limits: verify.limits as unknown as Record<string, unknown>,
      usage: verify.usage as unknown as Record<string, unknown>,
      allowedSpecs: verify.allowedSpecs as unknown as Array<Record<string, unknown>>,
    });

    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;
    createCloudOperation({
      id: opId,
      ownerId,
      providerId,
      operationType: 'provider_connect',
      status: 'succeeded',
      details: { orgName: verify.orgName, planTier: verify.planTier },
      createdAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
    });

    res.json({
      provider,
      encryptionPersistent: isPersistentEncryptionConfigured(),
    });
  });

  // DELETE /api/cloud/providers/instabox - Disconnect & purge stored credential
  router.delete('/providers/instabox', requireSafeOrigin, (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    deleteProviderConnection(ownerId, 'instabox');
    res.json({ disconnected: true });
  });

  // Helper to get active provider + decrypted key on backend only
  function getActiveKey(ownerId: string): { providerId: string; apiKey: string } {
    const row = getProviderWithSecret(ownerId, 'instabox');
    if (!row || row.status === 'disconnected') {
      throw new InstaBoxApiError(
        401,
        'provider_not_connected',
        'Connect your InstaBox API key in Settings → Cloud Infrastructure → InstaBox first.',
      );
    }
    try {
      const apiKey = decryptProviderSecret(row.encryptedApiKey);
      return { providerId: row.id, apiKey };
    } catch {
      throw new InstaBoxApiError(
        401,
        'credential_decrypt_failed',
        'Stored InstaBox key needs to be reconnected in Settings → Cloud Infrastructure.',
      );
    }
  }

  // GET /api/cloud/dashboard - Live pull from InstaBox API
  router.get('/dashboard', async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const row = getProviderWithSecret(ownerId, 'instabox');
    if (!row) {
      res.json({
        connected: false,
        provider: null,
        templates: [],
        snapshots: [],
        machines: [],
        sessions: listCloudSessions(ownerId, 40),
        operations: listCloudOperations(ownerId, 40),
        costHistory: listCostHistory(ownerId, 30),
        settings: getCloudUserSettings(ownerId),
      });
      return;
    }

    let apiKey: string;
    try {
      apiKey = decryptProviderSecret(row.encryptedApiKey);
    } catch {
      updateProviderTelemetry(ownerId, 'instabox', {
        status: 'error',
        lastError: 'Stored key could not be decrypted; please reconnect.',
      });
      res.status(401).json({
        connected: false,
        error: 'Stored key could not be decrypted; please reconnect in Settings → Cloud Infrastructure.',
      });
      return;
    }

    try {
      const [verify, machines, templates, snapshots] = await Promise.all([
        instaboxProvider.testConnection(apiKey),
        instaboxProvider.listMachines(apiKey, ownerId, row.id),
        instaboxProvider.listTemplates(apiKey).catch(() => []),
        instaboxProvider.listSnapshots(apiKey).catch(() => []),
      ]);

      if (!verify.ok) {
        updateProviderTelemetry(ownerId, 'instabox', {
          status: 'error',
          lastError: verify.errorMessage,
        });
        res.status(401).json({
          connected: false,
          code: verify.errorCode,
          error: verify.errorMessage || 'InstaBox authentication failed.',
        });
        return;
      }

      updateProviderTelemetry(ownerId, 'instabox', {
        status: 'connected',
        limits: verify.limits as unknown as Record<string, unknown>,
        usage: verify.usage as unknown as Record<string, unknown>,
        allowedSpecs: verify.allowedSpecs as unknown as Array<Record<string, unknown>>,
        planTier: verify.planTier,
        orgName: verify.orgName,
        accountEmail: verify.accountEmail,
        accountName: verify.accountName,
        scopes: verify.scopes,
      });

      // Optionally enrich running machines with recent metrics (capped to first 8 running machines to stay lightweight)
      const runningMachines = machines.filter((m) => m.state === 'running').slice(0, 8);
      await Promise.all(
        runningMachines.map(async (m) => {
          try {
            m.lastMetrics = await instaboxProvider.getMachineMetrics(apiKey, m.externalId);
          } catch {
            // metrics unavailable right after boot
          }
        }),
      );

      syncOwnerMachines(ownerId, row.id, machines);

      // Update active sessions with live machine states
      for (const m of machines) {
        updateSessionStatusesForMachine(ownerId, m.externalId, m.state);
      }

      // Record monthly cost snapshot point
      const nowIso = new Date().toISOString();
      const periodMonth = nowIso.slice(0, 7);
      const existingHistory = listCostHistory(ownerId, 1);
      const lastPoint = existingHistory[0];
      const elapsedSinceLast = lastPoint
        ? Date.now() - new Date(lastPoint.recordedAt).getTime()
        : Infinity;
      if (elapsedSinceLast >= 120_000 || !lastPoint || lastPoint.costUsd !== verify.usage.costUSD) {
        recordCostHistoryEntry({
          id: `cost_${crypto.randomBytes(8).toString('hex')}`,
          ownerId,
          providerId: row.id,
          periodMonth,
          costUsd: verify.usage.costUSD,
          allowanceUsd: verify.usage.allowanceUSD,
          creditRemainingUsd: verify.usage.creditRemainingUSD,
          recordedAt: nowIso,
        });
      }

      res.json({
        connected: true,
        provider: getProviderPublic(ownerId, 'instabox'),
        templates,
        snapshots,
        machines: listStoredMachines(ownerId),
        sessions: listCloudSessions(ownerId, 40),
        operations: listCloudOperations(ownerId, 40),
        costHistory: listCostHistory(ownerId, 30),
        usageRecords: listCloudUsage(ownerId, 40),
        settings: getCloudUserSettings(ownerId),
      });
    } catch (err) {
      sendCloudError(res, err, 'Failed to load InstaBox cloud infrastructure.');
    }
  });

  // POST /api/cloud/machines - Explicit, user-confirmed machine creation with cost & capacity protection
  router.post('/machines', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    if (req.body?.confirmedBillable !== true) {
      res.status(400).json({
        error: 'Explicit user confirmation is required before creating a cloud machine.',
      });
      return;
    }

    const name = normalizeMachineName(req.body?.name);
    const templateId =
      typeof req.body?.templateId === 'string' && req.body.templateId.trim()
        ? req.body.templateId.trim()
        : 'agent-browser';
    const snapshotId =
      typeof req.body?.snapshotId === 'string' && req.body.snapshotId.trim()
        ? req.body.snapshotId.trim()
        : undefined;
    const vcpus = typeof req.body?.vcpus === 'number' ? req.body.vcpus : undefined;
    const memMiB = typeof req.body?.memMiB === 'number' ? req.body.memMiB : undefined;
    const persistentDiskGiB =
      typeof req.body?.persistentDiskGiB === 'number' ? req.body.persistentDiskGiB : undefined;
    const autoSuspendAfterSeconds =
      typeof req.body?.autoSuspendAfterSeconds === 'number'
        ? req.body.autoSuspendAfterSeconds
        : getCloudUserSettings(ownerId).defaultAutoPauseSeconds;
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : crypto.randomUUID();

    const lockKey = `create_${ownerId}_${idempotencyKey}`;
    if (inflightOps.has(lockKey)) {
      res.status(409).json({
        error: 'Machine creation is already in progress. Please wait before clicking again.',
        code: 'duplicate_request',
      });
      return;
    }

    let labels: Record<string, string> | undefined;
    if (req.body?.labels && typeof req.body.labels === 'object' && !Array.isArray(req.body.labels)) {
      labels = {};
      for (const [k, v] of Object.entries(req.body.labels as Record<string, unknown>).slice(0, 10)) {
        if (typeof v === 'string' && k.trim()) {
          labels[k.trim().slice(0, 40)] = v.trim().slice(0, 120);
        }
      }
    }

    inflightOps.add(lockKey);
    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      const settings = getCloudUserSettings(ownerId);

      // Verify monthly spend cap & account capacity before provisioning
      const verify = await instaboxProvider.testConnection(apiKey);
      if (!verify.ok) {
        res.status(401).json({ error: verify.errorMessage || 'InstaBox authentication failed.' });
        return;
      }

      const limits = verify.limits as CloudAccountLimits;
      const usage = verify.usage as CloudAccountUsageSummary;

      if (
        settings.monthlySpendLimitUsd > 0 &&
        usage.costUSD >= settings.monthlySpendLimitUsd &&
        verify.planTier !== 'free'
      ) {
        res.status(402).json({
          code: 'viewsync_spend_limit_reached',
          error: `Monthly spending limit of $${settings.monthlySpendLimitUsd.toFixed(2)} reached (current: $${usage.costUSD.toFixed(2)}). Increase your limit in Cloud Settings to proceed.`,
        });
        return;
      }

      if (typeof limits.maxRunning === 'number' && limits.maxRunning > 0 && usage.running >= limits.maxRunning) {
        res.status(409).json({
          code: 'quota_exceeded',
          error: `Running machine limit reached (${usage.running}/${limits.maxRunning}). Pause or stop an existing machine first.`,
        });
        return;
      }

      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        operationType: 'machine_create',
        idempotencyKey,
        status: 'running',
        details: { name, templateId, snapshotId, vcpus, memMiB, persistentDiskGiB },
        createdAt: new Date().toISOString(),
      });

      const { machine, operationId } = await instaboxProvider.createMachine(
        apiKey,
        ownerId,
        providerId,
        {
          name,
          templateId,
          snapshotId,
          vcpus,
          memMiB,
          persistentDiskGiB,
          autoSuspendAfterSeconds,
          labels: { app: 'viewsync', ...(labels || {}) },
          idempotencyKey,
        },
      );

      finishCloudOperation(ownerId, opId, 'succeeded', undefined, operationId);
      const allMachines = await instaboxProvider.listMachines(apiKey, ownerId, providerId);
      syncOwnerMachines(ownerId, providerId, allMachines);

      res.status(201).json({ machine });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : 'Machine creation failed',
      );
      sendCloudError(res, err, 'Failed to create cloud machine.');
    } finally {
      inflightOps.delete(lockKey);
    }
  });

  // Machine lifecycle helper
  async function runMachineLifecycle(
    req: CloudAuthRequest,
    res: Response,
    opType: 'start' | 'pause' | 'resume' | 'stop' | 'restart' | 'delete',
  ): Promise<void> {
    const ownerId = req.workspaceOwnerId!;
    const machineId = String(req.params['id'] || '').trim();
    if (!machineId) {
      res.status(400).json({ error: 'Missing machine ID.' });
      return;
    }

    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string' && req.body.idempotencyKey.trim()
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : crypto.randomUUID();

    const lockKey = `${opType}_${ownerId}_${machineId}`;
    if (inflightOps.has(lockKey)) {
      res.status(409).json({
        error: `Operation ${opType} is already running on this machine.`,
        code: 'operation_in_progress',
      });
      return;
    }

    inflightOps.add(lockKey);
    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        machineId,
        operationType: `machine_${opType}`,
        idempotencyKey,
        status: 'running',
        createdAt: new Date().toISOString(),
      });

      let externalOperationId: string | undefined;
      if (opType === 'start') {
        externalOperationId = (await instaboxProvider.startMachine(apiKey, machineId, idempotencyKey)).operationId;
      } else if (opType === 'pause') {
        externalOperationId = (await instaboxProvider.pauseMachine(apiKey, machineId, idempotencyKey)).operationId;
        updateSessionStatusesForMachine(ownerId, machineId, 'suspended', 'disconnected', 'stopped');
      } else if (opType === 'resume') {
        externalOperationId = (await instaboxProvider.resumeMachine(apiKey, machineId, idempotencyKey)).operationId;
      } else if (opType === 'stop') {
        externalOperationId = (await instaboxProvider.stopMachine(apiKey, machineId, idempotencyKey, Boolean(req.body?.discardMemory))).operationId;
        updateSessionStatusesForMachine(ownerId, machineId, 'stopped', 'closed', 'stopped', true);
      } else if (opType === 'restart') {
        externalOperationId = (await instaboxProvider.restartMachine(apiKey, machineId, idempotencyKey)).operationId;
      } else if (opType === 'delete') {
        await instaboxProvider.deleteMachine(apiKey, machineId, idempotencyKey);
        updateSessionStatusesForMachine(ownerId, machineId, 'deleted', 'closed', 'stopped', true);
      }

      finishCloudOperation(ownerId, opId, 'succeeded', undefined, externalOperationId);
      const machines = await instaboxProvider.listMachines(apiKey, ownerId, providerId);
      syncOwnerMachines(ownerId, providerId, machines);
      res.json({ ok: true, machines: listStoredMachines(ownerId) });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : `Failed to ${opType} machine`,
      );
      sendCloudError(res, err, `Failed to ${opType} cloud machine.`);
    } finally {
      inflightOps.delete(lockKey);
    }
  }

  router.post('/machines/:id/start', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'start'),
  );
  router.post('/machines/:id/pause', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'pause'),
  );
  router.post('/machines/:id/resume', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'resume'),
  );
  router.post('/machines/:id/stop', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'stop'),
  );
  router.post('/machines/:id/restart', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'restart'),
  );
  router.delete('/machines/:id', requireSafeOrigin, (req: CloudAuthRequest, res: Response) =>
    runMachineLifecycle(req, res, 'delete'),
  );

  // PATCH /api/cloud/machines/:id/resize
  router.patch('/machines/:id/resize', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const machineId = String(req.params['id'] || '').trim();
    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;
    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        machineId,
        operationType: 'machine_resize',
        status: 'running',
        details: req.body as Record<string, unknown>,
        createdAt: new Date().toISOString(),
      });

      await instaboxProvider.resizeMachine(apiKey, machineId, {
        name: normalizeMachineName(req.body?.name),
        vcpus: typeof req.body?.vcpus === 'number' ? req.body.vcpus : undefined,
        memMiB: typeof req.body?.memMiB === 'number' ? req.body.memMiB : undefined,
        persistentDiskGiB:
          typeof req.body?.persistentDiskGiB === 'number' ? req.body.persistentDiskGiB : undefined,
        autoSuspendAfterSeconds:
          typeof req.body?.autoSuspendAfterSeconds === 'number'
            ? req.body.autoSuspendAfterSeconds
            : undefined,
      });

      finishCloudOperation(ownerId, opId, 'succeeded');
      const machines = await instaboxProvider.listMachines(apiKey, ownerId, providerId);
      syncOwnerMachines(ownerId, providerId, machines);
      res.json({ ok: true, machines: listStoredMachines(ownerId) });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : 'Resize failed',
      );
      sendCloudError(res, err, 'Failed to resize cloud machine.');
    }
  });

  // GET /api/cloud/machines/:id/details - Live details, metrics, usage & console logs
  router.get('/machines/:id/details', async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const machineId = String(req.params['id'] || '').trim();
    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      const [machine, metrics, usage, logs] = await Promise.all([
        instaboxProvider.getMachine(apiKey, ownerId, providerId, machineId),
        instaboxProvider.getMachineMetrics(apiKey, machineId).catch(() => null),
        instaboxProvider.getMachineUsage(apiKey, machineId).catch(() => null),
        instaboxProvider.getMachineLogs(apiKey, machineId).catch(() => ({ console: '', operations: [] })),
      ]);

      if (usage) {
        recordCloudUsageSnapshot({
          id: `usg_${crypto.randomBytes(8).toString('hex')}`,
          ownerId,
          providerId,
          machineId,
          ...usage,
          recordedAt: new Date().toISOString(),
        });
      }

      res.json({ machine, metrics, usage, logs });
    } catch (err) {
      sendCloudError(res, err, 'Failed to load machine telemetry and logs.');
    }
  });

  // POST /api/cloud/machines/:id/snapshots - Save reusable snapshot
  router.post('/machines/:id/snapshots', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const machineId = String(req.params['id'] || '').trim();
    const name = normalizeMachineName(req.body?.name) || `viewsync-browser-${Date.now()}`;
    const description =
      typeof req.body?.description === 'string' ? req.body.description.slice(0, 240) : undefined;
    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        machineId,
        operationType: 'snapshot_create',
        status: 'running',
        details: { name },
        createdAt: new Date().toISOString(),
      });
      const snapshot = await instaboxProvider.createSnapshot(apiKey, machineId, name, description);
      finishCloudOperation(ownerId, opId, 'succeeded');
      res.status(201).json({ snapshot });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : 'Snapshot creation failed',
      );
      sendCloudError(res, err, 'Failed to create machine snapshot.');
    }
  });

  // POST /api/cloud/machines/:id/restore - Restore machine from snapshot
  router.post('/machines/:id/restore', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const machineId = String(req.params['id'] || '').trim();
    const snapshotId = typeof req.body?.snapshotId === 'string' ? req.body.snapshotId.trim() : '';
    if (!snapshotId) {
      res.status(400).json({ error: 'snapshotId is required.' });
      return;
    }
    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        machineId,
        operationType: 'snapshot_restore',
        status: 'running',
        details: { snapshotId },
        createdAt: new Date().toISOString(),
      });
      const { operationId } = await instaboxProvider.restoreSnapshot(apiKey, machineId, snapshotId);
      finishCloudOperation(ownerId, opId, 'succeeded', undefined, operationId);
      const machines = await instaboxProvider.listMachines(apiKey, ownerId, providerId);
      syncOwnerMachines(ownerId, providerId, machines);
      res.json({ ok: true, machines: listStoredMachines(ownerId) });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : 'Snapshot restore failed',
      );
      sendCloudError(res, err, 'Failed to restore machine snapshot.');
    }
  });

  // POST /api/cloud/sessions/launch - Start desktop + Chromium & issue private short-lived WS ticket
  router.post('/sessions/launch', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const machineId = typeof req.body?.machineId === 'string' ? req.body.machineId.trim() : '';
    if (!machineId) {
      res.status(400).json({ error: 'Please select a cloud machine first.' });
      return;
    }

    const startUrl = sanitizeHttpUrl(req.body?.targetUrl);
    const viewOnly = Boolean(req.body?.viewOnly);
    const stopOnClose =
      typeof req.body?.stopOnClose === 'boolean'
        ? req.body.stopOnClose
        : getCloudUserSettings(ownerId).autoStopOnSessionClose;

    const opId = `op_${crypto.randomBytes(8).toString('hex')}`;
    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      createCloudOperation({
        id: opId,
        ownerId,
        providerId,
        machineId,
        operationType: 'desktop_session_launch',
        status: 'running',
        details: { startUrl, viewOnly },
        createdAt: new Date().toISOString(),
      });

      let machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, machineId);
      if (machine.state === 'suspended' || machine.state === 'suspending') {
        await instaboxProvider.resumeMachine(apiKey, machineId, crypto.randomUUID());
        machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, machineId);
      } else if (machine.state === 'stopped' || machine.state === 'stopping') {
        await instaboxProvider.startMachine(apiKey, machineId, crypto.randomUUID());
        machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, machineId);
      }

      if (machine.state !== 'running') {
        throw new InstaBoxApiError(
          409,
          'machine_not_running',
          `Machine is currently "${machine.state}" and could not reach running state.`,
          { retryable: true },
        );
      }

      const { desktop, browserRunning, message } = await instaboxProvider.ensureRemoteBrowserReady(
        apiKey,
        machineId,
        startUrl,
      );

      markMachineBrowserState(ownerId, machineId, desktop.running, browserRunning);

      const sessionId = `sess_${crypto.randomBytes(8).toString('hex')}`;
      const nowIso = new Date().toISOString();
      const session = upsertCloudSession({
        id: sessionId,
        ownerId,
        providerId,
        machineId: machine.externalId,
        machineName: machine.name,
        machineState: machine.state,
        browserStatus: browserRunning ? 'chromium_ready' : 'initializing',
        connectionStatus: 'connected',
        startUrl,
        vcpus: machine.vcpus,
        memMiB: machine.memMiB,
        hourlyCostUsd: machine.hourlyCostUsd,
        estimatedCostUsd: 0,
        stopOnClose,
        startedAt: nowIso,
        lastActiveAt: nowIso,
      });

      const { ticket, expiresAt } = issueVncTicket({
        ownerId,
        providerId,
        machineId: machine.externalId,
        sessionId,
        viewOnly,
      });

      finishCloudOperation(ownerId, opId, 'succeeded');

      res.json({
        session,
        machine,
        desktop,
        browserRunning,
        notice: message,
        wsTicket: ticket,
        ticketExpiresAt: expiresAt,
      });
    } catch (err) {
      finishCloudOperation(
        ownerId,
        opId,
        'failed',
        err instanceof Error ? err.message : 'Failed to launch remote desktop session',
      );
      sendCloudError(res, err, 'Failed to launch remote browser desktop.');
    }
  });

  // POST /api/cloud/sessions/:id/reconnect - Re-issue fresh short-lived private WS ticket
  router.post('/sessions/:id/reconnect', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const sessionId = String(req.params['id'] || '').trim();
    const session = getCloudSession(ownerId, sessionId);
    if (!session) {
      res.status(404).json({ error: 'Remote session not found.' });
      return;
    }

    const viewOnly = Boolean(req.body?.viewOnly);
    const targetUrl = sanitizeHttpUrl(req.body?.targetUrl);

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      let machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, session.machineId);
      if (machine.state === 'suspended') {
        await instaboxProvider.resumeMachine(apiKey, machine.externalId, crypto.randomUUID());
        machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, session.machineId);
      } else if (machine.state === 'stopped') {
        await instaboxProvider.startMachine(apiKey, machine.externalId, crypto.randomUUID());
        machine = await instaboxProvider.getMachine(apiKey, ownerId, providerId, session.machineId);
      }

      const { desktop, browserRunning, message } = await instaboxProvider.ensureRemoteBrowserReady(
        apiKey,
        machine.externalId,
        targetUrl,
      );

      const elapsedHours = Math.max(
        0,
        (Date.now() - new Date(session.startedAt).getTime()) / 3_600_000,
      );
      const updated = upsertCloudSession({
        ...session,
        machineState: machine.state,
        browserStatus: browserRunning ? 'chromium_ready' : 'initializing',
        connectionStatus: 'connected',
        startUrl: targetUrl || session.startUrl,
        estimatedCostUsd: Number((elapsedHours * session.hourlyCostUsd).toFixed(4)),
        lastActiveAt: new Date().toISOString(),
        endedAt: undefined,
      });

      const { ticket, expiresAt } = issueVncTicket({
        ownerId,
        providerId,
        machineId: machine.externalId,
        sessionId: updated.id,
        viewOnly,
      });

      res.json({
        session: updated,
        machine,
        desktop,
        browserRunning,
        notice: message,
        wsTicket: ticket,
        ticketExpiresAt: expiresAt,
      });
    } catch (err) {
      sendCloudError(res, err, 'Failed to reconnect remote desktop session.');
    }
  });

  // POST /api/cloud/sessions/:id/navigate - Open URL in remote Chromium without tearing down VNC session
  router.post('/sessions/:id/navigate', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const sessionId = String(req.params['id'] || '').trim();
    const session = getCloudSession(ownerId, sessionId);
    if (!session) {
      res.status(404).json({ error: 'Remote session not found.' });
      return;
    }
    const targetUrl = sanitizeHttpUrl(req.body?.targetUrl);
    if (!targetUrl) {
      res.status(400).json({ error: 'Please enter a valid http:// or https:// URL.' });
      return;
    }
    try {
      const { apiKey } = getActiveKey(ownerId);
      const { desktop, browserRunning, message } = await instaboxProvider.ensureRemoteBrowserReady(
        apiKey,
        session.machineId,
        targetUrl,
      );
      const updated = upsertCloudSession({
        ...session,
        browserStatus: browserRunning ? 'chromium_ready' : session.browserStatus,
        startUrl: targetUrl,
        lastActiveAt: new Date().toISOString(),
      });
      res.json({ session: updated, desktop, browserRunning, notice: message });
    } catch (err) {
      sendCloudError(res, err, 'Failed to navigate remote browser.');
    }
  });

  // POST /api/cloud/sessions/:id/terminate - Close session and optionally stop machine
  router.post('/sessions/:id/terminate', requireSafeOrigin, async (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const sessionId = String(req.params['id'] || '').trim();
    const session = getCloudSession(ownerId, sessionId);
    if (!session) {
      res.status(404).json({ error: 'Remote session not found.' });
      return;
    }

    const stopMachine =
      typeof req.body?.stopMachine === 'boolean' ? req.body.stopMachine : session.stopOnClose;
    const pauseMachine = Boolean(req.body?.pauseMachine);

    try {
      const { providerId, apiKey } = getActiveKey(ownerId);
      await instaboxProvider.revokeDesktopLinks(apiKey, session.machineId);

      let machineState = session.machineState;
      let stopWarning: string | undefined;
      if (stopMachine) {
        try {
          await instaboxProvider.stopMachine(apiKey, session.machineId, crypto.randomUUID(), true);
          const refreshed = await instaboxProvider
            .getMachine(apiKey, ownerId, providerId, session.machineId)
            .catch(() => null);
          machineState = refreshed?.state || 'stopped';
        } catch (stopErr) {
          const refreshed = await instaboxProvider
            .getMachine(apiKey, ownerId, providerId, session.machineId)
            .catch(() => null);
          machineState = refreshed?.state || machineState;
          if (machineState !== 'stopped' && machineState !== 'stopping') {
            stopWarning =
              stopErr instanceof Error
                ? `Session closed, but InstaBox could not stop the machine yet: ${stopErr.message}`
                : 'Session closed, but the cloud machine is still running.';
          }
        }
      } else if (pauseMachine) {
        try {
          await instaboxProvider.pauseMachine(apiKey, session.machineId, crypto.randomUUID());
          machineState = 'suspended';
        } catch (pauseErr) {
          stopWarning =
            pauseErr instanceof Error
              ? `Session closed, but pause reported: ${pauseErr.message}`
              : undefined;
        }
      }

      const elapsedHours = Math.max(
        0,
        (Date.now() - new Date(session.startedAt).getTime()) / 3_600_000,
      );
      const closed = upsertCloudSession({
        ...session,
        machineState,
        browserStatus: 'stopped',
        connectionStatus: 'closed',
        estimatedCostUsd: Number((elapsedHours * session.hourlyCostUsd).toFixed(4)),
        lastActiveAt: new Date().toISOString(),
        endedAt: new Date().toISOString(),
      });

      const machines = await instaboxProvider.listMachines(apiKey, ownerId, providerId).catch(() => []);
      if (machines.length > 0) {
        syncOwnerMachines(ownerId, providerId, machines);
      }

      res.json({ session: closed, machines: listStoredMachines(ownerId), warning: stopWarning });
    } catch (err) {
      sendCloudError(res, err, 'Failed to terminate remote session.');
    }
  });

  // PUT /api/cloud/settings - Cloud spending limits, auto-pause, auto-stop & snapshot defaults
  router.put('/settings', requireSafeOrigin, (req: CloudAuthRequest, res: Response) => {
    const ownerId = req.workspaceOwnerId!;
    const saved = saveCloudUserSettings(ownerId, {
      monthlySpendLimitUsd:
        typeof req.body?.monthlySpendLimitUsd === 'number'
          ? req.body.monthlySpendLimitUsd
          : undefined,
      warningThresholdPct:
        typeof req.body?.warningThresholdPct === 'number'
          ? req.body.warningThresholdPct
          : undefined,
      defaultAutoPauseSeconds:
        typeof req.body?.defaultAutoPauseSeconds === 'number'
          ? req.body.defaultAutoPauseSeconds
          : undefined,
      autoStopOnSessionClose:
        typeof req.body?.autoStopOnSessionClose === 'boolean'
          ? req.body.autoStopOnSessionClose
          : undefined,
      autoCleanupIdleMinutes:
        typeof req.body?.autoCleanupIdleMinutes === 'number'
          ? req.body.autoCleanupIdleMinutes
          : undefined,
      reusableSnapshotId:
        req.body?.reusableSnapshotId === null || typeof req.body?.reusableSnapshotId === 'string'
          ? (req.body.reusableSnapshotId as string | null) ?? undefined
          : undefined,
    });
    res.json({ settings: saved });
  });

  return router;
}
