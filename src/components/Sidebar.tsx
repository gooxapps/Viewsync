import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  Home,
  LayoutGrid,
  MonitorPlay,
  PlaySquare,
  PlusCircle,
  Settings,
  Terminal,
  Wifi,
  X,
} from 'lucide-react';
import type { PageId, UserProfile } from '../types/viewsync.ts';
import { ViewSyncLogo } from './ViewSyncLogo.tsx';

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  profile: UserProfile | null;
  systemHealthy: boolean;
  activePlayersCount: number;
  runningCloudCount?: number;
  onUpgradeClick: () => void;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof Home }> = [
  { id: 'dashboard', label: 'Dashboard', icon: Home },
  { id: 'studio', label: 'Studio', icon: LayoutGrid },
  { id: 'library', label: 'Library', icon: PlaySquare },
  { id: 'add-videos', label: 'Add Videos', icon: PlusCircle },
  { id: 'network', label: 'Network', icon: Wifi },
  { id: 'cloud', label: 'Cloud Manager', icon: Cloud },
  { id: 'remote-desktop', label: 'Remote Desktop', icon: MonitorPlay },
  { id: 'sessions', label: 'Remote Sessions', icon: Terminal },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const SIDEBAR_COLLAPSE_KEY = 'viewsync_sidebar_collapsed';

export function Sidebar({
  activePage,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  activePlayersCount,
  runningCloudCount = 0,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleNav = (id: PageId) => {
    onNavigate(id);
    onCloseMobile();
  };

  const renderContent = (isMobileDrawer: boolean) => {
    const isMini = !isMobileDrawer && collapsed;
    return (
      <div
        className={`flex flex-col h-full bg-[#080E20] border-r border-[#172442] select-none transition-all duration-150 ${
          isMini ? 'w-14' : 'w-48'
        }`}
      >
        {/* Brand Header + Collapse Toggle */}
        <div
          className={`h-16 flex items-center border-b border-[#14203B] ${
            isMini ? 'justify-center px-1.5' : 'justify-between px-3.5'
          }`}
        >
          {!isMini && <ViewSyncLogo compact />}
          {isMobileDrawer ? (
            <button
              type="button"
              onClick={onCloseMobile}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
              aria-label="Close menu"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-[#111C38]"
              aria-label={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              title={isMini ? 'Expand sidebar' : 'Collapse sidebar for wider video view'}
            >
              {isMini ? (
                <ChevronRight className="w-4 h-4" />
              ) : (
                <ChevronLeft className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* Primary Navigation */}
        <nav
          className={`flex-1 py-3 space-y-1 overflow-y-auto ${isMini ? 'px-1.5' : 'px-2.5'}`}
          aria-label="Main Navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                title={isMini ? item.label : undefined}
                className={`w-full flex items-center rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                  isMini ? 'justify-center px-0 py-2.5 relative' : 'gap-2.5 px-3 py-2.5'
                } ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#111C38]'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                {!isMini && <span className="truncate">{item.label}</span>}
                {item.id === 'studio' && activePlayersCount > 0 && (
                  <span
                    className={
                      isMini
                        ? 'absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-cyan-500 text-[#060B18] text-[9px] font-bold font-mono-num flex items-center justify-center'
                        : `ml-auto text-[10px] font-mono-num px-1.5 py-0.5 rounded ${
                            active ? 'bg-blue-500/50 text-white' : 'bg-[#172546] text-cyan-300'
                          }`
                    }
                  >
                    {activePlayersCount}
                  </span>
                )}
                {item.id === 'cloud' && runningCloudCount > 0 && (
                  <span
                    className={
                      isMini
                        ? 'absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-400 text-[#060B18] text-[9px] font-bold font-mono-num flex items-center justify-center'
                        : `ml-auto text-[10px] font-mono-num px-1.5 py-0.5 rounded ${
                            active ? 'bg-blue-500/50 text-white' : 'bg-emerald-500/15 text-emerald-300'
                          }`
                    }
                  >
                    {runningCloudCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Slim Collapsible Sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {renderContent(false)}
      </aside>

      {/* Tablet / Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{renderContent(true)}</div>
        </div>
      )}
    </>
  );
}
