import React from 'react';
import { RotateCcw, Sliders, X } from 'lucide-react';
import {
  DEFAULT_SETTINGS,
  type AppSettings,
  type PayloadFormat
} from '../types/control';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onChange: (next: AppSettings) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  settings,
  onChange
}) => {
  if (!open) return null;

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0b111a] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <Sliders className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold tracking-wide text-slate-100">
                CALIBRATION & SAFETY PARAMETERS
              </h2>
              <p className="text-xs text-slate-400">
                Tune AI confidence gates, stabilization, camera & BLE protocol
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onChange(DEFAULT_SETTINGS)}
              title="Reset to defaults"
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <button
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-4 text-sm">
          {/* AI Safety & Stabilization */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-3">
            <div className="font-mono-tech text-[11px] font-semibold tracking-widest text-cyan-400 uppercase">
              AI Thresholds & Stabilization
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Confidence Threshold</span>
                <span className="font-mono-tech font-bold text-cyan-300">
                  {Math.round(settings.confidenceThreshold * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={55}
                max={95}
                value={Math.round(settings.confidenceThreshold * 100)}
                onChange={(e) =>
                  update('confidenceThreshold', Number(e.target.value) / 100)
                }
                className="w-full accent-cyan-400"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Stabilization Dwell Frames</span>
                <span className="font-mono-tech font-bold text-cyan-300">
                  {settings.stabilizationFrames} frames
                </span>
              </div>
              <input
                type="range"
                min={2}
                max={12}
                value={settings.stabilizationFrames}
                onChange={(e) =>
                  update('stabilizationFrames', Number(e.target.value))
                }
                className="w-full accent-cyan-400"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Tracking-Lost Auto-Stop</span>
                <span className="font-mono-tech font-bold text-amber-300">
                  {settings.trackingLostTimeoutMs} ms
                </span>
              </div>
              <input
                type="range"
                min={150}
                max={900}
                step={50}
                value={settings.trackingLostTimeoutMs}
                onChange={(e) =>
                  update('trackingLostTimeoutMs', Number(e.target.value))
                }
                className="w-full accent-amber-400"
              />
            </div>

            <div>
              <div className="mb-1 flex justify-between text-xs">
                <span className="text-slate-300">Ambiguity Auto-Stop</span>
                <span className="font-mono-tech font-bold text-amber-300">
                  {settings.ambiguityTimeoutMs} ms
                </span>
              </div>
              <input
                type="range"
                min={100}
                max={700}
                step={50}
                value={settings.ambiguityTimeoutMs}
                onChange={(e) =>
                  update('ambiguityTimeoutMs', Number(e.target.value))
                }
                className="w-full accent-amber-400"
              />
            </div>
          </div>

          {/* Camera & Orientation */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
            <div className="font-mono-tech text-[11px] font-semibold tracking-widest text-emerald-400 uppercase">
              Camera & Coordinate Orientation
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-300">Mounted Camera</span>
              <div className="flex gap-1.5">
                {(['user', 'environment'] as const).map((facing) => (
                  <button
                    key={facing}
                    onClick={() =>
                      onChange({
                        ...settings,
                        cameraFacing: facing,
                        mirrorPreview: facing === 'user'
                      })
                    }
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      settings.cameraFacing === facing
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {facing === 'user' ? 'Front' : 'Rear'}
                  </button>
                ))}
              </div>
            </div>

            <label className="flex items-center justify-between text-xs text-slate-300">
              <span>Mirror Camera Preview</span>
              <input
                type="checkbox"
                checked={settings.mirrorPreview}
                onChange={(e) => update('mirrorPreview', e.target.checked)}
                className="h-4 w-4 accent-emerald-400"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-slate-300">
              <span>Invert Left / Right Steering</span>
              <input
                type="checkbox"
                checked={settings.invertHorizontalSteering}
                onChange={(e) =>
                  update('invertHorizontalSteering', e.target.checked)
                }
                className="h-4 w-4 accent-emerald-400"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-slate-300">
              <span>Require BLE Connection for Motion</span>
              <input
                type="checkbox"
                checked={settings.requireBleForMotion}
                onChange={(e) => update('requireBleForMotion', e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
            </label>
          </div>

          {/* ESP32 BLE Protocol */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-3.5 space-y-2.5">
            <div className="font-mono-tech text-[11px] font-semibold tracking-widest text-amber-400 uppercase">
              ESP32 BLE Payload & GATT UUIDs
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                Command Payload Format
              </label>
              <select
                value={settings.payloadFormat}
                onChange={(e) =>
                  update('payloadFormat', e.target.value as PayloadFormat)
                }
                className="font-mono-tech w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              >
                <option value="ascii">Compact ASCII (F, B, L, R, S)</option>
                <option value="ascii-newline">ASCII + Newline (F\n, S\n)</option>
                <option value="json">JSON Telemetry Packet</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                GATT Service UUID
              </label>
              <input
                type="text"
                value={settings.bleServiceUuid}
                onChange={(e) => update('bleServiceUuid', e.target.value)}
                className="font-mono-tech w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                TX Write Characteristic UUID
              </label>
              <input
                type="text"
                value={settings.bleTxCharacteristicUuid}
                onChange={(e) =>
                  update('bleTxCharacteristicUuid', e.target.value)
                }
                className="font-mono-tech w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-400">
                RX Notify Characteristic UUID
              </label>
              <input
                type="text"
                value={settings.bleRxCharacteristicUuid}
                onChange={(e) =>
                  update('bleRxCharacteristicUuid', e.target.value)
                }
                className="font-mono-tech w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
