interface ViewSyncLogoProps {
  compact?: boolean;
}

export function ViewSyncLogo({ compact = false }: ViewSyncLogoProps) {
  return (
    <div className="flex items-center gap-3 select-none">
      <div className="relative w-9 h-9 shrink-0 flex items-center justify-center rounded-xl bg-gradient-to-br from-blue-600/25 to-cyan-500/20 border border-blue-500/30">
        <svg
          viewBox="0 0 36 36"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-6 h-6"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="vsGradPrimary" x1="4" y1="6" x2="32" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#38BDF8" />
              <stop offset="100%" stopColor="#2563EB" />
            </linearGradient>
          </defs>
          <path
            d="M8 7.5C8 6.1 9.5 5.2 10.7 5.9L28.5 16.4C29.7 17.1 29.7 18.9 28.5 19.6L10.7 30.1C9.5 30.8 8 29.9 8 28.5V7.5Z"
            fill="url(#vsGradPrimary)"
          />
          <path
            d="M13 13.5L21 18L13 22.5V13.5Z"
            fill="#060B18"
            fillOpacity="0.85"
          />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0">
          <div className="text-lg font-bold tracking-tight text-white leading-tight whitespace-nowrap">
            ViewSync
          </div>
          <div className="text-[11px] text-slate-400 tracking-wide leading-tight whitespace-nowrap">
            See More. Sync Better.
          </div>
        </div>
      )}
    </div>
  );
}
