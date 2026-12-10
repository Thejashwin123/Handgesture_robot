import React, { useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  Cpu,
  Loader2,
  Radio,
  RefreshCw,
  Signal,
  Unplug,
  X
} from 'lucide-react';
import type { BleSnapshot } from '../services/bluetoothService';
import type {
  AppSettings,
  BleDeviceInfo,
  BleTransportMode
} from '../types/control';

interface BleScannerModalProps {
  open: boolean;
  onClose: () => void;
  ble: BleSnapshot;
  settings: AppSettings;
  isNative: boolean;
  hasWebBluetooth: boolean;
  onSelectTransport: (mode: BleTransportMode) => void;
  onScan: (filterEsp32Only: boolean) => void;
  onConnect: (device: BleDeviceInfo) => void;
  onDisconnect: () => void;
}

export const BleScannerModal: React.FC<BleScannerModalProps> = ({
  open,
  onClose,
  ble,
  settings,
  isNative,
  hasWebBluetooth,
  onSelectTransport,
  onScan,
  onConnect,
  onDisconnect
}) => {
  const [filterEsp32Only, setFilterEsp32Only] = useState(true);
  if (!open) return null;

  const modes: Array<{
    id: BleTransportMode;
    label: string;
    sub: string;
    available: boolean;
  }> = [
    {
      id: 'capacitor',
      label: 'Native BLE',
      sub: 'Android / iOS Capacitor',
      available: isNative
    },
    {
      id: 'web-bluetooth',
      label: 'Web BLE',
      sub: 'Chrome GATT',
      available: !isNative && hasWebBluetooth
    },
    {
      id: 'simulator',
      label: 'Virtual ESP32',
      sub: 'Loopback Twin',
      available: true
    }
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-700/80 bg-[#0b111a] p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-500/40 bg-cyan-500/10 text-cyan-400">
              <Bluetooth className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-wide text-slate-100">
                ESP32 BLUETOOTH LINK
              </h2>
              <p className="font-mono-tech text-[11px] text-slate-400">
                BLE GATT • Service {settings.bleServiceUuid.slice(0, 8)}...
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

        {/* Transport Selector */}
        <div className="mb-4">
          <div className="font-mono-tech mb-1.5 text-[11px] tracking-widest text-slate-400 uppercase">
            Bluetooth Transport Layer
          </div>
          <div className="grid grid-cols-3 gap-2">
            {modes.map((m) => {
              const active = ble.transport === m.id;
              return (
                <button
                  key={m.id}
                  disabled={!m.available}
                  onClick={() => onSelectTransport(m.id)}
                  className={`rounded-xl border p-2.5 text-left transition ${
                    active
                      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
                      : m.available
                        ? 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                        : 'cursor-not-allowed border-slate-800/50 bg-slate-900/30 text-slate-600'
                  }`}
                >
                  <div className="text-xs font-semibold">{m.label}</div>
                  <div className="text-[10px] opacity-75">
                    {m.available ? m.sub : 'Unavailable'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Connection Banner */}
        {ble.status === 'connected' && ble.connectedDevice && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3">
            <div className="flex items-center gap-2.5">
              <BluetoothConnected className="h-5 w-5 text-emerald-400" />
              <div>
                <div className="text-sm font-semibold text-emerald-200">
                  {ble.connectedDevice.name}
                </div>
                <div className="font-mono-tech text-[11px] text-emerald-400/90">
                  {ble.connectedDevice.transport === 'simulator'
                    ? 'SIMULATOR MODE • '
                    : 'GATT CONNECTED • '}
                  TX {ble.packetsSent} pkts
                  {ble.lastLatencyMs !== null ? ` • ${ble.lastLatencyMs}ms` : ''}
                </div>
              </div>
            </div>
            <button
              onClick={onDisconnect}
              className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/25"
            >
              <Unplug className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>
        )}

        {ble.errorMessage && (
          <div className="mb-4 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {ble.errorMessage}
          </div>
        )}

        {ble.transport === 'web-bluetooth' && (
          <label className="mb-3 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-xs text-slate-300">
            <span>Hide Unknown Devices (ESP32 / AGV only)</span>
            <input
              type="checkbox"
              checked={filterEsp32Only}
              onChange={(e) => setFilterEsp32Only(e.target.checked)}
              className="h-4 w-4 accent-cyan-400"
            />
          </label>
        )}

        {/* Scan Action */}
        <button
          onClick={() => onScan(filterEsp32Only)}
          disabled={ble.status === 'scanning' || ble.status === 'connecting'}
          className="mb-4 flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
        >
          {ble.status === 'scanning' ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Scanning for ESP32 Peripherals...
            </>
          ) : (
            <>
              <RefreshCw className="h-4 w-4" />
              {ble.transport === 'web-bluetooth'
                ? 'Select & Pair ESP32 (Web Bluetooth)'
                : ble.transport === 'simulator'
                  ? 'Discover Virtual ESP32 Twin'
                  : 'Scan Nearby ESP32 Devices'}
            </>
          )}
        </button>

        {/* Device List */}
        <div className="space-y-2">
          <div className="font-mono-tech text-[11px] tracking-widest text-slate-400 uppercase">
            Discovered Devices ({ble.discoveredDevices.length})
          </div>

          {ble.discoveredDevices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
              <Radio className="mx-auto mb-1.5 h-5 w-5 opacity-60" />
              Tap scan above to locate your ESP32 BLE peripheral
            </div>
          ) : (
            ble.discoveredDevices.map((dev) => {
              const isThisConnected = ble.connectedDevice?.id === dev.id;
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900/75 p-3"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Cpu className="h-5 w-5 shrink-0 text-cyan-400" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-100">
                        {dev.name}
                      </div>
                      <div className="font-mono-tech flex items-center gap-2 text-[11px] text-slate-400">
                        <span className="truncate">{dev.id}</span>
                        {dev.rssi !== undefined && (
                          <span className="flex items-center gap-0.5 text-emerald-400">
                            <Signal className="h-3 w-3" />
                            {dev.rssi} dBm
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <button
                    disabled={isThisConnected || ble.status === 'connecting'}
                    onClick={() => onConnect(dev)}
                    className={`ml-2 shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                      isThisConnected
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-slate-800 text-cyan-300 hover:bg-cyan-500 hover:text-slate-950'
                    }`}
                  >
                    {isThisConnected ? 'Linked' : 'Connect'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
