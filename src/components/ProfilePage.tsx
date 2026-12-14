import { Bookmark, Crown, LayoutGrid, Mail, PlaySquare, ShieldCheck, Youtube } from 'lucide-react';
import type { ConnectedChannel, UserProfile } from '../types/viewsync.ts';

interface ProfilePageProps {
  profile: UserProfile | null;
  channel: ConnectedChannel | null;
  isSignedIn: boolean;
  videosCount: number;
  collectionsCount: number;
  workspacesCount: number;
  onUpgradeClick: () => void;
  onOpenSettings: () => void;
  onEnableCloudSync: () => void;
}

export function ProfilePage({
  profile,
  channel,
  isSignedIn,
  videosCount,
  collectionsCount,
  workspacesCount,
  onUpgradeClick,
  onOpenSettings,
  onEnableCloudSync,
}: ProfilePageProps) {
  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">User Profile</h1>
          <p className="text-xs text-slate-400 mt-1">
            Workspace overview, connected YouTube channel identity, and subscription tier.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!isSignedIn && (
            <button
              type="button"
              onClick={onEnableCloudSync}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
            >
              Sign In for Cloud Sync
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-4 py-2 rounded-xl bg-[#0D162C] hover:bg-[#152244] border border-[#1E2E52] text-xs font-medium text-white"
          >
            Edit Account Settings
          </button>
        </div>
      </div>

      {/* Identity Card */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          {profile?.photoURL ? (
            <img
              src={profile.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="w-16 h-16 rounded-2xl object-cover border border-[#24396B]"
            />
          ) : (
            <div className="w-16 h-16 rounded-2xl bg-blue-600 text-white text-xl font-bold flex items-center justify-center">
              {(profile?.displayName || 'V').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white">
              {profile?.displayName || 'ViewSync Studio'}
            </h2>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Mail className="w-3.5 h-3.5" />
              <span>{isSignedIn ? profile?.email : 'Local Browser Workspace (No login required)'}</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-emerald-400 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isSignedIn ? 'Cloud Sync Active' : 'Instant Local Persistence Active'}</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start sm:items-end gap-2">
          <span className="text-xs font-semibold text-cyan-300 uppercase tracking-wider">
            {profile?.plan || 'free'} Plan
          </span>
          <button
            type="button"
            onClick={onUpgradeClick}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Crown className="w-3.5 h-3.5 text-amber-300" />
            Manage Subscription
          </button>
        </div>
      </div>

      {/* Real Workspace Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <PlaySquare className="w-4 h-4 text-blue-400" />
            <span>Library Videos</span>
          </div>
          <div className="text-2xl font-bold text-white font-mono-num">
            {videosCount.toLocaleString()}
          </div>
        </div>
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <Bookmark className="w-4 h-4 text-cyan-400" />
            <span>Saved Collections</span>
          </div>
          <div className="text-2xl font-bold text-white font-mono-num">
            {collectionsCount.toLocaleString()}
          </div>
        </div>
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <LayoutGrid className="w-4 h-4 text-emerald-400" />
            <span>Saved Workspaces</span>
          </div>
          <div className="text-2xl font-bold text-white font-mono-num">
            {workspacesCount.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Connected Channel Summary */}
      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Youtube className="w-4 h-4 text-red-400" />
          <h3 className="text-sm font-semibold text-white">Linked YouTube Channel</h3>
        </div>
        {channel ? (
          <div className="flex items-center gap-3 text-xs text-slate-300">
            {channel.thumbnailUrl && (
              <img
                src={channel.thumbnailUrl}
                alt={channel.title}
                referrerPolicy="no-referrer"
                className="w-10 h-10 rounded-full object-cover"
              />
            )}
            <div>
              <div className="font-semibold text-white">{channel.title}</div>
              <div className="text-slate-400 font-mono-num">
                Channel ID: {channel.channelId} · Status: {channel.status}
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            No YouTube channel has been connected to this profile yet.
          </p>
        )}
      </div>
    </div>
  );
}
