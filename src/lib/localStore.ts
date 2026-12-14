import type {
  CollectionVideoItem,
  ConnectedChannel,
  GridLayoutId,
  LibraryVideo,
  SavedWorkspace,
  SyncHistoryEntry,
  UserNotification,
  UserProfile,
  UserSettings,
  VideoCollection,
  ViewingHistoryEntry,
  WorkspaceSlot,
} from '../types/viewsync.ts';
import { DEFAULT_USER_SETTINGS, generateSafeId } from './firestoreService.ts';

const STORAGE_KEY = 'viewsync_workspace_v1';

export interface LocalWorkspaceStore {
  profile: UserProfile;
  settings: UserSettings;
  channels: ConnectedChannel[];
  videos: LibraryVideo[];
  collections: VideoCollection[];
  collectionItems: Record<string, CollectionVideoItem[]>;
  workspaces: SavedWorkspace[];
  history: ViewingHistoryEntry[];
  syncHistory: SyncHistoryEntry[];
  notifications: UserNotification[];
}

function defaultLocalStore(): LocalWorkspaceStore {
  return {
    profile: {
      uid: 'local_workspace',
      email: 'Local Workspace',
      displayName: 'ViewSync Studio',
      plan: 'free',
    },
    settings: {
      ownerId: 'local_workspace',
      ...DEFAULT_USER_SETTINGS,
    },
    channels: [],
    videos: [],
    collections: [],
    collectionItems: {},
    workspaces: [],
    history: [],
    syncHistory: [],
    notifications: [],
  };
}

export function loadLocalStore(): LocalWorkspaceStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultLocalStore();
    const parsed = JSON.parse(raw) as Partial<LocalWorkspaceStore>;
    const base = defaultLocalStore();
    return {
      profile: parsed.profile || base.profile,
      settings: parsed.settings || base.settings,
      channels: Array.isArray(parsed.channels) ? parsed.channels : [],
      videos: Array.isArray(parsed.videos) ? parsed.videos : [],
      collections: Array.isArray(parsed.collections) ? parsed.collections : [],
      collectionItems: parsed.collectionItems || {},
      workspaces: Array.isArray(parsed.workspaces) ? parsed.workspaces : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      syncHistory: Array.isArray(parsed.syncHistory) ? parsed.syncHistory : [],
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch {
    return defaultLocalStore();
  }
}

export function saveLocalStore(store: LocalWorkspaceStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors
  }
}

export function updateLocalProfile(updates: {
  displayName?: string;
  plan?: UserProfile['plan'];
}): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.profile = {
    ...store.profile,
    ...(updates.displayName !== undefined
      ? { displayName: updates.displayName.trim() || 'ViewSync Studio' }
      : {}),
    ...(updates.plan !== undefined ? { plan: updates.plan } : {}),
  };
  saveLocalStore(store);
  return store;
}

export function updateLocalSettings(
  updates: Omit<UserSettings, 'ownerId' | 'updatedAt'>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.settings = {
    ownerId: 'local_workspace',
    ...updates,
    updatedAt: new Date().toISOString(),
  };
  saveLocalStore(store);
  return store;
}

export function upsertLocalChannel(
  channel: Omit<ConnectedChannel, 'ownerId' | 'createdAt' | 'updatedAt' | 'lastSyncAt'>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  const now = new Date().toISOString();
  const next: ConnectedChannel = {
    ...channel,
    ownerId: 'local_workspace',
    lastSyncAt: now,
    updatedAt: now,
  };
  const idx = store.channels.findIndex((c) => c.channelId === channel.channelId);
  if (idx >= 0) store.channels[idx] = next;
  else store.channels.unshift(next);
  saveLocalStore(store);
  return store;
}

export function disconnectLocalChannel(channelId: string): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.channels = store.channels.map((c) =>
    c.channelId === channelId ? { ...c, status: 'disconnected' } : c,
  );
  saveLocalStore(store);
  return store;
}

export function upsertLocalVideos(
  incoming: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
): { store: LocalWorkspaceStore; added: number; updated: number } {
  const store = loadLocalStore();
  const map = new Map<string, LibraryVideo>(store.videos.map((v) => [v.youtubeId, v]));
  let added = 0;
  let updated = 0;
  const now = new Date().toISOString();

  for (const v of incoming) {
    if (map.has(v.youtubeId)) {
      updated += 1;
      const prev = map.get(v.youtubeId)!;
      map.set(v.youtubeId, { ...prev, ...v, ownerId: 'local_workspace', updatedAt: now });
    } else {
      added += 1;
      map.set(v.youtubeId, {
        ...v,
        ownerId: 'local_workspace',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  store.videos = Array.from(map.values());
  saveLocalStore(store);
  return { store, added, updated };
}

export function deleteLocalVideos(youtubeIds: string[]): LocalWorkspaceStore {
  const store = loadLocalStore();
  const delSet = new Set(youtubeIds);
  store.videos = store.videos.filter((v) => !delSet.has(v.youtubeId));
  saveLocalStore(store);
  return store;
}

export function createLocalCollection(params: {
  name: string;
  description?: string;
  preferredLayout: GridLayoutId;
  videos?: Array<Pick<LibraryVideo, 'youtubeId' | 'title' | 'channelTitle' | 'thumbnailUrl' | 'duration' | 'url'>>;
}): LocalWorkspaceStore {
  const store = loadLocalStore();
  const id = generateSafeId('col');
  const now = new Date().toISOString();
  const vids = params.videos || [];
  const col: VideoCollection = {
    id,
    ownerId: 'local_workspace',
    name: params.name.trim() || 'Untitled Collection',
    description: (params.description || '').trim(),
    preferredLayout: params.preferredLayout,
    videoCount: vids.length,
    previewThumbnails: vids.slice(0, 4).map((v) => v.thumbnailUrl),
    createdAt: now,
    updatedAt: now,
  };
  store.collections.unshift(col);
  store.collectionItems[id] = vids.map((v, idx) => ({
    id: v.youtubeId,
    ownerId: 'local_workspace',
    youtubeId: v.youtubeId,
    title: v.title,
    channelTitle: v.channelTitle,
    thumbnailUrl: v.thumbnailUrl,
    duration: v.duration,
    url: v.url,
    order: idx,
    addedAt: now,
  }));
  saveLocalStore(store);
  return store;
}

export function getLocalCollectionItems(collectionId: string): CollectionVideoItem[] {
  const store = loadLocalStore();
  return store.collectionItems[collectionId] || [];
}

export function addLocalVideosToCollection(
  collectionId: string,
  videos: Array<Pick<LibraryVideo, 'youtubeId' | 'title' | 'channelTitle' | 'thumbnailUrl' | 'duration' | 'url'>>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  const existing = store.collectionItems[collectionId] || [];
  const existingIds = new Set(existing.map((i) => i.youtubeId));
  const now = new Date().toISOString();
  const toAdd = videos.filter((v) => !existingIds.has(v.youtubeId));
  const nextItems: CollectionVideoItem[] = [
    ...existing,
    ...toAdd.map((v, idx) => ({
      id: v.youtubeId,
      ownerId: 'local_workspace',
      youtubeId: v.youtubeId,
      title: v.title,
      channelTitle: v.channelTitle,
      thumbnailUrl: v.thumbnailUrl,
      duration: v.duration,
      url: v.url,
      order: existing.length + idx,
      addedAt: now,
    })),
  ];
  store.collectionItems[collectionId] = nextItems;
  store.collections = store.collections.map((c) =>
    c.id === collectionId
      ? {
          ...c,
          videoCount: nextItems.length,
          previewThumbnails: nextItems.slice(0, 4).map((i) => i.thumbnailUrl),
          updatedAt: now,
        }
      : c,
  );
  saveLocalStore(store);
  return store;
}

export function removeLocalVideoFromCollection(
  collectionId: string,
  youtubeId: string,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  const nextItems = (store.collectionItems[collectionId] || []).filter(
    (i) => i.youtubeId !== youtubeId,
  );
  store.collectionItems[collectionId] = nextItems;
  store.collections = store.collections.map((c) =>
    c.id === collectionId
      ? {
          ...c,
          videoCount: nextItems.length,
          previewThumbnails: nextItems.slice(0, 4).map((i) => i.thumbnailUrl),
          updatedAt: new Date().toISOString(),
        }
      : c,
  );
  saveLocalStore(store);
  return store;
}

export function updateLocalCollectionMeta(
  collectionId: string,
  updates: { name: string; description?: string; preferredLayout: GridLayoutId },
): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.collections = store.collections.map((c) =>
    c.id === collectionId
      ? {
          ...c,
          name: updates.name.trim() || 'Untitled Collection',
          description: (updates.description || '').trim(),
          preferredLayout: updates.preferredLayout,
          updatedAt: new Date().toISOString(),
        }
      : c,
  );
  saveLocalStore(store);
  return store;
}

export function deleteLocalCollection(collectionId: string): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.collections = store.collections.filter((c) => c.id !== collectionId);
  delete store.collectionItems[collectionId];
  saveLocalStore(store);
  return store;
}

export function deleteAllLocalCollections(): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.collections = [];
  store.collectionItems = {};
  saveLocalStore(store);
  return store;
}

export function saveLocalWorkspace(ws: {
  name: string;
  layout: GridLayoutId;
  customColumns?: number;
  activePlayerLimit: number;
  playbackSpeed: number;
  masterVolume: number;
  slots: WorkspaceSlot[];
}): LocalWorkspaceStore {
  const store = loadLocalStore();
  const now = new Date().toISOString();
  store.workspaces.unshift({
    id: generateSafeId('ws'),
    ownerId: 'local_workspace',
    name: ws.name.trim() || 'Saved Workspace',
    layout: ws.layout,
    customColumns: ws.customColumns,
    activePlayerLimit: ws.activePlayerLimit,
    playbackSpeed: ws.playbackSpeed,
    masterVolume: ws.masterVolume,
    slots: ws.slots.slice(0, 16),
    createdAt: now,
    updatedAt: now,
  });
  saveLocalStore(store);
  return store;
}

export function deleteLocalWorkspace(workspaceId: string): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.workspaces = store.workspaces.filter((w) => w.id !== workspaceId);
  saveLocalStore(store);
  return store;
}

export function recordLocalHistory(
  entry: Omit<ViewingHistoryEntry, 'id' | 'ownerId' | 'watchedAt'>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.history.unshift({
    id: generateSafeId('hist'),
    ownerId: 'local_workspace',
    ...entry,
    watchedAt: new Date().toISOString(),
  });
  store.history = store.history.slice(0, 150);
  saveLocalStore(store);
  return store;
}

export function clearLocalHistory(): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.history = [];
  saveLocalStore(store);
  return store;
}

export function logLocalSync(
  entry: Omit<SyncHistoryEntry, 'id' | 'ownerId' | 'syncedAt'>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.syncHistory.unshift({
    id: generateSafeId('sync'),
    ownerId: 'local_workspace',
    ...entry,
    syncedAt: new Date().toISOString(),
  });
  store.syncHistory = store.syncHistory.slice(0, 25);
  saveLocalStore(store);
  return store;
}

export function addLocalNotification(
  notif: Omit<UserNotification, 'id' | 'ownerId' | 'read' | 'createdAt'>,
): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.notifications.unshift({
    id: generateSafeId('notif'),
    ownerId: 'local_workspace',
    ...notif,
    read: false,
    createdAt: new Date().toISOString(),
  });
  store.notifications = store.notifications.slice(0, 30);
  saveLocalStore(store);
  return store;
}

export function markLocalNotificationRead(id: string): LocalWorkspaceStore {
  const store = loadLocalStore();
  store.notifications = store.notifications.map((n) => (n.id === id ? { ...n, read: true } : n));
  saveLocalStore(store);
  return store;
}

export function resetLocalStore(): LocalWorkspaceStore {
  const clean = defaultLocalStore();
  saveLocalStore(clean);
  return clean;
}
