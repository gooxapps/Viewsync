import { useEffect, useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  FolderOpen,
  LayoutGrid,
  Plus,
  Trash2,
  Tv2,
  Wifi,
  X,
} from 'lucide-react';
import type {
  CollectionVideoItem,
  GridLayoutId,
  LibraryVideo,
  SavedWorkspace,
  VideoCollection,
} from '../types/viewsync.ts';

interface CollectionsPageProps {
  collections: VideoCollection[];
  workspaces: SavedWorkspace[];
  libraryVideos: LibraryVideo[];
  onFetchCollectionItems: (collectionId: string) => Promise<CollectionVideoItem[]>;
  onCreateCollection: (
    name: string,
    description: string,
    preferredLayout: GridLayoutId,
    videos: LibraryVideo[],
  ) => Promise<void>;
  onUpdateCollection: (
    collectionId: string,
    updates: { name: string; description: string; preferredLayout: GridLayoutId },
  ) => Promise<void>;
  onAddVideosToCollection: (collectionId: string, videos: LibraryVideo[]) => Promise<void>;
  onRemoveVideoFromCollection: (collectionId: string, youtubeId: string) => Promise<void>;
  onDeleteCollection: (collectionId: string) => Promise<void>;
  onLoadCollectionIntoStudio: (collectionId: string) => void;
  onLoadWorkspace: (workspace: SavedWorkspace) => void;
  onDeleteWorkspace: (workspaceId: string) => Promise<void>;
  onOpenSessionManager: () => void;
  onOpenNetworkMonitor: () => void;
}

export function CollectionsPage({
  collections,
  workspaces,
  libraryVideos,
  onFetchCollectionItems,
  onCreateCollection,
  onUpdateCollection,
  onAddVideosToCollection,
  onRemoveVideoFromCollection,
  onDeleteCollection,
  onLoadCollectionIntoStudio,
  onLoadWorkspace,
  onDeleteWorkspace,
  onOpenSessionManager,
  onOpenNetworkMonitor,
}: CollectionsPageProps) {
  const [selectedCollection, setSelectedCollection] = useState<VideoCollection | null>(null);
  const [collectionItems, setCollectionItems] = useState<CollectionVideoItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newLayout, setNewLayout] = useState<GridLayoutId>('4');
  const [pickedIds, setPickedIds] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editLayout, setEditLayout] = useState<GridLayoutId>('4');

  const [addVideoOpen, setAddVideoOpen] = useState(false);
  const [addPickedIds, setAddPickedIds] = useState<Set<string>>(new Set());

  const loadItems = async (col: VideoCollection) => {
    setSelectedCollection(col);
    setLoadingItems(true);
    try {
      const items = await onFetchCollectionItems(col.id);
      setCollectionItems(items);
    } finally {
      setLoadingItems(false);
    }
  };

  useEffect(() => {
    if (selectedCollection) {
      const refreshed = collections.find((c) => c.id === selectedCollection.id);
      if (refreshed) {
        setSelectedCollection(refreshed);
      } else {
        setSelectedCollection(null);
        setCollectionItems([]);
      }
    }
  }, [collections, selectedCollection]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    try {
      const starter = libraryVideos.filter((v) => pickedIds.has(v.youtubeId));
      await onCreateCollection(newName.trim(), newDesc.trim(), newLayout, starter);
      setNewName('');
      setNewDesc('');
      setPickedIds(new Set());
      setCreateOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCollection || !editName.trim()) return;
    setSaving(true);
    try {
      await onUpdateCollection(selectedCollection.id, {
        name: editName.trim(),
        description: editDesc.trim(),
        preferredLayout: editLayout,
      });
      setEditOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleAddMoreVideos = async () => {
    if (!selectedCollection || addPickedIds.size === 0) return;
    setSaving(true);
    try {
      const chosen = libraryVideos.filter((v) => addPickedIds.has(v.youtubeId));
      await onAddVideosToCollection(selectedCollection.id, chosen);
      setAddPickedIds(new Set());
      setAddVideoOpen(false);
      await loadItems(selectedCollection);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Saved Collections &amp; Workspaces</h1>
          <p className="text-xs text-slate-400 mt-1">
            Organize themed video sets with preferred grid layouts and reopen entire Multi-View workspaces.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          New Collection
        </button>
      </div>

      {/* Collections Grid + Detail Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-5 space-y-3">
          {collections.length === 0 ? (
            <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-8 text-center space-y-3">
              <Bookmark className="w-7 h-7 text-cyan-400 mx-auto" />
              <div className="text-sm font-semibold text-white">No Collections Created Yet</div>
              <p className="text-xs text-slate-400">
                Create collections like Music Mix, Business Research, or Tutorials to launch them in Multi-View with one click.
              </p>
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Create First Collection
              </button>
            </div>
          ) : (
            collections.map((col) => {
              const active = selectedCollection?.id === col.id;
              return (
                <div
                  key={col.id}
                  onClick={() => loadItems(col)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-colors space-y-3 ${
                    active
                      ? 'bg-[#101C3D] border-blue-500'
                      : 'bg-[#0B1328] border-[#1B2A4A] hover:border-[#2B4377]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white truncate">{col.name}</h3>
                      {col.description && (
                        <p className="text-xs text-slate-400 line-clamp-2 mt-0.5">{col.description}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onLoadCollectionIntoStudio(col.id);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      <Tv2 className="w-3.5 h-3.5" />
                      Load
                    </button>
                  </div>

                  {col.previewThumbnails && col.previewThumbnails.length > 0 && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {col.previewThumbnails.slice(0, 4).map((thumb, idx) => (
                        <img
                          key={`${col.id}-t-${idx}`}
                          src={thumb}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full aspect-video object-cover rounded-lg bg-slate-900"
                        />
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-[#162340]">
                    <span className="font-mono-num">{col.videoCount} videos</span>
                    <span>Preferred grid: {col.preferredLayout}-up</span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Selected Collection Details */}
        <div className="lg:col-span-7">
          {selectedCollection ? (
            <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#162340]">
                <div>
                  <h2 className="text-base font-bold text-white">{selectedCollection.name}</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {selectedCollection.description || 'No description'} · Grid: {selectedCollection.preferredLayout}-up
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onLoadCollectionIntoStudio(selectedCollection.id)}
                    className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Tv2 className="w-3.5 h-3.5" />
                    Load in Studio
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddVideoOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-xs text-slate-200 inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 text-cyan-400" />
                    Add Videos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditName(selectedCollection.name);
                      setEditDesc(selectedCollection.description || '');
                      setEditLayout(selectedCollection.preferredLayout);
                      setEditOpen(true);
                    }}
                    className="p-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300"
                    title="Rename or edit collection"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCollection(selectedCollection.id)}
                    className="p-1.5 rounded-lg bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-400"
                    title="Delete collection"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {loadingItems ? (
                <div className="py-8 text-center text-xs text-slate-400">Loading collection videos...</div>
              ) : collectionItems.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  This collection has no videos yet. Click &ldquo;Add Videos&rdquo; to populate it from your library.
                </div>
              ) : (
                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                  {collectionItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl bg-[#070D1D] border border-[#162340]"
                    >
                      <img
                        src={item.thumbnailUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-20 h-12 rounded-lg object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-white truncate">{item.title}</div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {item.channelTitle || 'YouTube'} {item.duration ? `· ${item.duration}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await onRemoveVideoFromCollection(selectedCollection.id, item.youtubeId);
                          await loadItems(selectedCollection);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/10"
                        title="Remove from collection"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-8 text-center text-xs text-slate-400">
              Select a collection on the left to inspect, add, remove, or reorder its videos.
            </div>
          )}
        </div>
      </div>

      {/* Saved Workspaces Section */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-cyan-400" />
            <h2 className="text-sm font-semibold text-white">
              Saved Multi-View Workspaces &amp; Sessions
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenSessionManager}
              className="px-3 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5 text-blue-400" />
              Playback Session Manager
            </button>
            <button
              type="button"
              onClick={onOpenNetworkMonitor}
              className="px-3 py-1.5 rounded-lg bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-xs font-medium text-cyan-300 inline-flex items-center gap-1.5"
            >
              <Wifi className="w-3.5 h-3.5" />
              Network Manager
            </button>
          </div>
        </div>

        {workspaces.length === 0 ? (
          <p className="text-xs text-slate-400">
            No saved workspaces yet. Click &ldquo;Save Workspace&rdquo; inside Multi-View Studio to snapshot your current layout, selected videos, speed, and volume.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {workspaces.map((ws) => (
              <div
                key={ws.id}
                className="p-4 rounded-xl bg-[#070D1D] border border-[#162340] flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white truncate">{ws.name}</h3>
                    <button
                      type="button"
                      onClick={() => onDeleteWorkspace(ws.id)}
                      className="p-1 rounded text-slate-500 hover:text-red-400"
                      title="Delete workspace"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1 font-mono-num">
                    {ws.slots.length} videos · {ws.layout}-up · {ws.playbackSpeed}x speed
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onLoadWorkspace(ws)}
                  className="w-full py-2 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Reopen Workspace
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create Collection Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-lg bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Create Video Collection</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Collection Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Business Research"
                  className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Description</label>
                <input
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Optional notes for this video set..."
                  className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Preferred Grid Layout</label>
                <select
                  value={newLayout}
                  onChange={(e) => setNewLayout(e.target.value as GridLayoutId)}
                  className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
                >
                  {(['1', '2', '3', '4', '6', '9', '12'] as const).map((l) => (
                    <option key={l} value={l}>
                      {l} Video Layout
                    </option>
                  ))}
                </select>
              </div>
              {libraryVideos.length > 0 && (
                <div>
                  <label className="block text-xs text-slate-400 mb-1.5">
                    Include Videos from Library ({pickedIds.size} selected)
                  </label>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[#070D1D] border border-[#162340]">
                    {libraryVideos.slice(0, 40).map((v) => {
                      const sel = pickedIds.has(v.youtubeId);
                      return (
                        <button
                          key={v.youtubeId}
                          type="button"
                          onClick={() =>
                            setPickedIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(v.youtubeId)) next.delete(v.youtubeId);
                              else next.add(v.youtubeId);
                              return next;
                            })
                          }
                          className={`w-full flex items-center gap-2 p-1.5 rounded-lg text-left text-xs ${
                            sel ? 'bg-blue-600/20 text-white' : 'text-slate-300 hover:bg-[#111C38]'
                          }`}
                        >
                          <Check className={`w-3.5 h-3.5 shrink-0 ${sel ? 'text-cyan-400' : 'text-transparent'}`} />
                          <span className="truncate flex-1">{v.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !newName.trim()}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                {saving ? 'Creating...' : 'Create Collection'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Collection Modal */}
      {editOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleEditSubmit}
            className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-white">Edit Collection</h3>
            <div className="space-y-3">
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              />
              <input
                type="text"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
                placeholder="Description"
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              />
              <select
                value={editLayout}
                onChange={(e) => setEditLayout(e.target.value as GridLayoutId)}
                className="w-full h-10 px-3 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-sm text-white"
              >
                {(['1', '2', '3', '4', '6', '9', '12'] as const).map((l) => (
                  <option key={l} value={l}>
                    {l} Video Layout
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Add Videos to Existing Collection Modal */}
      {addVideoOpen && selectedCollection && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#0B1328] border border-[#1E2E52] rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-semibold text-white">
              Add Library Videos to &ldquo;{selectedCollection.name}&rdquo;
            </h3>
            <div className="max-h-64 overflow-y-auto space-y-1.5 p-2 rounded-xl bg-[#070D1D] border border-[#162340]">
              {libraryVideos.map((v) => {
                const sel = addPickedIds.has(v.youtubeId);
                return (
                  <button
                    key={v.youtubeId}
                    type="button"
                    onClick={() =>
                      setAddPickedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(v.youtubeId)) next.delete(v.youtubeId);
                        else next.add(v.youtubeId);
                        return next;
                      })
                    }
                    className={`w-full flex items-center gap-2.5 p-2 rounded-lg text-left text-xs ${
                      sel ? 'bg-blue-600/20 text-white' : 'text-slate-300 hover:bg-[#111C38]'
                    }`}
                  >
                    <Check className={`w-3.5 h-3.5 shrink-0 ${sel ? 'text-cyan-400' : 'text-transparent'}`} />
                    <span className="truncate flex-1">{v.title}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddVideoOpen(false)}
                className="px-4 py-2 rounded-xl bg-[#070D1D] border border-[#1E2E52] text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddMoreVideos}
                disabled={saving || addPickedIds.size === 0}
                className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold"
              >
                Add {addPickedIds.size} Video(s)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
