export type PageId =
  | 'dashboard'
  | 'studio'
  | 'library'
  | 'add-videos'
  | 'collections'
  | 'history'
  | 'network'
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
