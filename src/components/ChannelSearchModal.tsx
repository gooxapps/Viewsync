import { X, Youtube } from 'lucide-react';
import type { LibraryVideo } from '../types/viewsync.ts';
import { ChannelSearchExplorer } from './ChannelSearchExplorer.tsx';

interface ChannelSearchModalProps {
  open: boolean;
  initialQuery?: string;
  libraryVideos: LibraryVideo[];
  onImportVideos: (
    videos: Array<Omit<LibraryVideo, 'ownerId' | 'createdAt' | 'updatedAt'>>,
  ) => Promise<{ added: number; updated: number }>;
  onStartWatching: (videos: LibraryVideo[], switchToStudio?: boolean) => void;
  onDuplicateVideo?: (video: LibraryVideo) => void;
  onOpenLibrary: () => void;
  onClose: () => void;
}

export function ChannelSearchModal({
  open,
  initialQuery = '',
  libraryVideos,
  onImportVideos,
  onStartWatching,
  onDuplicateVideo,
  onOpenLibrary,
  onClose,
}: ChannelSearchModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="w-full max-w-4xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl shadow-2xl overflow-hidden my-auto">
        <div className="px-5 py-4 border-b border-[#182544] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-red-600/20 border border-red-500/30 flex items-center justify-center text-red-400 shrink-0">
              <Youtube className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                Search YouTube Channel &amp; Copy Videos
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Find your channel by name, review its videos, copy all or selected videos to your library, and start watching.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close channel search modal"
            className="p-2 rounded-xl bg-[#070D1D] hover:bg-[#142244] border border-[#1E2E52] text-slate-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 max-h-[82vh] overflow-y-auto">
          <ChannelSearchExplorer
            initialQuery={initialQuery}
            libraryVideos={libraryVideos}
            onImportVideos={onImportVideos}
            onStartWatching={onStartWatching}
            onDuplicateVideo={onDuplicateVideo}
            onOpenLibrary={onOpenLibrary}
            onClose={onClose}
          />
        </div>
      </div>
    </div>
  );
}
