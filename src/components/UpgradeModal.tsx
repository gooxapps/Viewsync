import { Check, Crown, X } from 'lucide-react';
import type { UserProfile } from '../types/viewsync.ts';

interface UpgradeModalProps {
  open: boolean;
  currentPlan: UserProfile['plan'];
  onSelectPlan: (plan: UserProfile['plan']) => Promise<void>;
  onClose: () => void;
}

const PLANS: Array<{
  id: UserProfile['plan'];
  name: string;
  audience: string;
  price: string;
  features: string[];
}> = [
  {
    id: 'free',
    name: 'Starter',
    audience: 'For personal multi-view workflows',
    price: '$0 / month',
    features: [
      'Up to 4 default simultaneous players',
      'Unlimited YouTube link importing',
      'Full YouTube channel sync',
      'Saved collections & viewing history',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Studio',
    audience: 'For creators & researchers',
    price: '$12 / month',
    features: [
      'Up to 9 simultaneous active players',
      'Unlimited saved workspaces & collections',
      'Priority batch link validation',
      'Custom grid column presets',
    ],
  },
  {
    id: 'studio',
    name: 'Production',
    audience: 'For broadcast & monitoring teams',
    price: '$29 / month',
    features: [
      'Up to 16 simultaneous active players',
      '12-up & custom production layouts',
      'Full library scale for 5,000+ videos',
      'Dedicated RAM-saver deferral queue',
    ],
  },
];

export function UpgradeModal({ open, currentPlan, onSelectPlan, onClose }: UpgradeModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-[#0B1328] border border-[#1E2E52] rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-6 py-4 border-b border-[#182544] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crown className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white">Choose Your ViewSync Plan</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          {PLANS.map((plan) => {
            const active = currentPlan === plan.id;
            return (
              <div
                key={plan.id}
                className={`p-5 rounded-2xl border flex flex-col justify-between gap-5 ${
                  active
                    ? 'bg-[#101D40] border-blue-500'
                    : 'bg-[#070D1D] border-[#1A2744]'
                }`}
              >
                <div className="space-y-3">
                  <div>
                    <div className="text-sm font-bold text-white">{plan.name}</div>
                    <div className="text-[11px] text-slate-400">{plan.audience}</div>
                  </div>
                  <div className="text-xl font-bold text-cyan-300 font-mono-num">{plan.price}</div>
                  <ul className="space-y-2 text-xs text-slate-300">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={active}
                  onClick={async () => {
                    await onSelectPlan(plan.id);
                    onClose();
                  }}
                  className={`w-full py-2 rounded-xl text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-emerald-600/20 text-emerald-300 border border-emerald-500/30 cursor-default'
                      : 'bg-blue-600 hover:bg-blue-500 text-white'
                  }`}
                >
                  {active ? 'Current Plan' : `Switch to ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
