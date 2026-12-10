export type VehicleCommand = 'FORWARD' | 'BACKWARD' | 'LEFT' | 'RIGHT' | 'STOP';

export type CommandCode = 'F' | 'B' | 'L' | 'R' | 'S';

export const COMMAND_TO_CODE: Record<VehicleCommand, CommandCode> = {
  FORWARD: 'F',
  BACKWARD: 'B',
  LEFT: 'L',
  RIGHT: 'R',
  STOP: 'S'
};

export type GestureKind = 'STATIC' | 'DYNAMIC' | 'NONE';

export type GestureId =
  | 'OPEN_PALM'
  | 'CLOSED_FIST'
  | 'POINT_UP'
  | 'POINT_DOWN'
  | 'POINT_LEFT'
  | 'POINT_RIGHT'
  | 'THUMBS_UP'
  | 'THUMBS_DOWN'
  | 'WAVE'
  | 'SWIPE_LEFT'
  | 'SWIPE_RIGHT'
  | 'SWIPE_UP'
  | 'SWIPE_DOWN'
  | 'AMBIGUOUS'
  | 'NO_HAND';

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface HandDetectionResult {
  landmarks: NormalizedLandmark[];
  handedness: 'Left' | 'Right' | 'Unknown';
  score: number;
  timestampMs: number;
}

export interface GestureClassification {
  gesture: GestureId;
  label: string;
  kind: GestureKind;
  command: VehicleCommand;
  confidence: number;
  secondBestConfidence: number;
  isAmbiguous: boolean;
  reason: string;
  pointerVector?: { dx: number; dy: number };
  velocityVector?: { vx: number; vy: number };
}

export type SafetyReason =
  | 'NOMINAL'
  | 'GESTURE_STOP'
  | 'STABILIZING'
  | 'LOW_CONFIDENCE'
  | 'AMBIGUOUS_GESTURE'
  | 'TRACKING_LOST'
  | 'BLE_DISCONNECTED'
  | 'BLE_WRITE_ERROR'
  | 'MANUAL_ESTOP';

export interface StabilizerState {
  activeCommand: VehicleCommand;
  pendingCommand: VehicleCommand;
  stabilizationProgress: number; // 0 to 1
  consecutiveFrames: number;
  requiredFrames: number;
  eStopLatched: boolean;
  safetyReason: SafetyReason;
  lastValidHandMs: number;
  statusMessage: string;
}

export type BleTransportMode = 'capacitor' | 'web-bluetooth' | 'simulator';

export type BleConnectionStatus =
  | 'disconnected'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'error';

export interface BleDeviceInfo {
  id: string;
  name: string;
  rssi?: number;
  transport: BleTransportMode;
}

export type PayloadFormat = 'ascii' | 'ascii-newline' | 'json';

export interface PacketLogEntry {
  id: number;
  timestamp: number;
  direction: 'TX' | 'RX' | 'SYS';
  payload: string;
  command?: VehicleCommand;
  latencyMs?: number;
  ok: boolean;
  note?: string;
}

export interface AppSettings {
  confidenceThreshold: number; // 0.55 - 0.95
  stabilizationFrames: number; // 2 - 12
  trackingLostTimeoutMs: number; // 150 - 1000
  ambiguityTimeoutMs: number; // 150 - 800
  heartbeatIntervalMs: number; // 100 - 1000
  cameraFacing: 'user' | 'environment';
  mirrorPreview: boolean;
  invertHorizontalSteering: boolean;
  payloadFormat: PayloadFormat;
  bleServiceUuid: string;
  bleTxCharacteristicUuid: string; // App -> ESP32 RX characteristic
  bleRxCharacteristicUuid: string; // ESP32 TX -> App notify characteristic
  requireBleForMotion: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  confidenceThreshold: 0.74,
  stabilizationFrames: 5,
  trackingLostTimeoutMs: 350,
  ambiguityTimeoutMs: 250,
  heartbeatIntervalMs: 200,
  cameraFacing: 'user',
  mirrorPreview: true,
  invertHorizontalSteering: false,
  payloadFormat: 'ascii',
  // Nordic UART Service (NUS) standard UUIDs widely used on ESP32 BLE UART examples
  bleServiceUuid: '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
  bleTxCharacteristicUuid: '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
  bleRxCharacteristicUuid: '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
  requireBleForMotion: false
};
