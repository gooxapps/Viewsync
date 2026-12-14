import { AlertCircle, Cpu, KeyRound, Layers, PlaySquare, ShieldCheck } from 'lucide-react';

interface HelpSupportPageProps {
  onOpenOAuthGuide: () => void;
}

export function HelpSupportPage({ onOpenOAuthGuide }: HelpSupportPageProps) {
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-white">Help &amp; Support</h1>
        <p className="text-xs text-slate-400 mt-1">
          Guides for connecting your YouTube channel, optimizing multi-player performance, and troubleshooting playback restrictions.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-cyan-400">
            <KeyRound className="w-4 h-4" />
            <h2 className="text-sm font-semibold text-white">Connecting Your YouTube Channel</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            ViewSync uses Google OAuth 2.0 and the official YouTube Data API v3 (`youtube.readonly`) to securely retrieve your channel profile and paginated uploads history. All OAuth tokens are managed strictly on the server.
          </p>
          <button
            type="button"
            onClick={onOpenOAuthGuide}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
          >
            View OAuth Configuration Guide
          </button>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-emerald-400">
            <Cpu className="w-4 h-4" />
            <h2 className="text-sm font-semibold text-white">Three-Layer RAM Optimization</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Storing 1,000+ videos in My YouTube Library only stores lightweight metadata and thumbnails — zero YouTube iframe players are created in the library. Active YouTube IFrame Players are mounted only in Multi-View Studio up to your configured Active Player Limit (default 4).
          </p>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-amber-400">
            <AlertCircle className="w-4 h-4" />
            <h2 className="text-sm font-semibold text-white">Non-Embeddable Videos (Errors 101 / 150)</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Some YouTube creators or copyright holders disable external embedding on their videos. When this happens, ViewSync displays a clear notice on that player card with a direct &ldquo;Watch on YouTube&rdquo; link while keeping all other grid players running smoothly.
          </p>
        </div>

        <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-blue-400">
            <PlaySquare className="w-4 h-4" />
            <h2 className="text-sm font-semibold text-white">Synchronized Playback &amp; Browser Autoplay</h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Clicking &ldquo;Play All&rdquo; dispatches play commands across all mounted YouTube IFrame players. Because each stream buffers independently over your network and browsers may restrict unmuted autoplay, muting secondary streams before clicking Play All produces the smoothest simultaneous start.
          </p>
        </div>
      </div>

      <div className="bg-[#0B1328] border border-[#1B2A4A] rounded-2xl p-5 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs text-slate-300 leading-relaxed">
          <div className="font-semibold text-white flex items-center gap-2">
            <Layers className="w-3.5 h-3.5 text-blue-400" />
            YouTube API Services Compliance
          </div>
          <p>
            ViewSync uses official YouTube IFrame Player embeds and YouTube Data API v3 solely for legitimate video organization, research, comparison, and synchronized multi-stream viewing. You can revoke your YouTube connection or delete imported metadata at any time in Settings.
          </p>
        </div>
      </div>
    </div>
  );
}
