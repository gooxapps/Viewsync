import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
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

export const DEFAULT_USER_SETTINGS: Omit<UserSettings, 'ownerId' | 'updatedAt'> = {
  defaultLayout: '4',
  defaultSpeed: 1.0,
  defaultVolume: 80,
  defaultPlayerLimit: 4,
  autoplay: false,
  performanceMode: false,
  lazyLoading: true,
  thumbnailQuality: 'high',
};

function sanitizeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `id_${Date.now()}`;
}

export function generateSafeId(prefix = 'vs'): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return sanitizeDocId(`${prefix}_${Date.now()}_${rand}`);
}

export async function ensureUserProfileAndSettings(user: User): Promise<{
  profile: UserProfile;
  settings: UserSettings;
}> {
  const uid = user.uid;
  const profileRef = doc(db, 'users', uid);
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');

  let profile: UserProfile;
  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      const payload = {
        uid,
        email: (user.email || 'user@viewsync.app').slice(0, 254),
        displayName: (user.displayName || user.email?.split('@')[0] || 'ViewSync Creator').slice(0, 120),
        photoURL: (user.photoURL || '').slice(0, 512),
        plan: 'free' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(profileRef, payload);
      profile = {
        uid: payload.uid,
        email: payload.email,
        displayName: payload.displayName,
        photoURL: payload.photoURL,
        plan: payload.plan,
      };
    } else {
      const data = snap.data();
      profile = {
        uid: String(data['uid'] || uid),
        email: String(data['email'] || user.email || ''),
        displayName: String(data['displayName'] || user.displayName || 'ViewSync Creator'),
        photoURL: typeof data['photoURL'] === 'string' ? data['photoURL'] : undefined,
        plan: (data['plan'] as UserProfile['plan']) || 'free',
        createdAt: data['createdAt'],
        updatedAt: data['updatedAt'],
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }

  let settings: UserSettings;
  try {
    const sSnap = await getDoc(settingsRef);
    if (!sSnap.exists()) {
      const payload = {
        ownerId: uid,
        ...DEFAULT_USER_SETTINGS,
        updatedAt: serverTimestamp(),
      };
      await setDoc(settingsRef, payload);
      settings = { ownerId: uid, ...DEFAULT_USER_SETTINGS };
    } else {
      const data = sSnap.data();
      settings = {
        ownerId: uid,
        defaultLayout: (data['defaultLayout'] as GridLayoutId) || '4',
        defaultSpeed: Number(data['defaultSpeed'] ?? 1),
        defaultVolume: Number(data['defaultVolume'] ?? 80),
        defaultPlayerLimit: Number(data['defaultPlayerLimit'] ?? 4),
        autoplay: Boolean(data['autoplay'] ?? false),
        performanceMode: Boolean(data['performanceMode'] ?? false),
        lazyLoading: Boolean(data['lazyLoading'] ?? true),
        thumbnailQuality: (data['thumbnailQuality'] as UserSettings['thumbnailQuality']) || 'high',
        updatedAt: data['updatedAt'],
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/settings/preferences`);
  }

  return { profile, settings };
}

export async function updateUserProfileData(
  uid: string,
  updates: { displayName?: string; photoURL?: string; plan?: UserProfile['plan'] },
): Promise<void> {
  const profileRef = doc(db, 'users', uid);
  try {
    const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
    if (updates.displayName !== undefined) {
      payload['displayName'] = updates.displayName.trim().slice(0, 120) || 'ViewSync Creator';
    }
    if (updates.photoURL !== undefined) {
      payload['photoURL'] = updates.photoURL.trim().slice(0, 512);
    }
    if (updates.plan !== undefined) {
      payload['plan'] = updates.plan;
    }
    await updateDoc(profileRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserSettingsData(
  uid: string,
  updates: Omit<UserSettings, 'ownerId' | 'updatedAt'>,
): Promise<void> {
  const settingsRef = doc(db, 'users', uid, 'settings', 'preferences');
  try {
    await updateDoc(settingsRef, {
      defaultLayout: updates.defaultLayout,
      defaultSpeed: Math.min(Math.max(updates.defaultSpeed, 0.25), 2.0),
      defaultVolume: Math.min(Math.max(updates.defaultVolume, 0), 100),
      defaultPlayerLimit: Math.min(Math.max(Math.round(updates.defaultPlayerLimit), 1), 16),
      autoplay: Boolean(updates.autoplay),
      performanceMode: Boolean(updates.performanceMode),
      lazyLoading: Boolean(updates.lazyLoading),
      thumbnailQuality: updates.thumbnailQuality,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/settings/preferences`);
  }
}

export async function fetchChannels(uid: string): Promise<ConnectedChannel[]> {
  const path = `users/${uid}/channels`;
  try {
    const q = query(collection(db, 'users', uid, 'channels'), limit(10));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ConnectedChannel);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertConnectedChannel(
  uid: string,
  channel: Omit<ConnectedChannel, 'ownerId' | 'createdAt' | 'updatedAt' | 'lastSyncAt'>,
): Promise<void> {
  const channelId = sanitizeDocId(channel.channelId);
  const path = `users/${uid}/channels/${channelId}`;
  const ref = doc(db, 'users', uid, 'channels', channelId);
  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        channelId,
        title: (channel.title || 'YouTube Channel').slice(0, 200),
        customUrl: (channel.customUrl || '').slice(0, 120),
        thumbnailUrl: (channel.thumbnailUrl || '').slice(0, 512),
        subscriberCount: Math.max(0, Number(channel.subscriberCount || 0)),
        videoCount: Math.max(0, Number(channel.videoCount || 0)),
        uploadsPlaylistId: (channel.uploadsPlaylistId || '').slice(0, 64),
        status: channel.status,
        lastSyncAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        title: (channel.title || 'YouTube Channel').slice(0, 200),
        customUrl: (channel.customUrl || '').slice(0, 120),
        thumbnailUrl: (channel.thumbnailUrl || '').slice(0, 512),
        subscriberCount: Math.max(0, Number(channel.subscriberCount || 0)),
        videoCount: Math.max(0, Number(channel.videoCount || 0)),
        uploadsPlaylistId: (channel.uploadsPlaylistId || '').slice(0, 64),
        status: channel.status,
        lastSyncAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function markChannelDisconnected(uid: string, channelId: string): Promise<void> {
  const safeId = sanitizeDocId(channelId);
  const path = `users/${uid}/channels/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'channels', safeId), {
      status: 'disconnected',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchLibraryVideos(uid: string, maxItems = 2000): Promise<LibraryVideo[]> {
  const path = `users/${uid}/videos`;
  try {
    const q = query(
      collection(db, 'users', uid, 'videos'),
      orderBy('createdAt', 'desc'),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LibraryVideo);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function upsertLibraryVideosBatch(
  uid: string,
  videos: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  existingIds: Set<string>,
): Promise<{ added: number; updated: number }> {
  const path = `users/${uid}/videos`;
  let added = 0;
  let updated = 0;

  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < videos.length; i += CHUNK_SIZE) {
      const chunk = videos.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const v of chunk) {
        if (!/^[a-zA-Z0-9_-]{11}$/.test(v.youtubeId)) continue;
        const ref = doc(db, 'users', uid, 'videos', v.youtubeId);
        if (existingIds.has(v.youtubeId)) {
          updated += 1;
          batch.update(ref, {
            title: (v.title || 'Untitled Video').slice(0, 300),
            description: (v.description || '').slice(0, 2000),
            channelTitle: (v.channelTitle || '').slice(0, 200),
            thumbnailUrl: v.thumbnailUrl.slice(0, 512),
            duration: (v.duration || '').slice(0, 24),
            durationSeconds: Math.max(0, Number(v.durationSeconds || 0)),
            publishedAt: (v.publishedAt || '').slice(0, 64),
            videoType: v.videoType,
            availability: v.availability,
            embeddable: Boolean(v.embeddable),
            updatedAt: serverTimestamp(),
          });
        } else {
          added += 1;
          existingIds.add(v.youtubeId);
          batch.set(ref, {
            ownerId: uid,
            youtubeId: v.youtubeId,
            source: v.source,
            title: (v.title || 'Untitled Video').slice(0, 300),
            description: (v.description || '').slice(0, 2000),
            channelId: (v.channelId || '').slice(0, 64),
            channelTitle: (v.channelTitle || '').slice(0, 200),
            thumbnailUrl: v.thumbnailUrl.slice(0, 512),
            url: v.url.slice(0, 512),
            duration: (v.duration || '').slice(0, 24),
            durationSeconds: Math.max(0, Number(v.durationSeconds || 0)),
            publishedAt: (v.publishedAt || '').slice(0, 64),
            videoType: v.videoType,
            availability: v.availability,
            embeddable: Boolean(v.embeddable),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }
    return { added, updated };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteLibraryVideos(uid: string, youtubeIds: string[]): Promise<void> {
  const path = `users/${uid}/videos`;
  try {
    const CHUNK_SIZE = 400;
    for (let i = 0; i < youtubeIds.length; i += CHUNK_SIZE) {
      const chunk = youtubeIds.slice(i, i + CHUNK_SIZE);
      const batch = writeBatch(db);
      for (const id of chunk) {
        if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) continue;
        batch.delete(doc(db, 'users', uid, 'videos', id));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchCollections(uid: string): Promise<VideoCollection[]> {
  const path = `users/${uid}/collections`;
  try {
    const q = query(
      collection(db, 'users', uid, 'collections'),
      orderBy('updatedAt', 'desc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<VideoCollection, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCollectionItems(
  uid: string,
  collectionId: string,
): Promise<CollectionVideoItem[]> {
  const safeColId = sanitizeDocId(collectionId);
  const path = `users/${uid}/collections/${safeColId}/items`;
  try {
    const q = query(
      collection(db, 'users', uid, 'collections', safeColId, 'items'),
      orderBy('order', 'asc'),
      limit(500),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<CollectionVideoItem, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createCollectionWithVideos(
  uid: string,
  params: {
    name: string;
    description?: string;
    preferredLayout: GridLayoutId;
    videos?: Array<Pick<LibraryVideo, 'youtubeId' | 'title' | 'channelTitle' | 'thumbnailUrl' | 'duration' | 'url'>>;
  },
): Promise<string> {
  const colId = generateSafeId('col');
  const colRef = doc(db, 'users', uid, 'collections', colId);
  const videos = params.videos || [];
  const previewThumbnails = videos.slice(0, 4).map((v) => v.thumbnailUrl.slice(0, 512));

  try {
    const batch = writeBatch(db);
    batch.set(colRef, {
      ownerId: uid,
      name: params.name.trim().slice(0, 120) || 'Untitled Collection',
      description: (params.description || '').trim().slice(0, 500),
      preferredLayout: params.preferredLayout,
      videoCount: videos.length,
      previewThumbnails,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    videos.forEach((v, idx) => {
      if (!/^[a-zA-Z0-9_-]{11}$/.test(v.youtubeId)) return;
      const itemRef = doc(db, 'users', uid, 'collections', colId, 'items', v.youtubeId);
      batch.set(itemRef, {
        ownerId: uid,
        youtubeId: v.youtubeId,
        title: (v.title || 'Untitled Video').slice(0, 300),
        channelTitle: (v.channelTitle || '').slice(0, 200),
        thumbnailUrl: v.thumbnailUrl.slice(0, 512),
        duration: (v.duration || '').slice(0, 24),
        url: v.url.slice(0, 512),
        order: idx,
        addedAt: serverTimestamp(),
      });
    });

    await batch.commit();
    return colId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/collections/${colId}`);
  }
}

export async function addVideosToCollection(
  uid: string,
  collectionId: string,
  videos: Array<Pick<LibraryVideo, 'youtubeId' | 'title' | 'channelTitle' | 'thumbnailUrl' | 'duration' | 'url'>>,
): Promise<void> {
  const safeColId = sanitizeDocId(collectionId);
  const colRef = doc(db, 'users', uid, 'collections', safeColId);
  try {
    const existingItems = await fetchCollectionItems(uid, safeColId);
    const existingIds = new Set(existingItems.map((i) => i.youtubeId));
    const toAdd = videos.filter((v) => /^[a-zA-Z0-9_-]{11}$/.test(v.youtubeId) && !existingIds.has(v.youtubeId));
    if (toAdd.length === 0) return;

    const baseOrder = existingItems.length;
    const allThumbs = [
      ...existingItems.map((i) => i.thumbnailUrl),
      ...toAdd.map((v) => v.thumbnailUrl),
    ].slice(0, 4);

    const batch = writeBatch(db);
    toAdd.forEach((v, idx) => {
      const itemRef = doc(db, 'users', uid, 'collections', safeColId, 'items', v.youtubeId);
      batch.set(itemRef, {
        ownerId: uid,
        youtubeId: v.youtubeId,
        title: (v.title || 'Untitled Video').slice(0, 300),
        channelTitle: (v.channelTitle || '').slice(0, 200),
        thumbnailUrl: v.thumbnailUrl.slice(0, 512),
        duration: (v.duration || '').slice(0, 24),
        url: v.url.slice(0, 512),
        order: baseOrder + idx,
        addedAt: serverTimestamp(),
      });
    });
    batch.update(colRef, {
      videoCount: existingItems.length + toAdd.length,
      previewThumbnails: allThumbs,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/collections/${safeColId}`);
  }
}

export async function removeVideoFromCollection(
  uid: string,
  collectionId: string,
  youtubeId: string,
): Promise<void> {
  const safeColId = sanitizeDocId(collectionId);
  const safeVidId = sanitizeDocId(youtubeId);
  try {
    const existingItems = await fetchCollectionItems(uid, safeColId);
    const remaining = existingItems.filter((i) => i.youtubeId !== safeVidId);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', uid, 'collections', safeColId, 'items', safeVidId));
    batch.update(doc(db, 'users', uid, 'collections', safeColId), {
      videoCount: remaining.length,
      previewThumbnails: remaining.slice(0, 4).map((i) => i.thumbnailUrl.slice(0, 512)),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/collections/${safeColId}/items/${safeVidId}`);
  }
}

export async function updateCollectionMeta(
  uid: string,
  collectionId: string,
  updates: { name: string; description?: string; preferredLayout: GridLayoutId },
): Promise<void> {
  const safeColId = sanitizeDocId(collectionId);
  try {
    await updateDoc(doc(db, 'users', uid, 'collections', safeColId), {
      name: updates.name.trim().slice(0, 120) || 'Untitled Collection',
      description: (updates.description || '').trim().slice(0, 500),
      preferredLayout: updates.preferredLayout,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/collections/${safeColId}`);
  }
}

export async function deleteCollectionById(uid: string, collectionId: string): Promise<void> {
  const safeColId = sanitizeDocId(collectionId);
  try {
    const items = await fetchCollectionItems(uid, safeColId);
    const batch = writeBatch(db);
    for (const item of items) {
      batch.delete(doc(db, 'users', uid, 'collections', safeColId, 'items', item.id));
    }
    batch.delete(doc(db, 'users', uid, 'collections', safeColId));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/collections/${safeColId}`);
  }
}

export async function fetchWorkspaces(uid: string): Promise<SavedWorkspace[]> {
  const path = `users/${uid}/workspaces`;
  try {
    const q = query(
      collection(db, 'users', uid, 'workspaces'),
      orderBy('updatedAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SavedWorkspace, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveWorkspace(
  uid: string,
  workspace: {
    id?: string;
    name: string;
    layout: GridLayoutId;
    customColumns?: number;
    activePlayerLimit: number;
    playbackSpeed: number;
    masterVolume: number;
    slots: WorkspaceSlot[];
  },
): Promise<string> {
  const wsId = workspace.id ? sanitizeDocId(workspace.id) : generateSafeId('ws');
  const ref = doc(db, 'users', uid, 'workspaces', wsId);
  const boundedSlots = workspace.slots.slice(0, 16).map((s, idx) => ({
    slotId: s.slotId,
    youtubeId: s.youtubeId,
    title: s.title.slice(0, 300),
    channelTitle: (s.channelTitle || '').slice(0, 200),
    thumbnailUrl: s.thumbnailUrl.slice(0, 512),
    duration: (s.duration || '').slice(0, 24),
    url: s.url.slice(0, 512),
    order: idx,
    muted: Boolean(s.muted),
    volume: Math.min(Math.max(Number(s.volume ?? 80), 0), 100),
    speed: Math.min(Math.max(Number(s.speed ?? 1), 0.25), 2.0),
  }));

  const payload: DocumentData = {
    ownerId: uid,
    name: workspace.name.trim().slice(0, 120) || 'Saved Workspace',
    layout: workspace.layout,
    activePlayerLimit: Math.min(Math.max(Math.round(workspace.activePlayerLimit), 1), 16),
    playbackSpeed: Math.min(Math.max(workspace.playbackSpeed, 0.25), 2.0),
    masterVolume: Math.min(Math.max(workspace.masterVolume, 0), 100),
    slots: boundedSlots,
    updatedAt: serverTimestamp(),
  };
  if (workspace.customColumns !== undefined) {
    payload['customColumns'] = Math.min(Math.max(Math.round(workspace.customColumns), 1), 6);
  }

  try {
    if (workspace.id) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
    return wsId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/workspaces/${wsId}`);
  }
}

export async function deleteWorkspaceById(uid: string, workspaceId: string): Promise<void> {
  const safeId = sanitizeDocId(workspaceId);
  try {
    await deleteDoc(doc(db, 'users', uid, 'workspaces', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/workspaces/${safeId}`);
  }
}

export async function fetchViewingHistory(uid: string): Promise<ViewingHistoryEntry[]> {
  const path = `users/${uid}/history`;
  try {
    const q = query(
      collection(db, 'users', uid, 'history'),
      orderBy('watchedAt', 'desc'),
      limit(150),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<ViewingHistoryEntry, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordViewingHistory(
  uid: string,
  entry: Omit<ViewingHistoryEntry, 'id' | 'ownerId' | 'watchedAt'>,
): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(entry.youtubeId)) return;
  const histId = generateSafeId('hist');
  try {
    await setDoc(doc(db, 'users', uid, 'history', histId), {
      ownerId: uid,
      youtubeId: entry.youtubeId,
      title: (entry.title || 'Untitled Video').slice(0, 300),
      channelTitle: (entry.channelTitle || '').slice(0, 200),
      thumbnailUrl: entry.thumbnailUrl.slice(0, 512),
      duration: (entry.duration || '').slice(0, 24),
      layoutUsed: (entry.layoutUsed || '4').slice(0, 20),
      watchedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/history/${histId}`);
  }
}

export async function clearViewingHistory(uid: string, entryIds: string[]): Promise<void> {
  const path = `users/${uid}/history`;
  try {
    const CHUNK = 400;
    for (let i = 0; i < entryIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const id of entryIds.slice(i, i + CHUNK)) {
        batch.delete(doc(db, 'users', uid, 'history', sanitizeDocId(id)));
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function logSyncHistory(
  uid: string,
  entry: Omit<SyncHistoryEntry, 'id' | 'ownerId' | 'syncedAt'>,
): Promise<void> {
  const syncId = generateSafeId('sync');
  try {
    await setDoc(doc(db, 'users', uid, 'syncHistory', syncId), {
      ownerId: uid,
      channelId: sanitizeDocId(entry.channelId),
      channelTitle: (entry.channelTitle || '').slice(0, 200),
      videosFetched: Math.max(0, entry.videosFetched),
      newVideosAdded: Math.max(0, entry.newVideosAdded),
      status: entry.status,
      errorMessage: (entry.errorMessage || '').slice(0, 500),
      syncedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/syncHistory/${syncId}`);
  }
}

export async function fetchSyncHistory(uid: string): Promise<SyncHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'users', uid, 'syncHistory'),
      orderBy('syncedAt', 'desc'),
      limit(25),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<SyncHistoryEntry, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/syncHistory`);
  }
}

export async function fetchNotifications(uid: string): Promise<UserNotification[]> {
  try {
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<UserNotification, 'id'>),
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/notifications`);
  }
}

export async function addNotification(
  uid: string,
  notif: Omit<UserNotification, 'id' | 'ownerId' | 'read' | 'createdAt'>,
): Promise<void> {
  const notifId = generateSafeId('notif');
  try {
    await setDoc(doc(db, 'users', uid, 'notifications', notifId), {
      ownerId: uid,
      title: notif.title.slice(0, 120),
      message: notif.message.slice(0, 400),
      type: notif.type,
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/notifications/${notifId}`);
  }
}

export async function markNotificationRead(uid: string, notifId: string): Promise<void> {
  const safeId = sanitizeDocId(notifId);
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', safeId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications/${safeId}`);
  }
}

export async function deleteAllUserCollections(uid: string): Promise<void> {
  const cols = await fetchCollections(uid);
  for (const col of cols) {
    await deleteCollectionById(uid, col.id);
  }
}

export async function syncNonSecretCloudProviderMeta(
  uid: string,
  meta: {
    id: string;
    label: string;
    keyPrefix: string;
    scopes: string[];
    orgName?: string;
    planTier?: string;
    status: 'connected' | 'error' | 'disconnected';
  },
): Promise<void> {
  try {
    const safeId = sanitizeDocId(meta.id);
    const ref = doc(db, 'users', uid, 'cloudProviders', safeId);
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        providerType: 'instabox',
        label: meta.label.slice(0, 80),
        keyPrefix: meta.keyPrefix.slice(0, 32),
        scopes: meta.scopes.slice(0, 12),
        orgName: (meta.orgName || '').slice(0, 120),
        planTier: (meta.planTier || '').slice(0, 40),
        status: meta.status,
        lastVerifiedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        label: meta.label.slice(0, 80),
        keyPrefix: meta.keyPrefix.slice(0, 32),
        scopes: meta.scopes.slice(0, 12),
        orgName: (meta.orgName || '').slice(0, 120),
        planTier: (meta.planTier || '').slice(0, 40),
        status: meta.status,
        lastVerifiedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking mirror: server-side encrypted store remains authoritative
  }
}

