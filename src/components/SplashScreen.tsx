import { Play, ShieldCheck, Zap } from 'lucide-react';

interface SplashScreenProps {
  onEnter: () => void;
}

export function SplashScreen({ onEnter }: SplashScreenProps) {
  return (
    <div className="fixed inset-0 z-[100] bg-[#050914] bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(37,99,235,0.25),rgba(255,255,255,0))] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#0B1328] border border-[#1E2E52] rounded-3xl p-6 sm:p-8 shadow-2xl text-center space-y-6 animate-in fade-in zoom-in-95 duration-300">
        <div className="relative w-32 h-32 mx-auto">
          <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-blue-600 to-cyan-400 animate-pulse opacity-75 blur-sm" />
          <div className="relative w-full h-full rounded-full p-1 bg-gradient-to-tr from-blue-500 to-cyan-400 shadow-xl">
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-10-29_at_3.54.26_PM_c4aadbe7.jpeg"
              alt="Developer Profile"
              className="w-full h-full rounded-full object-cover bg-slate-900"
            />
          </div>
          <div className="absolute -bottom-1 right-2 w-7 h-7 rounded-full bg-emerald-500 border-2 border-[#0B1328] flex items-center justify-center shadow" title="Online / Verified">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/30 text-cyan-300 text-[11px] font-semibold tracking-wider uppercase">
            <Zap className="w-3 h-3 text-cyan-400" />
            ViewSync Professional Suite
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            Gooxapps
          </h1>
          <p className="text-xs text-slate-300 font-mono">
            gooxapps@gmail.com
          </p>
          <div className="text-xs font-semibold text-emerald-400 font-mono-num pt-0.5">
            WhatsApp: 09037413373
          </div>
        </div>

        <div className="pt-2">
          <button
            type="button"
            onClick={onEnter}
            className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 hover:from-blue-500 hover:to-cyan-400 text-white text-sm font-semibold shadow-lg shadow-blue-600/25 inline-flex items-center justify-center gap-2 transition-transform hover:scale-[1.02] active:scale-[0.98]"
          >
            <Play className="w-4 h-4 fill-white" />
            Enter ViewSync Studio
          </button>
        </div>

        <div className="text-[11px] text-slate-500 pt-1">
          Multi-View Intelligent Bandwidth &amp; Cloud Browser System
        </div>
      </div>
    </div>
  );
}
