import type WebSocket from 'ws';

export type CloudProviderType = 'instabox';

export interface CloudAllowedSpec {
  vcpus: number;
  memMiB: number;
  persistentDiskGiB: number;
  rootDiskGiB?: number;
  gpus?: number;
  gpuType?: string;
  estimatedHourlyUsd: number;
}

export interface CloudAccountLimits {
  maxMachines?: number;
  maxRunning?: number;
  maxStoredGiB?: number;
  maxDiskGiB?: number;
  maxVCPUs?: number;
  maxSnapshots?: number;
  spendCapUSD?: number;
  monthlyCreditUSD?: number;
  freeSandboxes?: number;
  alwaysOnAllowed?: boolean;
  liveResize?: boolean;
  resizeRestart?: boolean;
  diskResize?: boolean;
}

export interface CloudAccountUsageSummary {
  machines: number;
  running: number;
  freeMachines: number;
  snapshots: number;
  allocatedDiskGiB: number;
  costUSD: number;
  allowanceUSD: number;
  creditRemainingUSD: number;
  remainingUSD: number;
  runtimeUSD: number;
  storageUSD: number;
  egressUSD: number;
  vcpuHours: number;
  memGiBHours: number;
  egressGiB: number;
  periodStart?: string;
  periodEnd?: string;
}

export interface CloudProviderPublicRecord {
  id: string;
  ownerId: string;
  providerType: CloudProviderType;
  label: string;
  keyPrefix: string;
  scopes: string[];
  accountEmail?: string;
  accountName?: string;
  orgId?: string;
  orgName?: string;
  planTier?: string;
  status: 'connected' | 'error' | 'disconnected';
  lastError?: string;
  lastVerifiedAt?: string;
  limits: Record<string, unknown>;
  usage: Record<string, unknown>;
  allowedSpecs: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

export interface CloudTemplateInfo {
  id: string;
  version?: string;
  os: string;
  arch: string;
  description: string;
  isDefault: boolean;
  creatable: boolean;
  capabilities: string[];
  defaultSpec?: CloudAllowedSpec;
  sizes?: CloudAllowedSpec[];
}

export interface CloudSnapshotInfo {
  id: string;
  name: string;
  description?: string;
  status: string;
  template?: string;
  sourceMachineId?: string;
  rootSizeBytes?: number;
  dataSizeBytes?: number;
  createdAt: string;
}

export interface CloudMachineMetricPoint {
  timestamp: string;
  cpuUsedPct: number;
  cpuCount: number;
  memUsed: number;
  memTotal: number;
  diskTotal: number;
  netInBytesPerSec?: number;
  netOutBytesPerSec?: number;
}

export interface CloudMachineMetricsBundle {
  latest: CloudMachineMetricPoint | null;
  samples: CloudMachineMetricPoint[];
  diskFilesystems: Array<{
    mount: string;
    sizeBytes: number;
    usedBytes: number;
    availableBytes: number;
    usedPct: number;
    level: 'ok' | 'high' | 'critical' | 'full';
  }>;
  diskWarning?: {
    mount: string;
    usedPct: number;
    level: string;
    message: string;
  };
}

export interface CloudMachineRecord {
  id: string;
  ownerId: string;
  providerId: string;
  externalId: string;
  name: string;
  templateId: string;
  state: string;
  vcpus: number;
  memMiB: number;
  diskGiB: number;
  autoSuspendSeconds: number;
  maxRunMinutes: number;
  labels: Record<string, string>;
  snapshotId?: string;
  browserReady: boolean;
  desktopRunning: boolean;
  hourlyCostUsd: number;
  lastMetrics?: CloudMachineMetricsBundle;
  lastError?: string;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CloudSessionRecord {
  id: string;
  ownerId: string;
  providerId: string;
  machineId: string;
  machineName: string;
  machineState: string;
  browserStatus: 'initializing' | 'chromium_ready' | 'stopped' | 'error';
  connectionStatus: 'connected' | 'disconnected' | 'reconnecting' | 'closed';
  startUrl?: string;
  vcpus: number;
  memMiB: number;
  hourlyCostUsd: number;
  estimatedCostUsd: number;
  stopOnClose: boolean;
  startedAt: string;
  lastActiveAt: string;
  endedAt?: string;
}

export interface CloudUsageRecord {
  id: string;
  ownerId: string;
  providerId: string;
  machineId: string;
  runningSeconds: number;
  vcpuSeconds: number;
  memGiBSeconds: number;
  diskGiBSeconds: number;
  egressBytes: number;
  computeUsd: number;
  diskUsd: number;
  egressUsd: number;
  recordedAt: string;
}

export interface CloudCostHistoryRecord {
  id: string;
  ownerId: string;
  providerId: string;
  periodMonth: string;
  costUsd: number;
  allowanceUsd: number;
  creditRemainingUsd: number;
  recordedAt: string;
}

export interface CloudOperationRecord {
  id: string;
  ownerId: string;
  providerId: string;
  machineId?: string;
  operationType: string;
  externalOperationId?: string;
  idempotencyKey?: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  details?: Record<string, unknown>;
  errorMessage?: string;
  createdAt: string;
  completedAt?: string;
}

export interface CloudUserSettingsRecord {
  ownerId: string;
  monthlySpendLimitUsd: number;
  warningThresholdPct: number;
  defaultAutoPauseSeconds: number;
  autoStopOnSessionClose: boolean;
  autoCleanupIdleMinutes: number;
  reusableSnapshotId?: string;
  updatedAt: string;
}

export interface CreateMachineInput {
  name?: string;
  templateId?: string;
  snapshotId?: string;
  vcpus?: number;
  memMiB?: number;
  persistentDiskGiB?: number;
  autoSuspendAfterSeconds?: number;
  maxRunMinutes?: number;
  labels?: Record<string, string>;
  idempotencyKey: string;
}

export interface CloudProviderVerification {
  ok: boolean;
  accountEmail?: string;
  accountName?: string;
  orgId?: string;
  orgName?: string;
  planTier?: string;
  scopes: string[];
  limits: CloudAccountLimits;
  usage: CloudAccountUsageSummary;
  allowedSpecs: CloudAllowedSpec[];
  errorCode?: string;
  errorMessage?: string;
}

export interface CloudDesktopInfo {
  installed: boolean;
  installing: boolean;
  running: boolean;
  failed: boolean;
  kind?: string;
  controller?: string;
  hint?: string;
  log?: string;
}

export interface CloudBrowserProvider {
  readonly providerType: CloudProviderType;
  testConnection(apiKey: string): Promise<CloudProviderVerification>;
  listTemplates(apiKey: string): Promise<CloudTemplateInfo[]>;
  listSnapshots(apiKey: string): Promise<CloudSnapshotInfo[]>;
  listMachines(apiKey: string, ownerId: string, providerId: string): Promise<CloudMachineRecord[]>;
  getMachine(apiKey: string, ownerId: string, providerId: string, machineId: string): Promise<CloudMachineRecord>;
  createMachine(apiKey: string, ownerId: string, providerId: string, input: CreateMachineInput): Promise<{ machine: CloudMachineRecord; operationId?: string }>;
  startMachine(apiKey: string, machineId: string, idempotencyKey: string): Promise<{ operationId?: string }>;
  pauseMachine(apiKey: string, machineId: string, idempotencyKey: string): Promise<{ operationId?: string }>;
  resumeMachine(apiKey: string, machineId: string, idempotencyKey: string): Promise<{ operationId?: string }>;
  stopMachine(apiKey: string, machineId: string, idempotencyKey: string, discardMemory?: boolean): Promise<{ operationId?: string }>;
  restartMachine(apiKey: string, machineId: string, idempotencyKey: string): Promise<{ operationId?: string }>;
  resizeMachine(apiKey: string, machineId: string, patch: { name?: string; vcpus?: number; memMiB?: number; persistentDiskGiB?: number; autoSuspendAfterSeconds?: number }): Promise<void>;
  deleteMachine(apiKey: string, machineId: string, idempotencyKey: string): Promise<void>;
  getMachineMetrics(apiKey: string, machineId: string): Promise<CloudMachineMetricsBundle>;
  getMachineUsage(apiKey: string, machineId: string): Promise<Omit<CloudUsageRecord, 'id' | 'ownerId' | 'providerId' | 'machineId' | 'recordedAt'>>;
  getMachineLogs(apiKey: string, machineId: string): Promise<{ console: string; operations: unknown[] }>;
  createSnapshot(apiKey: string, machineId: string, name: string, description?: string): Promise<CloudSnapshotInfo>;
  restoreSnapshot(apiKey: string, machineId: string, snapshotId: string): Promise<{ operationId?: string }>;
  ensureRemoteBrowserReady(apiKey: string, machineId: string, targetUrl?: string): Promise<{ desktop: CloudDesktopInfo; browserRunning: boolean; message?: string }>;
  revokeDesktopLinks(apiKey: string, machineId: string): Promise<void>;
  openVncSocket(apiKey: string, machineId: string): WebSocket;
}
