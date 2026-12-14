import { useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound, ShieldCheck, X } from 'lucide-react';

interface YouTubeSetupModalProps {
  open: boolean;
  onClose: () => void;
  callbackUrl: string;
  oauthConfigured: boolean;
  apiKeyConfigured: boolean;
}

export function YouTubeSetupModal({
  open,
  onClose,
  callbackUrl,
  oauthConfigured,
  apiKeyConfigured,
}: YouTubeSetupModalProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (!open) return null;

  const browserCallback =
    typeof window !== 'undefined' ? `${window.location.origin}/auth/callback` : callbackUrl;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(browserCallback);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#1A2744]">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-5 h-5 text-cyan-400" />
            <h3 className="text-base font-semibold text-white">
              YouTube Data API v3 OAuth Setup
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors"
            aria-label="Close setup guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-sm text-slate-300 max-h-[80vh] overflow-y-auto">
          <div className="p-3.5 rounded-xl bg-[#0E1833] border border-blue-500/25 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <p className="text-white font-medium">
                {oauthConfigured
                  ? 'Google OAuth credentials are detected on the server.'
                  : 'Google OAuth credentials are required to connect your YouTube channel.'}
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Private tokens and client secrets remain strictly on the ViewSync server.
                {!apiKeyConfigured &&
                  ' External YouTube URLs can still be imported immediately via YouTube oEmbed.'}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              1. Google Cloud Console Setup
            </p>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-300 leading-relaxed">
              <li>
                Open{' '}
                <a
                  href="https://console.cloud.google.com/apis/library/youtube.googleapis.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-400 hover:underline inline-flex items-center gap-1"
                >
                  YouTube Data API v3
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                and enable it for your Google Cloud project.
              </li>
              <li>
                Go to{' '}
                <a
                  href="https://console.cloud.google.com/apis/credentials"
                  target="_blank"
                  rel="noreferrer"
                  className="text-cyan-400 hover:underline inline-flex items-center gap-1"
                >
                  Credentials
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                and create an <strong>OAuth 2.0 Client ID</strong> (Web application).
              </li>
              <li>Add this exact Authorized Redirect URI:</li>
            </ol>

            <div className="flex items-center gap-2 bg-[#060B18] border border-[#1E2E52] rounded-lg px-3 py-2">
              <code className="text-xs font-mono text-cyan-300 truncate flex-1">
                {browserCallback}
              </code>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 text-xs font-medium shrink-0 transition-colors"
              >
                {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedUrl ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              2. Configure Server Secrets
            </p>
            <p className="text-xs text-slate-400">
              Add these environment variables in AI Studio (<strong className="text-slate-200">Settings &gt; Secrets</strong>):
            </p>
            <div className="grid grid-cols-1 gap-2 text-xs font-mono">
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#060B18] border border-[#1A2744]">
                <span className="text-white">GOOGLE_CLIENT_ID</span>
                <span className="text-slate-400">OAuth 2.0 Web Client ID</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#060B18] border border-[#1A2744]">
                <span className="text-white">GOOGLE_CLIENT_SECRET</span>
                <span className="text-slate-400">OAuth 2.0 Client Secret</span>
              </div>
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-[#060B18] border border-[#1A2744]">
                <span className="text-white">YOUTUBE_API_KEY</span>
                <span className="text-slate-400">Optional (for extended metadata)</span>
              </div>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 bg-[#080F22] border-t border-[#1A2744] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
