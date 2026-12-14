import { useEffect, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ChevronDown,
  Crown,
  LogOut,
  Menu,
  Search,
  Settings,
  User as UserIcon,
  Youtube,
} from 'lucide-react';
import type { PageId, UserNotification, UserProfile } from '../types/viewsync.ts';

interface TopBarProps {
  globalSearch: string;
  onGlobalSearchChange: (value: string) => void;
  onSearchSubmit: () => void;
  onOpenChannelSearch: (initialQuery?: string) => void;
  onOpenMobileMenu: () => void;
  profile: UserProfile | null;
  isSignedIn: boolean;
  notifications: UserNotification[];
  onMarkNotificationRead: (id: string) => void;
  onNavigate: (page: PageId) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenUpgrade: () => void;
}

export function TopBar({
  globalSearch,
  onGlobalSearchChange,
  onSearchSubmit,
  onOpenChannelSearch,
  onOpenMobileMenu,
  profile,
  isSignedIn,
  notifications,
  onMarkNotificationRead,
  onNavigate,
  onSignIn,
  onSignOut,
  onOpenUpgrade,
}: TopBarProps) {
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchMenuOpen, setSearchMenuOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const triggerChannelLookup = () => {
    setSearchMenuOpen(false);
    onOpenChannelSearch(globalSearch.trim());
  };

  return (
    <header className="h-16 px-4 md:px-6 bg-[#070D1D]/90 backdrop-blur-md border-b border-[#172442] flex items-center justify-between gap-4 sticky top-0 z-30">
      <div className="flex items-center gap-2.5 flex-1 max-w-2xl" ref={searchRef}>
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-lg text-slate-300 hover:text-white hover:bg-[#111C38]"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (globalSearch.trim()) {
              triggerChannelLookup();
            } else {
              onSearchSubmit();
            }
          }}
          className="relative flex-1 flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={globalSearch}
              onFocus={() => setSearchMenuOpen(true)}
              onChange={(e) => {
                onGlobalSearchChange(e.target.value);
                setSearchMenuOpen(true);
              }}
              placeholder="Search YouTube channel name, @handle, or library..."
              aria-label="Global channel and video search"
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#0D162C] border border-[#1E2E52] text-sm text-white placeholder-slate-400 focus:outline-none focus:border-blue-500 transition-colors"
            />

            {searchMenuOpen && globalSearch.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-12 bg-[#0B1328] border border-[#1E2E52] rounded-xl shadow-2xl overflow-hidden z-40 divide-y divide-[#16223F]">
                <button
                  type="button"
                  onClick={triggerChannelLookup}
                  className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-[#132040] flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2 text-white font-medium truncate">
                    <Youtube className="w-4 h-4 text-red-400 shrink-0" />
                    <span className="truncate">
                      Search YouTube Channel: <span className="text-cyan-300">&ldquo;{globalSearch.trim()}&rdquo;</span>
                    </span>
                  </span>
                  <span className="text-[11px] text-cyan-400 font-semibold shrink-0">
                    Copy Videos →
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSearchMenuOpen(false);
                    onSearchSubmit();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-xs text-slate-300 hover:bg-[#132040] flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate">
                      Filter saved videos in My Library for &ldquo;{globalSearch.trim()}&rdquo;
                    </span>
                  </span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={triggerChannelLookup}
            className="hidden sm:inline-flex h-10 px-3.5 rounded-xl bg-[#0D162C] hover:bg-[#142244] border border-[#23355E] text-xs font-semibold text-cyan-300 items-center gap-1.5 whitespace-nowrap transition-colors"
            title="Search any YouTube channel by name and copy its videos"
          >
            <Youtube className="w-3.5 h-3.5 text-red-400" />
            Find Channel
          </button>
        </form>
      </div>

      <div className="flex items-center gap-2.5 shrink-0">
        {/* Notifications */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="relative w-10 h-10 rounded-xl bg-[#0D162C] border border-[#1E2E52] hover:border-[#2C4275] flex items-center justify-center text-slate-300 hover:text-white transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 bg-[#0B1328] border border-[#1E2E52] rounded-2xl shadow-2xl overflow-hidden z-40">
              <div className="px-4 py-3 border-b border-[#182544] flex items-center justify-between">
                <span className="text-xs font-semibold text-white">Notifications</span>
                <span className="text-[11px] text-slate-400 font-mono-num">
                  {unreadCount} unread
                </span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#16223F]">
                {notifications.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-400">
                    No notifications yet. Activity from channel syncs and video imports will appear here.
                  </div>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 text-xs flex items-start justify-between gap-2 ${
                        n.read ? 'opacity-70' : 'bg-blue-600/5'
                      }`}
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="font-medium text-white">{n.title}</div>
                        <div className="text-slate-400 leading-relaxed">{n.message}</div>
                      </div>
                      {!n.read && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead(n.id)}
                          className="p-1 rounded text-cyan-400 hover:bg-slate-800 shrink-0"
                          title="Mark as read"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Account Dropdown */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            className="h-10 pl-2 pr-3 rounded-xl bg-[#0D162C] border border-[#1E2E52] hover:border-[#2C4275] flex items-center gap-2.5 transition-colors"
          >
            {profile?.photoURL ? (
              <img
                src={profile.photoURL}
                alt={profile.displayName}
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-full object-cover"
              />
            ) : (
              <div className="w-7 h-7 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">
                {(profile?.displayName || 'V').slice(0, 1).toUpperCase()}
              </div>
            )}
            <span className="hidden sm:inline text-xs font-medium text-slate-200 max-w-[120px] truncate">
              {profile?.displayName || 'ViewSync User'}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 mt-2 w-56 bg-[#0B1328] border border-[#1E2E52] rounded-2xl shadow-2xl py-1.5 z-40">
              <div className="px-4 py-2.5 border-b border-[#182544]">
                <div className="text-xs font-semibold text-white truncate">
                  {profile?.displayName || 'ViewSync Studio'}
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {isSignedIn ? profile?.email : 'Local Browser Workspace'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onNavigate('profile');
                  setMenuOpen(false);
                }}
                className="w-full px-4 py-2 text-left text-xs text-slate-300 hover:text-white hover:bg-[#142244] flex items-center gap-2.5"
              >
                <UserIcon className="w-3.5 h-3.5" />
                User Profile
              </button>
              <button
                type="button"
                onClick={() => {
                  onNavigate('settings');
                  setMenuOpen(false);
                }}
                className="w-full px-4 py-2 text-left text-xs text-slate-300 hover:text-white hover:bg-[#142244] flex items-center gap-2.5"
              >
                <Settings className="w-3.5 h-3.5" />
                Settings
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenUpgrade();
                  setMenuOpen(false);
                }}
                className="w-full px-4 py-2 text-left text-xs text-amber-300 hover:bg-[#142244] flex items-center gap-2.5"
              >
                <Crown className="w-3.5 h-3.5" />
                Upgrade Plan
              </button>
              <div className="my-1 border-t border-[#182544]" />
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-red-400 hover:bg-red-500/10 flex items-center gap-2.5"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out of Cloud Sync
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onSignIn();
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-cyan-300 hover:bg-[#142244] flex items-center gap-2.5"
                >
                  <UserIcon className="w-3.5 h-3.5" />
                  Optional Google Cloud Sync
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
