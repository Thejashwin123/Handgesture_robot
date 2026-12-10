import React from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  OctagonX
} from 'lucide-react';
import { COMMAND_TO_CODE, type VehicleCommand } from '../types/control';

interface DirectionalHudProps {
  activeCommand: VehicleCommand;
  pendingCommand: VehicleCommand;
  stabilizationProgress: number;
  eStopLatched: boolean;
}

export const DirectionalHud: React.FC<DirectionalHudProps> = ({
  activeCommand,
  pendingCommand,
  stabilizationProgress,
  eStopLatched
}) => {
  const getNodeClass = (dir: VehicleCommand): string => {
    const isActive = activeCommand === dir;
    const isPending =
      !isActive && pendingCommand === dir && stabilizationProgress > 0;

    if (dir === 'STOP') {
      if (eStopLatched || isActive) {
        return 'border-red-500/80 bg-red-500/20 text-red-300 shadow-[0_0_18px_rgba(239,68,68,0.45)]';
      }
      return 'border-slate-700/70 bg-slate-900/80 text-slate-600';
    }

    if (isActive) {
      return 'border-emerald-400 bg-emerald-500/25 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.55)] scale-105';
    }

    if (isPending) {
      return 'border-sky-400/70 bg-sky-500/15 text-sky-300';
    }

    return 'border-slate-800 bg-slate-950/75 text-slate-600';
  };

  return (
    <div className="hud-panel chamfer-panel relative border border-cyan-500/25 px-3 py-2.5">
      {/* Header Row */}
      <div className="mb-2 flex items-center justify-between gap-3 border-b border-slate-800/90 pb-1">
        <span className="font-mono-tech text-[9px] tracking-[0.2em] text-cyan-400/80 uppercase">
          AGV VECTOR
        </span>
        <span
          className={`font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-bold ${
            eStopLatched || activeCommand === 'STOP'
              ? 'bg-red-500/20 text-red-300'
              : 'bg-emerald-500/20 text-emerald-300'
          }`}
        >
          {COMMAND_TO_CODE[activeCommand]}
        </span>
      </div>

      {/* Concentric Radar Crosshair */}
      <div className="relative flex h-[110px] w-[110px] items-center justify-center">
        <div className="pointer-events-none absolute inset-1 rounded-full border border-cyan-500/15" />
        <div className="pointer-events-none absolute inset-4 rounded-full border border-dashed border-slate-700/60" />

        {/* Crosshair Axes */}
        <div className="pointer-events-none absolute inset-y-2 left-1/2 w-px -translate-x-1/2 bg-slate-800/80" />
        <div className="pointer-events-none absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-slate-800/80" />

        {/* UP / FORWARD */}
        <div
          className={`absolute top-0 left-1/2 flex h-7 w-8 -translate-x-1/2 items-center justify-center rounded-md border transition-all duration-150 ${getNodeClass(
            'FORWARD'
          )}`}
          title="FORWARD (F)"
        >
          <ChevronUp className="h-4 w-4 stroke-[2.5]" />
        </div>

        {/* DOWN / BACKWARD */}
        <div
          className={`absolute bottom-0 left-1/2 flex h-7 w-8 -translate-x-1/2 items-center justify-center rounded-md border transition-all duration-150 ${getNodeClass(
            'BACKWARD'
          )}`}
          title="BACKWARD (B)"
        >
          <ChevronDown className="h-4 w-4 stroke-[2.5]" />
        </div>

        {/* LEFT */}
        <div
          className={`absolute top-1/2 left-0 flex h-8 w-7 -translate-y-1/2 items-center justify-center rounded-md border transition-all duration-150 ${getNodeClass(
            'LEFT'
          )}`}
          title="LEFT (L)"
        >
          <ChevronLeft className="h-4 w-4 stroke-[2.5]" />
        </div>

        {/* RIGHT */}
        <div
          className={`absolute top-1/2 right-0 flex h-8 w-7 -translate-y-1/2 items-center justify-center rounded-md border transition-all duration-150 ${getNodeClass(
            'RIGHT'
          )}`}
          title="RIGHT (R)"
        >
          <ChevronRight className="h-4 w-4 stroke-[2.5]" />
        </div>

        {/* CENTER STOP CORE */}
        <div
          className={`relative z-10 flex h-9 w-9 items-center justify-center rounded-full border transition-all duration-150 ${getNodeClass(
            'STOP'
          )}`}
          title="STOP (S)"
        >
          <OctagonX className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
};
