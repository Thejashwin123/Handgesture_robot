import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Hand,
  OctagonX,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Waves,
  X
} from 'lucide-react';

interface GestureGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const STATIC_GESTURES = [
  {
    icon: ThumbsUp,
    name: 'Thumbs Up / Point Up',
    cmd: 'FORWARD (F)',
    desc: 'Raise thumb up or point index finger straight up',
    color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
  },
  {
    icon: ThumbsDown,
    name: 'Thumbs Down / Point Down',
    cmd: 'BACKWARD (B)',
    desc: 'Point thumb down or index finger straight down',
    color: 'text-sky-400 border-sky-500/30 bg-sky-500/10'
  },
  {
    icon: ArrowLeft,
    name: 'Point Left',
    cmd: 'LEFT (L)',
    desc: 'Extend index finger horizontally toward left',
    color: 'text-amber-400 border-amber-500/30 bg-amber-500/10'
  },
  {
    icon: ArrowRight,
    name: 'Point Right',
    cmd: 'RIGHT (R)',
    desc: 'Extend index finger horizontally toward right',
    color: 'text-amber-400 border-amber-500/30 bg-amber-500/10'
  },
  {
    icon: Hand,
    name: 'Open Palm / Closed Fist',
    cmd: 'STOP (S)',
    desc: 'Show all 5 fingers open or clench fist for immediate brake',
    color: 'text-red-400 border-red-500/30 bg-red-500/10'
  }
];

const DYNAMIC_GESTURES = [
  {
    icon: Waves,
    name: 'Hand Wave (Left-Right)',
    cmd: 'SAFETY STOP (S)',
    desc: 'Oscillate open hand side-to-side (>= 2 reversals) for instant halt',
    color: 'text-red-400 border-red-500/30 bg-red-500/10'
  },
  {
    icon: ArrowUp,
    name: 'Swipe Up / Down',
    cmd: 'FORWARD / BACKWARD',
    desc: 'Crisp vertical sweep of open/pointing hand',
    color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
  },
  {
    icon: ArrowDown,
    name: 'Swipe Left / Right',
    cmd: 'LEFT / RIGHT',
    desc: 'Crisp horizontal sweep in the desired steer direction',
    color: 'text-amber-400 border-amber-500/30 bg-amber-500/10'
  }
];

export const GestureGuideModal: React.FC<GestureGuideModalProps> = ({
  open,
  onClose
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0b111a] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-semibold tracking-wide text-slate-100">
                OPERATOR GESTURE VOCABULARY
              </h2>
              <p className="text-xs text-slate-400">
                Hold steady to lock • Ambiguous or lost tracking auto-stops
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="font-mono-tech mb-2 text-[11px] font-semibold tracking-widest text-cyan-400 uppercase">
              Static Hand Postures
            </h3>
            <div className="space-y-2">
              {STATIC_GESTURES.map((g) => {
                const Icon = g.icon;
                return (
                  <div
                    key={g.name}
                    className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${g.color}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-100">
                          {g.name}
                        </span>
                        <span className="font-mono-tech rounded bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                          {g.cmd}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{g.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="font-mono-tech mb-2 text-[11px] font-semibold tracking-widest text-amber-400 uppercase">
              Dynamic Motion Gestures
            </h3>
            <div className="space-y-2">
              {DYNAMIC_GESTURES.map((g) => {
                const Icon = g.icon;
                return (
                  <div
                    key={g.name}
                    className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border ${g.color}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium text-slate-100">
                          {g.name}
                        </span>
                        <span className="font-mono-tech rounded bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-200">
                          {g.cmd}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">{g.desc}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
            <OctagonX className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <span>
              <strong>Fail-Safe Interlocks:</strong> Diagonal pointing (~45°), confidence
              below threshold, hand leaving frame, or Bluetooth disconnect automatically
              issues <code className="font-mono-tech font-bold">STOP (S)</code>.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
