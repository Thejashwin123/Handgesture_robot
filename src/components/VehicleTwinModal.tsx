import React from 'react';
import { Activity, Terminal, Trash2, Truck, X } from 'lucide-react';
import type { PacketLogEntry, VehicleCommand } from '../types/control';

interface VehicleTwinModalProps {
  open: boolean;
  onClose: () => void;
  activeCommand: VehicleCommand;
  eStopLatched: boolean;
  logs: PacketLogEntry[];
  onClearLogs: () => void;
}

export const VehicleTwinModal: React.FC<VehicleTwinModalProps> = ({
  open,
  onClose,
  activeCommand,
  eStopLatched,
  logs,
  onClearLogs
}) => {
  if (!open) return null;

  const wheelStatus = (() => {
    if (eStopLatched || activeCommand === 'STOP') {
      return { left: 'HOLD', right: 'HOLD', color: 'text-red-400' };
    }
    switch (activeCommand) {
      case 'FORWARD':
        return { left: '+FWD', right: '+FWD', color: 'text-emerald-400' };
      case 'BACKWARD':
        return { left: '-REV', right: '-REV', color: 'text-sky-400' };
      case 'LEFT':
        return { left: '-REV', right: '+FWD', color: 'text-amber-400' };
      case 'RIGHT':
        return { left: '+FWD', right: '-REV', color: 'text-amber-400' };
    }
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center">
      <div className="flex max-h-[88vh] w-full max-w-lg flex-col rounded-2xl border border-slate-700/80 bg-[#0b111a] p-5 shadow-2xl">
        <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-5 w-5 text-cyan-400" />
            <div>
              <h2 className="text-base font-semibold tracking-wide text-slate-100">
                TELEMETRY & PACKET STREAM
              </h2>
              <p className="text-xs text-slate-400">
                Live motor vector preview & BLE TX/RX packet monitor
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

        {/* Mini Differential-Drive AGV Truck Vector Card */}
        <div className="hud-grid-bg mb-3 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/90 p-3.5">
          <div className="text-center">
            <div className="font-mono-tech text-[10px] text-slate-400">LEFT DRIVE</div>
            <div className={`font-mono-tech text-sm font-bold ${wheelStatus.color}`}>
              {wheelStatus.left}
            </div>
          </div>

          <div className="flex flex-col items-center">
            <div
              className={`flex h-14 w-14 items-center justify-center rounded-2xl border-2 transition-transform duration-200 ${
                activeCommand === 'STOP' || eStopLatched
                  ? 'border-red-500/60 bg-red-500/10 text-red-400'
                  : 'border-emerald-400 bg-emerald-500/15 text-emerald-300'
              } ${
                activeCommand === 'LEFT'
                  ? '-rotate-12'
                  : activeCommand === 'RIGHT'
                    ? 'rotate-12'
                    : activeCommand === 'FORWARD'
                      ? '-translate-y-1'
                      : activeCommand === 'BACKWARD'
                        ? 'translate-y-1'
                        : ''
              }`}
            >
              <Truck className="h-7 w-7" />
            </div>
            <span className={`font-mono-tech mt-1 text-xs font-bold ${wheelStatus.color}`}>
              {eStopLatched ? 'E-STOP LATCHED' : activeCommand}
            </span>
          </div>

          <div className="text-center">
            <div className="font-mono-tech text-[10px] text-slate-400">RIGHT DRIVE</div>
            <div className={`font-mono-tech text-sm font-bold ${wheelStatus.color}`}>
              {wheelStatus.right}
            </div>
          </div>
        </div>

        {/* Packet Log Header */}
        <div className="mb-1.5 flex items-center justify-between">
          <div className="font-mono-tech flex items-center gap-1.5 text-[11px] text-slate-400 uppercase">
            <Activity className="h-3.5 w-3.5 text-cyan-400" />
            BLE Packet Stream ({logs.length})
          </div>
          <button
            onClick={onClearLogs}
            className="flex items-center gap-1 rounded px-2 py-0.5 text-[11px] text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        </div>

        {/* Packet Console */}
        <div className="font-mono-tech flex-1 overflow-y-auto rounded-xl border border-slate-800 bg-black/60 p-2.5 text-[11px] space-y-1 min-h-[180px]">
          {logs.length === 0 ? (
            <div className="py-10 text-center text-slate-600">
              No BLE packets transmitted yet.
            </div>
          ) : (
            logs.map((entry) => {
              const ts = new Date(entry.timestamp).toLocaleTimeString('en-US', {
                hour12: false,
                minute: '2-digit',
                second: '2-digit'
              });
              const badgeColor =
                entry.direction === 'TX'
                  ? entry.ok
                    ? 'text-emerald-400'
                    : 'text-red-400'
                  : entry.direction === 'RX'
                    ? 'text-cyan-400'
                    : 'text-amber-400';

              return (
                <div
                  key={entry.id}
                  className="flex items-start justify-between gap-2 border-b border-slate-900/90 pb-1"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-slate-600">{ts}</span>
                    <span className={`font-bold ${badgeColor}`}>{entry.direction}</span>
                    <span className="truncate text-slate-200">
                      {entry.payload}
                    </span>
                    {entry.note && (
                      <span className="truncate text-slate-500">({entry.note})</span>
                    )}
                  </div>
                  {entry.latencyMs !== undefined && (
                    <span className="shrink-0 text-slate-500">{entry.latencyMs}ms</span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
