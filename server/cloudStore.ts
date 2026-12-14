import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  CloudCostHistoryRecord,
  CloudMachineRecord,
  CloudOperationRecord,
  CloudProviderPublicRecord,
  CloudSessionRecord,
  CloudUsageRecord,
  CloudUserSettingsRecord,
} from './cloud/provider.ts';

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbDir = path.resolve('.data');
  fs.mkdirSync(dbDir, { recursive: true });
  const dbPath = path.join(dbDir, 'viewsync_cloud.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS cloud_providers (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_type TEXT NOT NULL,
      label TEXT NOT NULL,
      encrypted_api_key TEXT NOT NULL,
      key_prefix TEXT NOT NULL,
      scopes_json TEXT NOT NULL,
      account_email TEXT,
      account_name TEXT,
      org_id TEXT,
      org_name TEXT,
      plan_tier TEXT,
      status TEXT NOT NULL,
      last_error TEXT,
      last_verified_at TEXT,
      limits_json TEXT NOT NULL,
      usage_json TEXT NOT NULL,
      allowed_specs_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_providers_owner ON cloud_providers(owner_id, provider_type);

    CREATE TABLE IF NOT EXISTS cloud_machines (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      name TEXT NOT NULL,
      template_id TEXT NOT NULL,
      state TEXT NOT NULL,
      vcpus INTEGER NOT NULL,
      mem_mib INTEGER NOT NULL,
      disk_gib INTEGER NOT NULL,
      auto_suspend_seconds INTEGER NOT NULL,
      max_run_minutes INTEGER NOT NULL,
      labels_json TEXT NOT NULL,
      snapshot_id TEXT,
      browser_ready INTEGER NOT NULL DEFAULT 0,
      desktop_running INTEGER NOT NULL DEFAULT 0,
      hourly_cost_usd REAL NOT NULL DEFAULT 0,
      last_metrics_json TEXT,
      last_error TEXT,
      last_synced_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_cloud_machines_owner_ext ON cloud_machines(owner_id, provider_id, external_id);

    CREATE TABLE IF NOT EXISTS cloud_sessions (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      machine_id TEXT NOT NULL,
      machine_name TEXT NOT NULL,
      machine_state TEXT NOT NULL,
      browser_status TEXT NOT NULL,
      connection_status TEXT NOT NULL,
      start_url TEXT,
      vcpus INTEGER NOT NULL,
      mem_mib INTEGER NOT NULL,
      hourly_cost_usd REAL NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      stop_on_close INTEGER NOT NULL DEFAULT 1,
      started_at TEXT NOT NULL,
      last_active_at TEXT NOT NULL,
      ended_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_sessions_owner ON cloud_sessions(owner_id, started_at DESC);

    CREATE TABLE IF NOT EXISTS cloud_usage (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      machine_id TEXT NOT NULL,
      running_seconds INTEGER NOT NULL DEFAULT 0,
      vcpu_seconds REAL NOT NULL DEFAULT 0,
      mem_gib_seconds REAL NOT NULL DEFAULT 0,
      disk_gib_seconds REAL NOT NULL DEFAULT 0,
      egress_bytes INTEGER NOT NULL DEFAULT 0,
      compute_usd REAL NOT NULL DEFAULT 0,
      disk_usd REAL NOT NULL DEFAULT 0,
      egress_usd REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_usage_owner ON cloud_usage(owner_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS cloud_cost_history (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      period_month TEXT NOT NULL,
      cost_usd REAL NOT NULL DEFAULT 0,
      allowance_usd REAL NOT NULL DEFAULT 0,
      credit_remaining_usd REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_cost_owner ON cloud_cost_history(owner_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS cloud_operations (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      machine_id TEXT,
      operation_type TEXT NOT NULL,
      external_operation_id TEXT,
      idempotency_key TEXT,
      status TEXT NOT NULL,
      details_json TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_cloud_ops_owner ON cloud_operations(owner_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS cloud_user_settings (
      owner_id TEXT PRIMARY KEY,
      monthly_spend_limit_usd REAL NOT NULL DEFAULT 25,
      warning_threshold_pct INTEGER NOT NULL DEFAULT 80,
      default_auto_pause_seconds INTEGER NOT NULL DEFAULT 600,
      auto_stop_on_session_close INTEGER NOT NULL DEFAULT 1,
      auto_cleanup_idle_minutes INTEGER NOT NULL DEFAULT 30,
      reusable_snapshot_id TEXT,
      updated_at TEXT NOT NULL
    );
  `);

  dbInstance = db;
  return db;
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export interface StoredProviderSecretRow extends CloudProviderPublicRecord {
  encryptedApiKey: string;
}

export function upsertProviderConnection(params: {
  id: string;
  ownerId: string;
  providerType: 'instabox';
  label: string;
  encryptedApiKey: string;
  keyPrefix: string;
  scopes: string[];
  accountEmail?: string;
  accountName?: string;
  orgId?: string;
  orgName?: string;
  planTier?: string;
  status: 'connected' | 'error' | 'disconnected';
  lastError?: string;
  limits: Record<string, unknown>;
  usage: Record<string, unknown>;
  allowedSpecs: Array<Record<string, unknown>>;
}): CloudProviderPublicRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO cloud_providers (
      id, owner_id, provider_type, label, encrypted_api_key, key_prefix, scopes_json,
      account_email, account_name, org_id, org_name, plan_tier, status, last_error,
      last_verified_at, limits_json, usage_json, allowed_specs_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      label = excluded.label,
      encrypted_api_key = excluded.encrypted_api_key,
      key_prefix = excluded.key_prefix,
      scopes_json = excluded.scopes_json,
      account_email = excluded.account_email,
      account_name = excluded.account_name,
      org_id = excluded.org_id,
      org_name = excluded.org_name,
      plan_tier = excluded.plan_tier,
      status = excluded.status,
      last_error = excluded.last_error,
      last_verified_at = excluded.last_verified_at,
      limits_json = excluded.limits_json,
      usage_json = excluded.usage_json,
      allowed_specs_json = excluded.allowed_specs_json,
      updated_at = excluded.updated_at`,
  ).run(
    params.id,
    params.ownerId,
    params.providerType,
    params.label,
    params.encryptedApiKey,
    params.keyPrefix,
    JSON.stringify(params.scopes),
    params.accountEmail || null,
    params.accountName || null,
    params.orgId || null,
    params.orgName || null,
    params.planTier || null,
    params.status,
    params.lastError || null,
    now,
    JSON.stringify(params.limits),
    JSON.stringify(params.usage),
    JSON.stringify(params.allowedSpecs),
    now,
    now,
  );

  return getProviderPublic(params.ownerId, params.providerType)!;
}

export function updateProviderTelemetry(
  ownerId: string,
  providerType: 'instabox',
  patch: {
    status: 'connected' | 'error';
    lastError?: string;
    limits?: Record<string, unknown>;
    usage?: Record<string, unknown>;
    allowedSpecs?: Array<Record<string, unknown>>;
    planTier?: string;
    orgName?: string;
    accountEmail?: string;
    accountName?: string;
    scopes?: string[];
  },
): void {
  const db = getDb();
  const existing = getProviderWithSecret(ownerId, providerType);
  if (!existing) return;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE cloud_providers SET
      status = ?,
      last_error = ?,
      last_verified_at = ?,
      limits_json = ?,
      usage_json = ?,
      allowed_specs_json = ?,
      plan_tier = ?,
      org_name = ?,
      account_email = ?,
      account_name = ?,
      scopes_json = ?,
      updated_at = ?
     WHERE owner_id = ? AND provider_type = ?`,
  ).run(
    patch.status,
    patch.lastError || null,
    now,
    JSON.stringify(patch.limits ?? existing.limits),
    JSON.stringify(patch.usage ?? existing.usage),
    JSON.stringify(patch.allowedSpecs ?? existing.allowedSpecs),
    patch.planTier ?? existing.planTier ?? null,
    patch.orgName ?? existing.orgName ?? null,
    patch.accountEmail ?? existing.accountEmail ?? null,
    patch.accountName ?? existing.accountName ?? null,
    JSON.stringify(patch.scopes ?? existing.scopes),
    now,
    ownerId,
    providerType,
  );
}

function mapProviderRow(row: Record<string, unknown>): StoredProviderSecretRow {
  return {
    id: String(row['id']),
    ownerId: String(row['owner_id']),
    providerType: String(row['provider_type']) as 'instabox',
    label: String(row['label']),
    encryptedApiKey: String(row['encrypted_api_key']),
    keyPrefix: String(row['key_prefix']),
    scopes: safeJsonParse<string[]>(row['scopes_json'], []),
    accountEmail: row['account_email'] ? String(row['account_email']) : undefined,
    accountName: row['account_name'] ? String(row['account_name']) : undefined,
    orgId: row['org_id'] ? String(row['org_id']) : undefined,
    orgName: row['org_name'] ? String(row['org_name']) : undefined,
    planTier: row['plan_tier'] ? String(row['plan_tier']) : undefined,
    status: String(row['status']) as 'connected' | 'error' | 'disconnected',
    lastError: row['last_error'] ? String(row['last_error']) : undefined,
    lastVerifiedAt: row['last_verified_at'] ? String(row['last_verified_at']) : undefined,
    limits: safeJsonParse<Record<string, unknown>>(row['limits_json'], {}),
    usage: safeJsonParse<Record<string, unknown>>(row['usage_json'], {}),
    allowedSpecs: safeJsonParse<Array<Record<string, unknown>>>(row['allowed_specs_json'], []),
    createdAt: String(row['created_at']),
    updatedAt: String(row['updated_at']),
  };
}

export function getProviderWithSecret(
  ownerId: string,
  providerType: 'instabox' = 'instabox',
): StoredProviderSecretRow | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM cloud_providers WHERE owner_id = ? AND provider_type = ? LIMIT 1`,
    )
    .get(ownerId, providerType) as Record<string, unknown> | undefined;
  return row ? mapProviderRow(row) : null;
}

export function getProviderPublic(
  ownerId: string,
  providerType: 'instabox' = 'instabox',
): CloudProviderPublicRecord | null {
  const row = getProviderWithSecret(ownerId, providerType);
  if (!row) return null;
  const { encryptedApiKey: _omit, ...pub } = row;
  void _omit;
  return pub;
}

export function deleteProviderConnection(
  ownerId: string,
  providerType: 'instabox' = 'instabox',
): void {
  const db = getDb();
  db.prepare(`DELETE FROM cloud_providers WHERE owner_id = ? AND provider_type = ?`).run(
    ownerId,
    providerType,
  );
}

export function syncOwnerMachines(
  ownerId: string,
  providerId: string,
  machines: CloudMachineRecord[],
): void {
  const db = getDb();
  const now = new Date().toISOString();
  const existingRows = db
    .prepare(`SELECT external_id, browser_ready, desktop_running, last_metrics_json FROM cloud_machines WHERE owner_id = ? AND provider_id = ?`)
    .all(ownerId, providerId) as Array<Record<string, unknown>>;
  const existingMap = new Map(existingRows.map((r) => [String(r['external_id']), r]));

  const extIds = new Set(machines.map((m) => m.externalId));
  for (const prev of existingRows) {
    const extId = String(prev['external_id']);
    if (!extIds.has(extId)) {
      db.prepare(
        `DELETE FROM cloud_machines WHERE owner_id = ? AND provider_id = ? AND external_id = ?`,
      ).run(ownerId, providerId, extId);
    }
  }

  const stmt = db.prepare(`
    INSERT INTO cloud_machines (
      id, owner_id, provider_id, external_id, name, template_id, state,
      vcpus, mem_mib, disk_gib, auto_suspend_seconds, max_run_minutes,
      labels_json, snapshot_id, browser_ready, desktop_running, hourly_cost_usd,
      last_metrics_json, last_error, last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_id, provider_id, external_id) DO UPDATE SET
      name = excluded.name,
      template_id = excluded.template_id,
      state = excluded.state,
      vcpus = excluded.vcpus,
      mem_mib = excluded.mem_mib,
      disk_gib = excluded.disk_gib,
      auto_suspend_seconds = excluded.auto_suspend_seconds,
      max_run_minutes = excluded.max_run_minutes,
      labels_json = excluded.labels_json,
      snapshot_id = excluded.snapshot_id,
      browser_ready = excluded.browser_ready,
      desktop_running = excluded.desktop_running,
      hourly_cost_usd = excluded.hourly_cost_usd,
      last_metrics_json = COALESCE(excluded.last_metrics_json, cloud_machines.last_metrics_json),
      last_error = excluded.last_error,
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `);

  for (const m of machines) {
    const prev = existingMap.get(m.externalId);
    const desktopRunning =
      m.state === 'running' ? (m.desktopRunning || Boolean(prev?.['desktop_running'])) : false;
    const browserReady =
      m.state === 'running' ? (m.browserReady || Boolean(prev?.['browser_ready'])) : false;
    stmt.run(
      m.id,
      ownerId,
      providerId,
      m.externalId,
      m.name,
      m.templateId,
      m.state,
      m.vcpus,
      m.memMiB,
      m.diskGiB,
      m.autoSuspendSeconds,
      m.maxRunMinutes,
      JSON.stringify(m.labels),
      m.snapshotId || null,
      browserReady ? 1 : 0,
      desktopRunning ? 1 : 0,
      m.hourlyCostUsd,
      m.lastMetrics ? JSON.stringify(m.lastMetrics) : null,
      m.lastError || null,
      now,
      m.createdAt || now,
      m.updatedAt || now,
    );
  }
}

export function listStoredMachines(ownerId: string): CloudMachineRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM cloud_machines WHERE owner_id = ? ORDER BY created_at DESC`)
    .all(ownerId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    externalId: String(r['external_id']),
    name: String(r['name']),
    templateId: String(r['template_id']),
    state: String(r['state']),
    vcpus: Number(r['vcpus']),
    memMiB: Number(r['mem_mib']),
    diskGiB: Number(r['disk_gib']),
    autoSuspendSeconds: Number(r['auto_suspend_seconds']),
    maxRunMinutes: Number(r['max_run_minutes']),
    labels: safeJsonParse<Record<string, string>>(r['labels_json'], {}),
    snapshotId: r['snapshot_id'] ? String(r['snapshot_id']) : undefined,
    browserReady: Boolean(r['browser_ready']),
    desktopRunning: Boolean(r['desktop_running']),
    hourlyCostUsd: Number(r['hourly_cost_usd']),
    lastMetrics: safeJsonParse(r['last_metrics_json'], undefined),
    lastError: r['last_error'] ? String(r['last_error']) : undefined,
    lastSyncedAt: String(r['last_synced_at']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  }));
}

export function markMachineBrowserState(
  ownerId: string,
  machineId: string,
  desktopRunning: boolean,
  browserReady: boolean,
  metrics?: unknown,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE cloud_machines SET
      desktop_running = ?,
      browser_ready = ?,
      last_metrics_json = COALESCE(?, last_metrics_json),
      updated_at = ?
     WHERE owner_id = ? AND (external_id = ? OR id = ?)`,
  ).run(
    desktopRunning ? 1 : 0,
    browserReady ? 1 : 0,
    metrics ? JSON.stringify(metrics) : null,
    now,
    ownerId,
    machineId,
    machineId,
  );
}

export function upsertCloudSession(session: CloudSessionRecord): CloudSessionRecord {
  const db = getDb();
  db.prepare(
    `INSERT INTO cloud_sessions (
      id, owner_id, provider_id, machine_id, machine_name, machine_state,
      browser_status, connection_status, start_url, vcpus, mem_mib,
      hourly_cost_usd, estimated_cost_usd, stop_on_close, started_at, last_active_at, ended_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      machine_state = excluded.machine_state,
      browser_status = excluded.browser_status,
      connection_status = excluded.connection_status,
      start_url = excluded.start_url,
      vcpus = excluded.vcpus,
      mem_mib = excluded.mem_mib,
      hourly_cost_usd = excluded.hourly_cost_usd,
      estimated_cost_usd = excluded.estimated_cost_usd,
      stop_on_close = excluded.stop_on_close,
      last_active_at = excluded.last_active_at,
      ended_at = excluded.ended_at`,
  ).run(
    session.id,
    session.ownerId,
    session.providerId,
    session.machineId,
    session.machineName,
    session.machineState,
    session.browserStatus,
    session.connectionStatus,
    session.startUrl || null,
    session.vcpus,
    session.memMiB,
    session.hourlyCostUsd,
    session.estimatedCostUsd,
    session.stopOnClose ? 1 : 0,
    session.startedAt,
    session.lastActiveAt,
    session.endedAt || null,
  );
  return session;
}

export function getCloudSession(ownerId: string, sessionId: string): CloudSessionRecord | null {
  const db = getDb();
  const r = db
    .prepare(`SELECT * FROM cloud_sessions WHERE owner_id = ? AND id = ? LIMIT 1`)
    .get(ownerId, sessionId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    machineId: String(r['machine_id']),
    machineName: String(r['machine_name']),
    machineState: String(r['machine_state']),
    browserStatus: String(r['browser_status']) as CloudSessionRecord['browserStatus'],
    connectionStatus: String(r['connection_status']) as CloudSessionRecord['connectionStatus'],
    startUrl: r['start_url'] ? String(r['start_url']) : undefined,
    vcpus: Number(r['vcpus']),
    memMiB: Number(r['mem_mib']),
    hourlyCostUsd: Number(r['hourly_cost_usd']),
    estimatedCostUsd: Number(r['estimated_cost_usd']),
    stopOnClose: Boolean(r['stop_on_close']),
    startedAt: String(r['started_at']),
    lastActiveAt: String(r['last_active_at']),
    endedAt: r['ended_at'] ? String(r['ended_at']) : undefined,
  };
}

export function listCloudSessions(ownerId: string, limitCount = 50): CloudSessionRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM cloud_sessions WHERE owner_id = ? ORDER BY started_at DESC LIMIT ?`)
    .all(ownerId, limitCount) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    machineId: String(r['machine_id']),
    machineName: String(r['machine_name']),
    machineState: String(r['machine_state']),
    browserStatus: String(r['browser_status']) as CloudSessionRecord['browserStatus'],
    connectionStatus: String(r['connection_status']) as CloudSessionRecord['connectionStatus'],
    startUrl: r['start_url'] ? String(r['start_url']) : undefined,
    vcpus: Number(r['vcpus']),
    memMiB: Number(r['mem_mib']),
    hourlyCostUsd: Number(r['hourly_cost_usd']),
    estimatedCostUsd: Number(r['estimated_cost_usd']),
    stopOnClose: Boolean(r['stop_on_close']),
    startedAt: String(r['started_at']),
    lastActiveAt: String(r['last_active_at']),
    endedAt: r['ended_at'] ? String(r['ended_at']) : undefined,
  }));
}

export function updateSessionStatusesForMachine(
  ownerId: string,
  machineId: string,
  machineState: string,
  connectionStatus?: CloudSessionRecord['connectionStatus'],
  browserStatus?: CloudSessionRecord['browserStatus'],
  ended?: boolean,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE cloud_sessions SET
      machine_state = ?,
      connection_status = COALESCE(?, connection_status),
      browser_status = COALESCE(?, browser_status),
      last_active_at = ?,
      ended_at = CASE WHEN ? = 1 AND ended_at IS NULL THEN ? ELSE ended_at END
     WHERE owner_id = ? AND machine_id = ? AND ended_at IS NULL`,
  ).run(
    machineState,
    connectionStatus || null,
    browserStatus || null,
    now,
    ended ? 1 : 0,
    now,
    ownerId,
    machineId,
  );
}

export function recordCloudUsageSnapshot(usage: CloudUsageRecord): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO cloud_usage (
      id, owner_id, provider_id, machine_id, running_seconds, vcpu_seconds,
      mem_gib_seconds, disk_gib_seconds, egress_bytes, compute_usd, disk_usd, egress_usd, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    usage.id,
    usage.ownerId,
    usage.providerId,
    usage.machineId,
    usage.runningSeconds,
    usage.vcpuSeconds,
    usage.memGiBSeconds,
    usage.diskGiBSeconds,
    usage.egressBytes,
    usage.computeUsd,
    usage.diskUsd,
    usage.egressUsd,
    usage.recordedAt,
  );
}

export function listCloudUsage(ownerId: string, limitCount = 50): CloudUsageRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM cloud_usage WHERE owner_id = ? ORDER BY recorded_at DESC LIMIT ?`)
    .all(ownerId, limitCount) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    machineId: String(r['machine_id']),
    runningSeconds: Number(r['running_seconds']),
    vcpuSeconds: Number(r['vcpu_seconds']),
    memGiBSeconds: Number(r['mem_gib_seconds']),
    diskGiBSeconds: Number(r['disk_gib_seconds']),
    egressBytes: Number(r['egress_bytes']),
    computeUsd: Number(r['compute_usd']),
    diskUsd: Number(r['disk_usd']),
    egressUsd: Number(r['egress_usd']),
    recordedAt: String(r['recorded_at']),
  }));
}

export function recordCostHistoryEntry(entry: CloudCostHistoryRecord): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO cloud_cost_history (
      id, owner_id, provider_id, period_month, cost_usd, allowance_usd, credit_remaining_usd, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    entry.id,
    entry.ownerId,
    entry.providerId,
    entry.periodMonth,
    entry.costUsd,
    entry.allowanceUsd,
    entry.creditRemainingUsd,
    entry.recordedAt,
  );
}

export function listCostHistory(ownerId: string, limitCount = 40): CloudCostHistoryRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM cloud_cost_history WHERE owner_id = ? ORDER BY recorded_at DESC LIMIT ?`)
    .all(ownerId, limitCount) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    periodMonth: String(r['period_month']),
    costUsd: Number(r['cost_usd']),
    allowanceUsd: Number(r['allowance_usd']),
    creditRemainingUsd: Number(r['credit_remaining_usd']),
    recordedAt: String(r['recorded_at']),
  }));
}

export function createCloudOperation(op: CloudOperationRecord): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO cloud_operations (
      id, owner_id, provider_id, machine_id, operation_type, external_operation_id,
      idempotency_key, status, details_json, error_message, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    op.id,
    op.ownerId,
    op.providerId,
    op.machineId || null,
    op.operationType,
    op.externalOperationId || null,
    op.idempotencyKey || null,
    op.status,
    op.details ? JSON.stringify(op.details) : null,
    op.errorMessage || null,
    op.createdAt,
    op.completedAt || null,
  );
}

export function finishCloudOperation(
  ownerId: string,
  opId: string,
  status: 'succeeded' | 'failed',
  errorMessage?: string,
  externalOperationId?: string,
): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE cloud_operations SET
      status = ?,
      error_message = ?,
      external_operation_id = COALESCE(?, external_operation_id),
      completed_at = ?
     WHERE owner_id = ? AND id = ?`,
  ).run(status, errorMessage || null, externalOperationId || null, now, ownerId, opId);
}

export function listCloudOperations(ownerId: string, limitCount = 40): CloudOperationRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM cloud_operations WHERE owner_id = ? ORDER BY created_at DESC LIMIT ?`)
    .all(ownerId, limitCount) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r['id']),
    ownerId: String(r['owner_id']),
    providerId: String(r['provider_id']),
    machineId: r['machine_id'] ? String(r['machine_id']) : undefined,
    operationType: String(r['operation_type']),
    externalOperationId: r['external_operation_id']
      ? String(r['external_operation_id'])
      : undefined,
    idempotencyKey: r['idempotency_key'] ? String(r['idempotency_key']) : undefined,
    status: String(r['status']) as CloudOperationRecord['status'],
    details: safeJsonParse(r['details_json'], undefined),
    errorMessage: r['error_message'] ? String(r['error_message']) : undefined,
    createdAt: String(r['created_at']),
    completedAt: r['completed_at'] ? String(r['completed_at']) : undefined,
  }));
}

export function getCloudUserSettings(ownerId: string): CloudUserSettingsRecord {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM cloud_user_settings WHERE owner_id = ? LIMIT 1`)
    .get(ownerId) as Record<string, unknown> | undefined;
  if (!row) {
    return {
      ownerId,
      monthlySpendLimitUsd: 25,
      warningThresholdPct: 80,
      defaultAutoPauseSeconds: 600,
      autoStopOnSessionClose: true,
      autoCleanupIdleMinutes: 30,
      reusableSnapshotId: undefined,
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    ownerId: String(row['owner_id']),
    monthlySpendLimitUsd: Number(row['monthly_spend_limit_usd']),
    warningThresholdPct: Number(row['warning_threshold_pct']),
    defaultAutoPauseSeconds: Number(row['default_auto_pause_seconds']),
    autoStopOnSessionClose: Boolean(row['auto_stop_on_session_close']),
    autoCleanupIdleMinutes: Number(row['auto_cleanup_idle_minutes']),
    reusableSnapshotId: row['reusable_snapshot_id']
      ? String(row['reusable_snapshot_id'])
      : undefined,
    updatedAt: String(row['updated_at']),
  };
}

export function saveCloudUserSettings(
  ownerId: string,
  patch: Partial<Omit<CloudUserSettingsRecord, 'ownerId' | 'updatedAt'>>,
): CloudUserSettingsRecord {
  const db = getDb();
  const cur = getCloudUserSettings(ownerId);
  const next: CloudUserSettingsRecord = {
    ownerId,
    monthlySpendLimitUsd:
      typeof patch.monthlySpendLimitUsd === 'number' &&
      Number.isFinite(patch.monthlySpendLimitUsd)
        ? Math.min(Math.max(patch.monthlySpendLimitUsd, 0), 10000)
        : cur.monthlySpendLimitUsd,
    warningThresholdPct:
      typeof patch.warningThresholdPct === 'number' &&
      Number.isFinite(patch.warningThresholdPct)
        ? Math.min(Math.max(Math.round(patch.warningThresholdPct), 10), 100)
        : cur.warningThresholdPct,
    defaultAutoPauseSeconds:
      typeof patch.defaultAutoPauseSeconds === 'number' &&
      Number.isFinite(patch.defaultAutoPauseSeconds)
        ? Math.min(Math.max(Math.round(patch.defaultAutoPauseSeconds), 0), 3600)
        : cur.defaultAutoPauseSeconds,
    autoStopOnSessionClose:
      typeof patch.autoStopOnSessionClose === 'boolean'
        ? patch.autoStopOnSessionClose
        : cur.autoStopOnSessionClose,
    autoCleanupIdleMinutes:
      typeof patch.autoCleanupIdleMinutes === 'number' &&
      Number.isFinite(patch.autoCleanupIdleMinutes)
        ? Math.min(Math.max(Math.round(patch.autoCleanupIdleMinutes), 0), 1440)
        : cur.autoCleanupIdleMinutes,
    reusableSnapshotId:
      patch.reusableSnapshotId !== undefined
        ? patch.reusableSnapshotId || undefined
        : cur.reusableSnapshotId,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT INTO cloud_user_settings (
      owner_id, monthly_spend_limit_usd, warning_threshold_pct, default_auto_pause_seconds,
      auto_stop_on_session_close, auto_cleanup_idle_minutes, reusable_snapshot_id, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(owner_id) DO UPDATE SET
      monthly_spend_limit_usd = excluded.monthly_spend_limit_usd,
      warning_threshold_pct = excluded.warning_threshold_pct,
      default_auto_pause_seconds = excluded.default_auto_pause_seconds,
      auto_stop_on_session_close = excluded.auto_stop_on_session_close,
      auto_cleanup_idle_minutes = excluded.auto_cleanup_idle_minutes,
      reusable_snapshot_id = excluded.reusable_snapshot_id,
      updated_at = excluded.updated_at`,
  ).run(
    next.ownerId,
    next.monthlySpendLimitUsd,
    next.warningThresholdPct,
    next.defaultAutoPauseSeconds,
    next.autoStopOnSessionClose ? 1 : 0,
    next.autoCleanupIdleMinutes,
    next.reusableSnapshotId || null,
    next.updatedAt,
  );
  return next;
}
