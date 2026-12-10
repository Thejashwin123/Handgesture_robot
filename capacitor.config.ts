import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.aegisdrive.gesturetruck',
  appName: 'AegisDrive Gesture HUD',
  webDir: 'dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    BluetoothLe: {
      displayStrings: {
        scanning: 'Scanning for ESP32 Vehicle...',
        cancel: 'Cancel',
        availableDevices: 'Available ESP32 Devices',
        noDeviceFound: 'No ESP32 BLE devices found'
      }
    }
  }
};

export default config;
