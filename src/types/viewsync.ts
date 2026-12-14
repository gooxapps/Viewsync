export type PageId =
  | 'dashboard'
  | 'studio'
  | 'library'
  | 'add-videos'
  | 'collections'
  | 'history'
  | 'network'
  | 'cloud'
  | 'remote-desktop'
  | 'sessions'
  | 'settings'
  | 'profile'
  | 'help';

export type GridLayoutId = '1' | '2' | '3' | '4' | '6' | '9' | '12' | 'custom';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  plan: 'free' | 'pro' | 'studio';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ConnectedChannel {
  ownerId: string;
  channelId: string;
  title: string;
  customUrl?: string;
  thumbnailUrl?: string;
  subscriberCount?: number;
  videoCount?: number;
  uploadsPlaylistId?: string;
  status: 'connected' | 'disconnected' | 'error';
  lastSyncAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LibraryVideo {
  ownerId: string;
  youtubeId: string;
  source: 'channel' | 'external';
  title: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  thumbnailUrl: string;
  url: string;
  duration?: string;
  durationSeconds?: number;
  publishedAt?: string;
  videoType: 'video' | 'short' | 'live';
  availability: 'available' | 'private' | 'deleted' | 'non_embeddable';
  embeddable: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoCollection {
  id: string;
  ownerId: string;
  name: string;
  description?: string;
  preferredLayout: GridLayoutId;
  videoCount: number;
  previewThumbnails?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CollectionVideoItem {
  id: string;
  ownerId: string;
  youtubeId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl: string;
  duration?: string;
  url: string;
  order: number;
  addedAt?: unknown;
}

export interface WorkspaceSlot {
  slotId: string;
  youtubeId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl: string;
  duration?: string;
  url: string;
  order: number;
  muted: boolean;
  volume: number;
  speed: number;
  minimized?: boolean;
  autoplay?: boolean;
  resumeAt?: number;
  preferredQuality?: string;
}

export interface SavedWorkspace {
  id: string;
  ownerId: string;
  name: string;
  layout: GridLayoutId;
  customColumns?: number;
  activePlayerLimit: number;
  playbackSpeed: number;
  masterVolume: number;
  slots: WorkspaceSlot[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ViewingHistoryEntry {
  id: string;
  ownerId: string;
  youtubeId: string;
  title: string;
  channelTitle?: string;
  thumbnailUrl: string;
  duration?: string;
  layoutUsed?: string;
  watchedAt?: unknown;
}

export interface UserSettings {
  ownerId: string;
  defaultLayout: GridLayoutId;
  defaultSpeed: number;
  defaultVolume: number;
  defaultPlayerLimit: number;
  autoplay: boolean;
  performanceMode: boolean;
  lazyLoading: boolean;
  thumbnailQuality: 'default' | 'medium' | 'high' | 'maxres';
  updatedAt?: unknown;
}

export interface SyncHistoryEntry {
  id: string;
  ownerId: string;
  channelId: string;
  channelTitle?: string;
  videosFetched: number;
  newVideosAdded: number;
  status: 'success' | 'partial' | 'failed';
  errorMessage?: string;
  syncedAt?: unknown;
}

export interface UserNotification {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  createdAt?: unknown;
}

export type PlayerRuntimeStatus =
  | 'deferred'
  | 'unloaded'
  | 'loading'
  | 'buffering'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'error';

export type PlayerErrorCategory = 'youtube_restriction' | 'network' | 'player' | 'unknown';

export interface PlayerRuntimeState {
  slotId: string;
  status: PlayerRuntimeStatus;
  currentTime: number;
  duration: number;
  muted: boolean;
  errorMessage?: string;
  errorCode?: number;
  errorCategory?: PlayerErrorCategory;
  playbackQuality?: string;
  availableQualities?: string[];
  selectedQuality?: string;
  loadedFraction?: number;
  bufferingCount?: number;
  bufferingDurationMs?: number;
  stalled?: boolean;
}

export interface YouTubeConfigStatus {
  oauthConfigured: boolean;
  apiKeyConfigured: boolean;
  callbackUrl: string;
}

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

export interface CloudProviderPublic {
  id: string;
  ownerId: string;
  providerType: 'instabox';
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
  limits: CloudAccountLimits;
  usage: CloudAccountUsageSummary;
  allowedSpecs: CloudAllowedSpec[];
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

export interface CloudCostHistoryEntry {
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

export interface CloudUserSettings {
  ownerId: string;
  monthlySpendLimitUsd: number;
  warningThresholdPct: number;
  defaultAutoPauseSeconds: number;
  autoStopOnSessionClose: boolean;
  autoCleanupIdleMinutes: number;
  reusableSnapshotId?: string;
  updatedAt: string;
}

export interface CloudAccountTestResult {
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
}

export interface CloudStateResponse {
  provider: CloudProviderPublic | null;
  encryptionPersistent: boolean;
  settings: CloudUserSettings;
  machines: CloudMachineRecord[];
  sessions: CloudSessionRecord[];
  operations: CloudOperationRecord[];
  costHistory: CloudCostHistoryEntry[];
  usageRecords: CloudUsageRecord[];
}

export interface CloudDashboardResponse {
  connected: boolean;
  provider: CloudProviderPublic | null;
  templates: CloudTemplateInfo[];
  snapshots: CloudSnapshotInfo[];
  machines: CloudMachineRecord[];
  sessions: CloudSessionRecord[];
  operations: CloudOperationRecord[];
  costHistory: CloudCostHistoryEntry[];
  usageRecords?: CloudUsageRecord[];
  settings: CloudUserSettings;
}

export interface CreateCloudMachinePayload {
  name?: string;
  templateId?: string;
  snapshotId?: string;
  vcpus?: number;
  memMiB?: number;
  persistentDiskGiB?: number;
  autoSuspendAfterSeconds?: number;
  labels?: Record<string, string>;
  confirmedBillable: true;
  idempotencyKey?: string;
}

export interface CloudMachineDetailsResponse {
  machine: CloudMachineRecord;
  metrics: CloudMachineMetricsBundle | null;
  usage: Omit<CloudUsageRecord, 'id' | 'ownerId' | 'providerId' | 'machineId' | 'recordedAt'> | null;
  logs: { console: string; operations: unknown[] };
}

export interface CloudSessionLaunchResponse {
  session: CloudSessionRecord;
  machine: CloudMachineRecord;
  desktop: {
    installed: boolean;
    installing: boolean;
    running: boolean;
    failed: boolean;
    kind?: string;
    controller?: string;
    hint?: string;
  };
  browserRunning: boolean;
  notice?: string;
  wsTicket: string;
  ticketExpiresAt: string;
}
