import { Capacitor } from '@capacitor/core';
import { BleClient, type ScanResult } from '@capacitor-community/bluetooth-le';
import type {
  AppSettings,
  BleConnectionStatus,
  BleDeviceInfo,
  BleTransportMode,
  PacketLogEntry,
  VehicleCommand
} from '../types/control';
import { formatCommandPayload } from '../utils/payloadFormatter';

export interface BleSnapshot {
  status: BleConnectionStatus;
  transport: BleTransportMode;
  connectedDevice: BleDeviceInfo | null;
  discoveredDevices: BleDeviceInfo[];
  lastLatencyMs: number | null;
  packetsSent: number;
  packetsFailed: number;
  errorMessage: string | null;
}

type SnapshotListener = (snapshot: BleSnapshot) => void;
type LogListener = (entry: PacketLogEntry) => void;
type DisconnectListener = (reason: string) => void;

interface WebBluetoothDeviceLike {
  id: string;
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<WebBluetoothServerLike>;
    disconnect: () => void;
  };
  addEventListener: (event: string, cb: () => void) => void;
}

interface WebBluetoothServerLike {
  getPrimaryService: (uuid: string) => Promise<{
    getCharacteristic: (uuid: string) => Promise<WebBluetoothCharacteristicLike>;
  }>;
}

interface WebBluetoothCharacteristicLike {
  properties: {
    writeWithoutResponse: boolean;
    write: boolean;
    notify: boolean;
  };
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
  startNotifications: () => Promise<void>;
  addEventListener: (
    event: string,
    cb: (ev: { target: { value?: DataView } }) => void
  ) => void;
}

export class Esp32BluetoothService {
  private snapshot: BleSnapshot;
  private snapshotListeners = new Set<SnapshotListener>();
  private logListeners = new Set<LogListener>();
  private disconnectListeners = new Set<DisconnectListener>();
  private logCounter = 1;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();

  // Native / Web handles
  private bleInitialized = false;
  private webDevice: WebBluetoothDeviceLike | null = null;
  private webTxChar: WebBluetoothCharacteristicLike | null = null;
  private activeServiceUuid = '';
  private activeTxCharUuid = '';

  // Write serialization to prevent GATT busy errors and eliminate command lag
  private writeInFlight = false;
  private queuedWrite: {
    command: VehicleCommand;
    payload: string;
    isStop: boolean;
  } | null = null;

  constructor() {
    const defaultTransport: BleTransportMode = Capacitor.isNativePlatform()
      ? 'capacitor'
      : this.hasWebBluetooth()
        ? 'web-bluetooth'
        : 'simulator';

    this.snapshot = {
      status: 'disconnected',
      transport: defaultTransport,
      connectedDevice: null,
      discoveredDevices: [],
      lastLatencyMs: null,
      packetsSent: 0,
      packetsFailed: 0,
      errorMessage: null
    };
  }

  public hasWebBluetooth(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      'bluetooth' in navigator &&
      typeof (navigator as unknown as { bluetooth?: unknown }).bluetooth === 'object'
    );
  }

  public isNativePlatform(): boolean {
    return Capacitor.isNativePlatform();
  }

  public getSnapshot(): BleSnapshot {
    return {
      ...this.snapshot,
      discoveredDevices: [...this.snapshot.discoveredDevices]
    };
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.snapshotListeners.add(listener);
    listener(this.getSnapshot());
    return () => this.snapshotListeners.delete(listener);
  }

  public subscribeLogs(listener: LogListener): () => void {
    this.logListeners.add(listener);
    return () => this.logListeners.delete(listener);
  }

  public onUnexpectedDisconnect(listener: DisconnectListener): () => void {
    this.disconnectListeners.add(listener);
    return () => this.disconnectListeners.delete(listener);
  }

  public setTransportMode(mode: BleTransportMode): void {
    if (this.snapshot.status === 'connected') {
      void this.disconnect();
    }
    this.updateSnapshot({
      transport: mode,
      status: 'disconnected',
      errorMessage: null,
      discoveredDevices: []
    });
  }

  public async scanForDevices(
    settings: AppSettings,
    filterEsp32Only = true
  ): Promise<BleDeviceInfo[]> {
    const mode = this.snapshot.transport;
    this.updateSnapshot({
      status: 'scanning',
      errorMessage: null,
      discoveredDevices: []
    });

    if (mode === 'simulator') {
      await this.delay(300);
      const simDevices: BleDeviceInfo[] = [
        {
          id: 'SIM-ESP32-AGV-01',
          name: 'ESP32-AGV-TRUCK (Virtual Twin)',
          rssi: -46,
          transport: 'simulator'
        }
      ];
      this.updateSnapshot({
        status: 'disconnected',
        discoveredDevices: simDevices
      });
      this.emitLog('SYS', 'SIM_SCAN', true, 'Virtual ESP32 simulator ready');
      return simDevices;
    }

    if (mode === 'capacitor') {
      try {
        await this.ensureCapacitorBleInit();
        const found = new Map<string, BleDeviceInfo>();

        await BleClient.requestLEScan(
          { allowDuplicates: false },
          (result: ScanResult) => {
            const devId = result.device.deviceId;
            const name = result.device.name || result.localName || 'Unnamed BLE';
            found.set(devId, {
              id: devId,
              name,
              rssi: result.rssi,
              transport: 'capacitor'
            });
            this.updateSnapshot({
              discoveredDevices: Array.from(found.values()).sort(
                (a, b) => (b.rssi ?? -99) - (a.rssi ?? -99)
              )
            });
          }
        );

        await this.delay(4500);
        await BleClient.stopLEScan();
        const list = Array.from(found.values());
        this.updateSnapshot({ status: 'disconnected', discoveredDevices: list });
        this.emitLog('SYS', `SCAN(${list.length})`, true, `Found ${list.length} BLE devices`);
        return list;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Native BLE scan failed';
        this.updateSnapshot({ status: 'error', errorMessage: msg });
        this.emitLog('SYS', 'SCAN_ERR', false, msg);
        return [];
      }
    }

    // Web Bluetooth opens OS chooser directly during requestDevice()
    try {
      const bt = (
        navigator as unknown as {
          bluetooth: {
            requestDevice: (opts: unknown) => Promise<WebBluetoothDeviceLike>;
          };
        }
      ).bluetooth;

      const svcUuid = settings.bleServiceUuid.toLowerCase();
      const requestOpts = filterEsp32Only
        ? {
            filters: [{ services: [svcUuid] }, { namePrefix: 'ESP32' }],
            optionalServices: [svcUuid]
          }
        : {
            acceptAllDevices: true,
            optionalServices: [svcUuid]
          };

      const device = await bt.requestDevice(requestOpts);

      const info: BleDeviceInfo = {
        id: device.id,
        name: device.name || 'ESP32 BLE Device',
        transport: 'web-bluetooth'
      };
      this.webDevice = device;
      this.updateSnapshot({
        status: 'disconnected',
        discoveredDevices: [info]
      });
      await this.connect(info, settings);
      return [info];
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Web Bluetooth device selection cancelled';
      this.updateSnapshot({ status: 'disconnected', errorMessage: msg });
      this.emitLog('SYS', 'WEB_BT', false, msg);
      return [];
    }
  }

  public async connect(device: BleDeviceInfo, settings: AppSettings): Promise<boolean> {
    this.activeServiceUuid = settings.bleServiceUuid.toLowerCase();
    this.activeTxCharUuid = settings.bleTxCharacteristicUuid.toLowerCase();
    const rxCharUuid = settings.bleRxCharacteristicUuid.toLowerCase();

    this.updateSnapshot({
      status: 'connecting',
      errorMessage: null
    });

    if (device.transport === 'simulator') {
      await this.delay(220);
      this.updateSnapshot({
        status: 'connected',
        transport: 'simulator',
        connectedDevice: device,
        lastLatencyMs: 8
      });
      this.emitLog('SYS', 'CONNECT_SIM', true, `Connected to ${device.name}`);
      return true;
    }

    if (device.transport === 'capacitor') {
      try {
        await this.ensureCapacitorBleInit();
        await BleClient.connect(device.id, (disconnectedId) => {
          this.handleUnexpectedDrop(`Capacitor BLE disconnected (${disconnectedId})`);
        });

        try {
          await BleClient.startNotifications(
            device.id,
            this.activeServiceUuid,
            rxCharUuid,
            (value) => {
              const text = this.decoder.decode(value.buffer).trim();
              if (text) {
                this.emitLog('RX', text, true, 'ESP32 telemetry');
              }
            }
          );
        } catch {
          // RX notifications are optional if ESP32 only exposes write characteristic
        }

        this.updateSnapshot({
          status: 'connected',
          transport: 'capacitor',
          connectedDevice: device
        });
        this.emitLog('SYS', 'BLE_LINK_UP', true, `Connected to ${device.name}`);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Capacitor BLE connection failed';
        this.updateSnapshot({ status: 'error', errorMessage: msg });
        this.emitLog('SYS', 'CONN_ERR', false, msg);
        return false;
      }
    }

    // Web Bluetooth GATT connection
    try {
      if (!this.webDevice || this.webDevice.id !== device.id || !this.webDevice.gatt) {
        throw new Error('No Web Bluetooth device handle — re-select device');
      }

      this.webDevice.addEventListener('gattserverdisconnected', () => {
        this.handleUnexpectedDrop('ESP32 GATT server disconnected');
      });

      const server = await this.webDevice.gatt.connect();
      const service = await server.getPrimaryService(this.activeServiceUuid);
      this.webTxChar = await service.getCharacteristic(this.activeTxCharUuid);

      try {
        const rxChar = await service.getCharacteristic(rxCharUuid);
        if (rxChar.properties.notify) {
          await rxChar.startNotifications();
          rxChar.addEventListener('characteristicvaluechanged', (ev) => {
            const view = ev.target.value;
            if (view) {
              const text = this.decoder.decode(view.buffer).trim();
              if (text) this.emitLog('RX', text, true, 'ESP32 notify');
            }
          });
        }
      } catch {
        // Optional RX notify characteristic
      }

      this.updateSnapshot({
        status: 'connected',
        transport: 'web-bluetooth',
        connectedDevice: device
      });
      this.emitLog('SYS', 'WEB_BLE_UP', true, `Connected to ${device.name}`);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Web Bluetooth GATT error';
      this.updateSnapshot({ status: 'error', errorMessage: msg });
      this.emitLog('SYS', 'GATT_ERR', false, msg);
      return false;
    }
  }

  public async disconnect(): Promise<void> {
    const current = this.snapshot.connectedDevice;
    this.queuedWrite = null;

    if (current?.transport === 'capacitor') {
      try {
        await BleClient.disconnect(current.id);
      } catch {
        // Ignore already disconnected
      }
    } else if (current?.transport === 'web-bluetooth') {
      try {
        this.webDevice?.gatt?.disconnect();
      } catch {
        // Ignore
      }
      this.webTxChar = null;
    }

    this.updateSnapshot({
      status: 'disconnected',
      connectedDevice: null,
      errorMessage: null
    });
    this.emitLog('SYS', 'DISCONNECT', true, 'Link closed by operator');
  }

  public async sendCommand(
    command: VehicleCommand,
    settings: AppSettings,
    confidence: number
  ): Promise<boolean> {
    if (this.snapshot.status !== 'connected' || !this.snapshot.connectedDevice) {
      return false;
    }

    const payload = formatCommandPayload(
      command,
      settings.payloadFormat,
      confidence
    );
    const isStop = command === 'STOP';

    if (this.writeInFlight) {
      // Never overwrite a queued STOP with a motion command; otherwise keep freshest command
      if (!this.queuedWrite || !this.queuedWrite.isStop || isStop) {
        this.queuedWrite = { command, payload, isStop };
      }
      return true;
    }

    return this.executeWrite(command, payload);
  }

  private async executeWrite(
    command: VehicleCommand,
    payload: string
  ): Promise<boolean> {
    const device = this.snapshot.connectedDevice;
    if (!device || this.snapshot.status !== 'connected') {
      return false;
    }

    this.writeInFlight = true;
    const t0 = performance.now();

    try {
      if (device.transport === 'simulator') {
        await this.delay(6 + Math.random() * 6);
        const latencyMs = Math.round(performance.now() - t0);
        this.updateSnapshot({
          lastLatencyMs: latencyMs,
          packetsSent: this.snapshot.packetsSent + 1
        });
        this.emitLog('TX', payload.trim(), true, undefined, command, latencyMs);
        return true;
      }

      const bytes = this.encoder.encode(payload);
      const dataView = new DataView(bytes.buffer);

      if (device.transport === 'capacitor') {
        try {
          await BleClient.writeWithoutResponse(
            device.id,
            this.activeServiceUuid,
            this.activeTxCharUuid,
            dataView
          );
        } catch {
          await BleClient.write(
            device.id,
            this.activeServiceUuid,
            this.activeTxCharUuid,
            dataView
          );
        }
      } else if (device.transport === 'web-bluetooth') {
        if (!this.webTxChar) {
          throw new Error('GATT TX characteristic unavailable');
        }
        if (
          this.webTxChar.properties.writeWithoutResponse &&
          this.webTxChar.writeValueWithoutResponse
        ) {
          await this.webTxChar.writeValueWithoutResponse(bytes);
        } else if (this.webTxChar.writeValueWithResponse) {
          await this.webTxChar.writeValueWithResponse(bytes);
        } else if (this.webTxChar.writeValue) {
          await this.webTxChar.writeValue(bytes);
        } else {
          throw new Error('TX characteristic is not writable');
        }
      }

      const latencyMs = Math.round(performance.now() - t0);
      this.updateSnapshot({
        lastLatencyMs: latencyMs,
        packetsSent: this.snapshot.packetsSent + 1
      });
      this.emitLog('TX', payload.trim(), true, undefined, command, latencyMs);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'BLE write failure';
      this.updateSnapshot({
        packetsFailed: this.snapshot.packetsFailed + 1,
        errorMessage: msg
      });
      this.emitLog('TX', payload.trim(), false, msg, command);
      this.handleUnexpectedDrop(`Write failed: ${msg}`);
      return false;
    } finally {
      this.writeInFlight = false;
      if (this.queuedWrite && this.snapshot.status === 'connected') {
        const next = this.queuedWrite;
        this.queuedWrite = null;
        void this.executeWrite(next.command, next.payload);
      }
    }
  }

  private handleUnexpectedDrop(reason: string): void {
    if (this.snapshot.status === 'disconnected') return;
    this.queuedWrite = null;
    this.webTxChar = null;
    this.updateSnapshot({
      status: 'disconnected',
      connectedDevice: null,
      errorMessage: reason
    });
    this.emitLog('SYS', 'LINK_LOST', false, reason);
    for (const cb of this.disconnectListeners) {
      cb(reason);
    }
  }

  private async ensureCapacitorBleInit(): Promise<void> {
    if (this.bleInitialized) return;
    await BleClient.initialize({ androidNeverForLocation: true });
    this.bleInitialized = true;
  }

  private emitLog(
    direction: 'TX' | 'RX' | 'SYS',
    payload: string,
    ok: boolean,
    note?: string,
    command?: VehicleCommand,
    latencyMs?: number
  ): void {
    const entry: PacketLogEntry = {
      id: this.logCounter++,
      timestamp: Date.now(),
      direction,
      payload,
      command,
      latencyMs,
      ok,
      note
    };
    for (const cb of this.logListeners) {
      cb(entry);
    }
  }

  private updateSnapshot(partial: Partial<BleSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    const snap = this.getSnapshot();
    for (const cb of this.snapshotListeners) {
      cb(snap);
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}

export const bluetoothService = new Esp32BluetoothService();
