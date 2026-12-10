# AegisDrive // Real-Time Gesture-Controlled Industrial Vehicle App

A modern, low-latency mobile application for real-time on-device AI hand gesture recognition and wireless ESP32 Bluetooth (BLE GATT) vehicle control.

## Key Capabilities

- **100% Offline On-Device AI**: Bundles `@mediapipe/tasks-vision` WASM runtime (`public/wasm/`) and `hand_landmarker.task` (`public/models/`) locally with GPU WebGL delegate (automatic CPU XNNPACK fallback). No internet connection required at runtime.
- **Hybrid Static + Dynamic Gesture Recognition** (`src/ai/gestureEngine.ts`):
  - **Static**: `THUMBS_UP` / `POINT_UP` (`FORWARD`), `THUMBS_DOWN` / `POINT_DOWN` (`BACKWARD`), `POINT_LEFT` (`LEFT`), `POINT_RIGHT` (`RIGHT`), `OPEN_PALM` & `CLOSED_FIST` (`STOP`).
  - **Dynamic**: `WAVE` oscillation (`SAFETY STOP`) and directional sweeps (`SWIPE_LEFT`, `SWIPE_RIGHT`, `SWIPE_UP`, `SWIPE_DOWN`).
- **Safety-Critical Stabilization & Fail-Safes** (`src/ai/safetyStabilizer.ts`):
  - Configurable confidence threshold & multi-frame temporal stabilization lock before engaging motion (`F`, `B`, `L`, `R`).
  - Fast-path `STOP` transitions on Open Palm, Fist, or Wave.
  - Automatic fail-safe `STOP` on **tracking loss**, **ambiguous/diagonal gestures**, **app backgrounding**, **camera stream loss**, or **BLE disconnect**.
  - **Manual Latched Emergency Stop (E-STOP)** with hold-to-reset safeguard.
- **ESP32 BLE GATT Transport** (`src/services/bluetoothService.ts`):
  - Native mobile BLE via `@capacitor-community/bluetooth-le` (Android/iOS).
  - Browser BLE via Web Bluetooth API (`navigator.bluetooth`).
  - Built-in **Virtual ESP32 Loopback Twin** (`simulator` mode) for testing without physical hardware.
  - Default Nordic UART Service (NUS) UUIDs (configurable in Settings):
    - Service: `6e400001-b5a3-f393-e0a9-e50e24dcca9e`
    - TX Write (App → ESP32): `6e400002-b5a3-f393-e0a9-e50e24dcca9e`
    - RX Notify (ESP32 → App): `6e400003-b5a3-f393-e0a9-e50e24dcca9e`
  - Default compact ASCII commands: `F` (Forward), `B` (Backward), `L` (Left), `R` (Right), `S` (Stop).

## Quick Start

```bash
cd gesture-truck-app
npm install
npm test
npm run dev
```

Open the local URL on desktop Chrome or mobile Chrome (over HTTPS or `localhost` / ADB port forwarding) to test live camera hand tracking, HUD overlays, and BLE/Simulator telemetry immediately.

## Native Android Capacitor Build

To generate/sync the native Android project for APK compilation:

```bash
npm run build
npx cap add android
npx cap sync android
```

Ensure `android/app/src/main/AndroidManifest.xml` includes `CAMERA`, `BLUETOOTH_SCAN`, `BLUETOOTH_CONNECT`, and `ACCESS_FINE_LOCATION` permissions (required for Android BLE + Camera).
