import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  BookOpen,
  Camera,
  FlipHorizontal2,
  OctagonX,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Terminal,
  WifiOff
} from 'lucide-react';
import { GestureRecognitionEngine } from './ai/gestureEngine';
import { OfflineHandTracker, type TrackerInitStatus } from './ai/handTracker';
import { SafetyStabilizer } from './ai/safetyStabilizer';
import { BleScannerModal } from './components/BleScannerModal';
import { DirectionalHud } from './components/DirectionalHud';
import { GestureGuideModal } from './components/GestureGuideModal';
import { SettingsModal } from './components/SettingsModal';
import { VehicleTwinModal } from './components/VehicleTwinModal';
import { bluetoothService, type BleSnapshot } from './services/bluetoothService';
import { CameraService, type CameraStatus } from './services/cameraService';
import {
  COMMAND_TO_CODE,
  DEFAULT_SETTINGS,
  type AppSettings,
  type GestureClassification,
  type PacketLogEntry,
  type StabilizerState,
  type VehicleCommand
} from './types/control';
import { renderHandHudOverlay } from './utils/handCanvasRenderer';

const SETTINGS_STORAGE_KEY = 'aegisdrive_settings_v1';

function loadSavedSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const INITIAL_CLASSIFICATION: GestureClassification = {
  gesture: 'NO_HAND',
  label: 'NO HAND',
  kind: 'NONE',
  command: 'STOP',
  confidence: 0,
  secondBestConfidence: 0,
  isAmbiguous: false,
  reason: 'Awaiting hand in camera view'
};

const LED_SEGMENTS = 12;

export function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSavedSettings);
  const settingsRef = useRef<AppSettings>(settings);

  const [trackerStatus, setTrackerStatus] = useState<TrackerInitStatus>({
    ready: false,
    delegate: 'GPU'
  });
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>({
    active: false,
    facingMode: settings.cameraFacing,
    width: 0,
    height: 0,
    label: 'Initializing...'
  });

  const [ble, setBle] = useState<BleSnapshot>(() => bluetoothService.getSnapshot());
  const bleRef = useRef<BleSnapshot>(ble);

  const [classification, setClassification] = useState<GestureClassification>(
    INITIAL_CLASSIFICATION
  );
  const [stabilizerState, setStabilizerState] = useState<StabilizerState>(() =>
    new SafetyStabilizer(settings.stabilizationFrames).getState()
  );

  const [fps, setFps] = useState<number>(0);
  const [inferenceMs, setInferenceMs] = useState<number>(0);
  const [logs, setLogs] = useState<PacketLogEntry[]>([]);

  const [showBleModal, setShowBleModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [showTwinModal, setShowTwinModal] = useState(false);

  const [resetHoldProgress, setResetHoldProgress] = useState(0);
  const resetTimerRef = useRef<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const trackerRef = useRef<OfflineHandTracker | null>(null);
  const cameraServiceRef = useRef<CameraService | null>(null);
  const gestureEngineRef = useRef<GestureRecognitionEngine>(
    new GestureRecognitionEngine()
  );
  const stabilizerRef = useRef<SafetyStabilizer>(
    new SafetyStabilizer(settings.stabilizationFrames)
  );

  const lastTransmittedCmdRef = useRef<VehicleCommand>('STOP');
  const lastTxTimeRef = useRef<number>(0);

  useEffect(() => {
    settingsRef.current = settings;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  useEffect(() => {
    const unsubSnap = bluetoothService.subscribe((snap) => {
      bleRef.current = snap;
      setBle(snap);
    });

    const unsubLogs = bluetoothService.subscribeLogs((entry) => {
      setLogs((prev) => [entry, ...prev].slice(0, 120));
    });

    const unsubDisconnect = bluetoothService.onUnexpectedDisconnect((reason) => {
      const next = stabilizerRef.current.notifyConnectivityFailure(reason);
      setStabilizerState(next);
      lastTransmittedCmdRef.current = 'STOP';
    });

    return () => {
      unsubSnap();
      unsubLogs();
      unsubDisconnect();
    };
  }, []);

  useEffect(() => {
    const tracker = new OfflineHandTracker();
    trackerRef.current = tracker;
    let mounted = true;

    tracker.init().then((status) => {
      if (mounted) {
        setTrackerStatus(status);
      }
    });

    return () => {
      mounted = false;
      tracker.dispose();
    };
  }, []);

  const startCamera = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    if (!cameraServiceRef.current) {
      cameraServiceRef.current = new CameraService();
    }

    const status = await cameraServiceRef.current.start(video, {
      facingMode: settingsRef.current.cameraFacing,
      width: 640,
      height: 480,
      onStreamLost: () => {
        const next = stabilizerRef.current.notifyConnectivityFailure(
          'Camera feed lost — fail-safe STOP'
        );
        setStabilizerState(next);
        void bluetoothService.sendCommand('STOP', settingsRef.current, 1);
      }
    });
    setCameraStatus(status);
  }, []);

  useEffect(() => {
    void startCamera();
    return () => {
      cameraServiceRef.current?.stop(videoRef.current);
    };
  }, [settings.cameraFacing, startCamera]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        const next = stabilizerRef.current.notifyConnectivityFailure(
          'App backgrounded — fail-safe STOP engaged'
        );
        setStabilizerState(next);
        lastTransmittedCmdRef.current = 'STOP';
        void bluetoothService.sendCommand('STOP', settingsRef.current, 1);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    };

    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let rafId = 0;
    let lastVideoTime = -1;
    let lastFrameTs = performance.now();
    let lastUiUpdateTs = 0;
    let fpsEma = 0;
    let latencyEma = 0;

    const tick = () => {
      rafId = requestAnimationFrame(tick);

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const tracker = trackerRef.current;
      if (!video || !canvas || !tracker) return;

      const nowPerf = performance.now();
      const nowEpoch = Date.now();
      const curSettings = settingsRef.current;
      const isBleConnected = bleRef.current.status === 'connected';

      let primaryLandmarks = null;
      let nextClassification = INITIAL_CLASSIFICATION;

      if (trackerStatus.ready && video.readyState >= 2) {
        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;

          const dt = Math.max(1, nowPerf - lastFrameTs);
          lastFrameTs = nowPerf;
          const instantFps = 1000 / dt;
          fpsEma = fpsEma === 0 ? instantFps : fpsEma * 0.85 + instantFps * 0.15;

          const { hands, inferenceMs: infMs } = tracker.detectVideoFrame(
            video,
            nowPerf
          );
          latencyEma =
            latencyEma === 0 ? infMs : latencyEma * 0.82 + infMs * 0.18;

          const primary = hands[0];
          primaryLandmarks = primary ? primary.landmarks : null;

          nextClassification = gestureEngineRef.current.classify(
            primaryLandmarks,
            primary?.score ?? 0,
            nowEpoch,
            {
              mirrorX: curSettings.mirrorPreview,
              invertHorizontalSteering: curSettings.invertHorizontalSteering
            }
          );

          const nextStab = stabilizerRef.current.update(
            nextClassification,
            nowEpoch,
            curSettings,
            isBleConnected
          );

          const ctx = canvas.getContext('2d');
          if (ctx) {
            renderHandHudOverlay(
              ctx,
              canvas.width,
              canvas.height,
              video.videoWidth,
              video.videoHeight,
              primaryLandmarks,
              curSettings.mirrorPreview,
              nextStab,
              nextClassification
            );
          }

          const cmd = nextStab.activeCommand;
          const cmdChanged = cmd !== lastTransmittedCmdRef.current;
          const heartbeatDue =
            nowEpoch - lastTxTimeRef.current >= curSettings.heartbeatIntervalMs;

          if (isBleConnected && (cmdChanged || heartbeatDue)) {
            lastTransmittedCmdRef.current = cmd;
            lastTxTimeRef.current = nowEpoch;
            void bluetoothService.sendCommand(
              cmd,
              curSettings,
              nextClassification.confidence
            );
          }

          if (nowPerf - lastUiUpdateTs >= 45 || cmdChanged) {
            lastUiUpdateTs = nowPerf;
            setClassification(nextClassification);
            setStabilizerState(nextStab);
            setFps(Math.round(fpsEma));
            setInferenceMs(Math.round(latencyEma));
          }
        } else if (nowPerf - lastUiUpdateTs >= 120) {
          lastUiUpdateTs = nowPerf;
          const watchdogStab = stabilizerRef.current.update(
            INITIAL_CLASSIFICATION,
            nowEpoch,
            curSettings,
            isBleConnected
          );
          setStabilizerState(watchdogStab);
          if (
            isBleConnected &&
            watchdogStab.activeCommand === 'STOP' &&
            lastTransmittedCmdRef.current !== 'STOP'
          ) {
            lastTransmittedCmdRef.current = 'STOP';
            lastTxTimeRef.current = nowEpoch;
            void bluetoothService.sendCommand('STOP', curSettings, 1);
          }
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [trackerStatus.ready]);

  const handleEmergencyStop = () => {
    const next = stabilizerRef.current.triggerEmergencyStop();
    setStabilizerState(next);
    lastTransmittedCmdRef.current = 'STOP';
    if (bleRef.current.status === 'connected') {
      void bluetoothService.sendCommand('STOP', settingsRef.current, 1);
      setTimeout(
        () => void bluetoothService.sendCommand('STOP', settingsRef.current, 1),
        45
      );
      setTimeout(
        () => void bluetoothService.sendCommand('STOP', settingsRef.current, 1),
        90
      );
    }
  };

  const beginResetHold = () => {
    if (!stabilizerState.eStopLatched) return;
    const start = performance.now();
    const duration = 700;

    const step = () => {
      const elapsed = performance.now() - start;
      const pct = Math.min(1, elapsed / duration);
      setResetHoldProgress(pct);
      if (pct >= 1) {
        const next = stabilizerRef.current.releaseEmergencyStop();
        setStabilizerState(next);
        setResetHoldProgress(0);
        resetTimerRef.current = null;
      } else {
        resetTimerRef.current = requestAnimationFrame(step);
      }
    };
    resetTimerRef.current = requestAnimationFrame(step);
  };

  const cancelResetHold = () => {
    if (resetTimerRef.current !== null) {
      cancelAnimationFrame(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setResetHoldProgress(0);
  };

  const confPct = Math.round(classification.confidence * 100);
  const thresholdPct = Math.round(settings.confidenceThreshold * 100);
  const activeSegments = Math.round((confPct / 100) * LED_SEGMENTS);
  const isMotionActive =
    !stabilizerState.eStopLatched && stabilizerState.activeCommand !== 'STOP';
  const isWarning =
    stabilizerState.safetyReason === 'TRACKING_LOST' ||
    stabilizerState.safetyReason === 'AMBIGUOUS_GESTURE' ||
    stabilizerState.safetyReason === 'LOW_CONFIDENCE';

  const railColor = stabilizerState.eStopLatched
    ? 'bg-red-500 shadow-[0_0_16px_rgba(239,68,68,0.8)]'
    : isMotionActive
      ? 'bg-emerald-400 shadow-[0_0_16px_rgba(52,211,153,0.75)]'
      : isWarning
        ? 'bg-amber-400 shadow-[0_0_14px_rgba(251,191,36,0.65)]'
        : 'bg-cyan-400/80 shadow-[0_0_12px_rgba(34,211,238,0.45)]';

  const lockCircumference = 2 * Math.PI * 16;
  const lockOffset =
    lockCircumference * (1 - stabilizerState.stabilizationProgress);

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-[#04070c] text-slate-100">
      {/* TOP MACHINED TELEMETRY BAR */}
      <header className="z-20 flex shrink-0 items-center justify-between gap-2 border-b border-cyan-500/20 bg-[#060b13]/95 px-3 py-2 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          {/* Emblem */}
          <div className="flex items-center gap-2">
            <div
              className={`h-2.5 w-2.5 rounded-full ${
                stabilizerState.eStopLatched
                  ? 'bg-red-500 animate-ping'
                  : isMotionActive
                    ? 'bg-emerald-400'
                    : 'bg-cyan-400'
              }`}
            />
            <div className="leading-none">
              <div className="flex items-center gap-1.5">
                <span className="font-mono-tech text-xs font-bold tracking-[0.18em] text-slate-100 uppercase">
                  AEGIS//AGV
                </span>
                <span className="font-mono-tech hidden rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 text-[9px] font-semibold tracking-wider text-cyan-300 sm:inline-block">
                  OFFLINE {trackerStatus.ready ? trackerStatus.delegate : 'BOOT'}
                </span>
              </div>
            </div>
          </div>

          {/* Segmented Telemetry Strip */}
          <div className="font-mono-tech hidden items-center divide-x divide-slate-800 rounded border border-slate-800/90 bg-slate-950/70 px-2 py-1 text-[10px] text-slate-400 md:flex">
            <span className="pr-2 text-cyan-300">{fps} FPS</span>
            <span className="px-2">{inferenceMs}ms AI</span>
            <span className="pl-2 uppercase">{settings.cameraFacing} CAM</span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setShowBleModal(true)}
            className={`chamfer-panel flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold transition ${
              ble.status === 'connected'
                ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                : 'border-amber-500/45 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20'
            }`}
          >
            {ble.status === 'connected' ? (
              <BluetoothConnected className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <Bluetooth className="h-3.5 w-3.5 text-amber-400" />
            )}
            <span className="font-mono-tech text-[11px] tracking-wide">
              {ble.status === 'connected'
                ? ble.connectedDevice?.name ?? 'ESP32 OK'
                : 'PAIR ESP32'}
            </span>
            {ble.status === 'connected' && ble.lastLatencyMs !== null && (
              <span className="font-mono-tech text-[10px] text-emerald-400">
                {ble.lastLatencyMs}ms
              </span>
            )}
          </button>

          <button
            onClick={() =>
              setSettings((s) => ({
                ...s,
                cameraFacing: s.cameraFacing === 'user' ? 'environment' : 'user',
                mirrorPreview: s.cameraFacing === 'environment'
              }))
            }
            title="Flip Camera"
            className="rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          >
            <FlipHorizontal2 className="h-4 w-4" />
          </button>

          <button
            onClick={() => setShowGuideModal(true)}
            title="Gesture Vocabulary"
            className="rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-300"
          >
            <BookOpen className="h-4 w-4" />
          </button>

          <button
            onClick={() => setShowSettingsModal(true)}
            title="Calibration & Settings"
            className="rounded-lg border border-slate-800 bg-slate-900/90 p-1.5 text-slate-300 transition hover:border-amber-500/50 hover:text-amber-300"
          >
            <Sliders className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* MAIN OPTICAL VISOR VIEWPORT */}
      <main
        ref={containerRef}
        className="hud-grid-bg relative flex-1 overflow-hidden bg-[#03060a]"
      >
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-cover transition-transform duration-200 ${
            settings.mirrorPreview ? '-scale-x-100' : ''
          }`}
        />

        <canvas
          ref={canvasRef}
          className="pointer-events-none absolute inset-0 h-full w-full"
        />

        {/* Optical Reticle & Corner Frame Ticks */}
        <div className="pointer-events-none absolute inset-0">
          <div className="hud-scanline absolute inset-x-0 h-16 bg-gradient-to-b from-transparent via-cyan-400/10 to-transparent" />
          <div className="absolute inset-0 shadow-[inset_0_0_75px_rgba(0,0,0,0.78)]" />

          {/* Visor Corner Framing Marks */}
          <div className="absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-cyan-400/35" />
          <div className="absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-cyan-400/35" />
          <div className="absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-cyan-400/35" />
          <div className="absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-cyan-400/35" />

          {/* Subtle Center Optical Crosshair */}
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-20">
            <div className="h-8 w-px bg-cyan-300" />
            <div className="absolute top-1/2 left-1/2 h-px w-8 -translate-x-1/2 -translate-y-1/2 bg-cyan-300" />
          </div>
        </div>

        {/* Camera / Model Boot Overlay */}
        {(!trackerStatus.ready || !cameraStatus.active) && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-[#04070c]/80 p-4 backdrop-blur-sm">
            <div className="hud-panel chamfer-panel max-w-sm border border-cyan-500/35 p-6 text-center">
              {cameraStatus.error || trackerStatus.error ? (
                <>
                  <AlertTriangle className="mx-auto mb-2.5 h-8 w-8 text-amber-400" />
                  <h3 className="font-mono-tech text-sm font-bold tracking-wider text-slate-100 uppercase">
                    OPTICAL SENSOR FAULT
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {cameraStatus.error || trackerStatus.error}
                  </p>
                  <button
                    onClick={() => void startCamera()}
                    className="chamfer-panel mt-4 inline-flex items-center gap-1.5 bg-cyan-400 px-5 py-2 text-xs font-bold tracking-wider text-slate-950 uppercase hover:bg-cyan-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reinitialize Camera
                  </button>
                </>
              ) : (
                <>
                  <Camera className="mx-auto mb-2.5 h-8 w-8 animate-pulse text-cyan-400" />
                  <h3 className="font-mono-tech text-sm font-bold tracking-widest text-cyan-200 uppercase">
                    INITIALIZING VISION CORE
                  </h3>
                  <p className="font-mono-tech mt-1 text-[11px] text-slate-400">
                    Loading local MediaPipe HandLandmarker & camera...
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {/* TOP HUD TELEMETRY RIBBON */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2">
          {/* Left: Gesture Classifier & Segmented Confidence LED Bar */}
          <div className="hud-panel chamfer-panel w-56 border border-cyan-500/25 px-3.5 py-2.5 sm:w-64">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-tech text-[9px] tracking-[0.2em] text-cyan-400/80 uppercase">
                GESTURE CLASSIFIER
              </span>
              <span
                className={`font-mono-tech rounded px-1.5 py-0.5 text-[9px] font-bold tracking-wider ${
                  classification.kind === 'DYNAMIC'
                    ? 'bg-amber-500/20 text-amber-300'
                    : classification.kind === 'STATIC'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'bg-slate-800 text-slate-500'
                }`}
              >
                {classification.kind}
              </span>
            </div>

            <div className="mt-0.5 truncate text-base font-extrabold tracking-wide text-white">
              {classification.label}
            </div>

            {/* 12-Segment LED Confidence Meter */}
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="relative flex flex-1 gap-0.5">
                {Array.from({ length: LED_SEGMENTS }).map((_, idx) => {
                  const filled = idx < activeSegments;
                  const segColor = !filled
                    ? 'bg-slate-800/90'
                    : confPct >= thresholdPct
                      ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.6)]'
                      : 'bg-amber-400';
                  return (
                    <div
                      key={idx}
                      className={`h-2 flex-1 rounded-[1px] transition-colors duration-75 ${segColor}`}
                    />
                  );
                })}
                {/* Threshold Tick */}
                <div
                  className="absolute -top-0.5 -bottom-0.5 w-0.5 bg-white/85"
                  style={{ left: `${thresholdPct}%` }}
                />
              </div>
              <span
                className={`font-mono-tech w-9 text-right text-[11px] font-bold ${
                  confPct >= thresholdPct ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {confPct}%
              </span>
            </div>
          </div>

          {/* Right: Circular Stabilization Lock Gauge */}
          <div
            className={`hud-panel chamfer-panel flex items-center gap-2.5 border px-3 py-2 ${
              stabilizerState.eStopLatched
                ? 'border-red-500/60 text-red-300'
                : isMotionActive
                  ? 'border-emerald-400/60 text-emerald-300'
                  : isWarning
                    ? 'border-amber-400/60 text-amber-300'
                    : 'border-cyan-500/30 text-cyan-300'
            }`}
          >
            <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
              <svg className="h-10 w-10 -rotate-90" viewBox="0 0 40 40">
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="rgba(148,163,184,0.18)"
                  strokeWidth="3"
                />
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray={lockCircumference}
                  strokeDashoffset={lockOffset}
                />
              </svg>
              <span className="font-mono-tech absolute text-[10px] font-bold">
                {stabilizerState.consecutiveFrames}/
                {stabilizerState.requiredFrames}
              </span>
            </div>

            <div className="hidden min-w-0 sm:block">
              <div className="font-mono-tech text-[9px] tracking-[0.18em] opacity-75 uppercase">
                SAFETY STATE
              </div>
              <div className="font-mono-tech flex items-center gap-1 text-xs font-bold">
                {stabilizerState.eStopLatched ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
                ) : isMotionActive ? (
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Activity className="h-3.5 w-3.5" />
                )}
                <span>
                  {stabilizerState.eStopLatched
                    ? 'E-STOP'
                    : stabilizerState.activeCommand}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM-LEFT: AGV VECTOR RADAR */}
        <div className="pointer-events-none absolute bottom-3 left-3 z-10">
          <DirectionalHud
            activeCommand={stabilizerState.activeCommand}
            pendingCommand={stabilizerState.pendingCommand}
            stabilizationProgress={stabilizerState.stabilizationProgress}
            eStopLatched={stabilizerState.eStopLatched}
          />
        </div>

        {/* BOTTOM-RIGHT: TELEMETRY CONSOLE & LINK PROMPT */}
        <div className="absolute right-3 bottom-3 z-10 flex flex-col items-end gap-2">
          {ble.status !== 'connected' && (
            <button
              onClick={() => setShowBleModal(true)}
              className="hud-panel chamfer-panel flex items-center gap-1.5 border border-amber-500/45 px-3 py-1.5 text-[11px] font-medium text-amber-200 transition hover:bg-amber-500/15"
            >
              <WifiOff className="h-3.5 w-3.5 text-amber-400" />
              <span className="font-mono-tech">ESP32 OFFLINE</span>
            </button>
          )}

          <button
            onClick={() => setShowTwinModal(true)}
            className="hud-panel chamfer-panel flex items-center gap-2.5 border border-cyan-500/30 px-3.5 py-2 text-left transition hover:border-cyan-400/60"
          >
            <Terminal className="h-4 w-4 text-cyan-400" />
            <div>
              <div className="font-mono-tech text-[9px] tracking-[0.18em] text-slate-400 uppercase">
                BLE TELEMETRY
              </div>
              <div className="font-mono-tech text-xs font-bold text-cyan-300">
                {ble.packetsSent} TX •{' '}
                {COMMAND_TO_CODE[stabilizerState.activeCommand]}
              </div>
            </div>
          </button>
        </div>
      </main>

      {/* BOTTOM MACHINED COMMAND & E-STOP CONSOLE */}
      <footer className="relative z-20 shrink-0 border-t border-slate-800/90 bg-[#060a11]">
        {/* Dynamic Illuminated Status Rail */}
        <div className={`h-0.5 w-full transition-all duration-200 ${railColor}`} />

        <div className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center">
          {/* Command & Safety Status Readout */}
          <div className="flex flex-1 items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-slate-950/80 px-3 py-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className={`font-mono-tech flex h-8 w-8 shrink-0 items-center justify-center rounded border text-sm font-extrabold ${
                  stabilizerState.eStopLatched ||
                  stabilizerState.activeCommand === 'STOP'
                    ? 'border-red-500/50 bg-red-500/15 text-red-300'
                    : 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {COMMAND_TO_CODE[stabilizerState.activeCommand]}
              </span>
              <div className="min-w-0">
                <div className="font-mono-tech text-[10px] tracking-widest text-slate-500 uppercase">
                  {stabilizerState.safetyReason}
                </div>
                <div className="truncate text-xs font-medium text-slate-200">
                  {stabilizerState.statusMessage}
                </div>
              </div>
            </div>

            <div className="font-mono-tech hidden shrink-0 text-right text-[10px] text-slate-500 sm:block">
              <div>{fps} FPS</div>
              <div>{inferenceMs} ms</div>
            </div>
          </div>

          {/* Machined E-STOP Switch */}
          {!stabilizerState.eStopLatched ? (
            <button
              onClick={handleEmergencyStop}
              className="estop-chassis estop-pulse chamfer-panel group relative flex shrink-0 items-center justify-center gap-2.5 overflow-hidden border border-red-500/80 px-6 py-3 text-sm font-extrabold tracking-[0.2em] text-red-100 uppercase transition active:scale-[0.98] sm:w-64"
            >
              <span className="hazard-rail absolute inset-y-0 left-0 w-2" />
              <span className="hazard-rail absolute inset-y-0 right-0 w-2" />
              <OctagonX className="h-5 w-5 text-red-400 transition group-hover:scale-110" />
              <span>E-STOP</span>
            </button>
          ) : (
            <div className="flex shrink-0 gap-2 sm:w-72">
              <button
                onClick={handleEmergencyStop}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-red-500 bg-red-500/20 px-3 py-3 text-xs font-extrabold tracking-wider text-red-200"
              >
                <OctagonX className="h-4 w-4" />
                HALTED
              </button>

              <button
                onPointerDown={beginResetHold}
                onPointerUp={cancelResetHold}
                onPointerLeave={cancelResetHold}
                onPointerCancel={cancelResetHold}
                className="relative flex-1 overflow-hidden rounded-lg border border-amber-400/80 bg-slate-900 px-3 py-3 text-xs font-bold tracking-wider text-amber-200 uppercase"
              >
                <div
                  className="absolute inset-y-0 left-0 bg-amber-500/35"
                  style={{ width: `${Math.round(resetHoldProgress * 100)}%` }}
                />
                <span className="font-mono-tech relative z-10">
                  {resetHoldProgress > 0
                    ? `RESET ${Math.round(resetHoldProgress * 100)}%`
                    : 'HOLD TO RESET'}
                </span>
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* MODALS */}
      <BleScannerModal
        open={showBleModal}
        onClose={() => setShowBleModal(false)}
        ble={ble}
        settings={settings}
        isNative={bluetoothService.isNativePlatform()}
        hasWebBluetooth={bluetoothService.hasWebBluetooth()}
        onSelectTransport={(mode) => bluetoothService.setTransportMode(mode)}
        onScan={(filterEsp32Only) =>
          void bluetoothService.scanForDevices(settings, filterEsp32Only)
        }
        onConnect={(dev) => void bluetoothService.connect(dev, settings)}
        onDisconnect={() => void bluetoothService.disconnect()}
      />

      <SettingsModal
        open={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        settings={settings}
        onChange={setSettings}
      />

      <GestureGuideModal
        open={showGuideModal}
        onClose={() => setShowGuideModal(false)}
      />

      <VehicleTwinModal
        open={showTwinModal}
        onClose={() => setShowTwinModal(false)}
        activeCommand={stabilizerState.activeCommand}
        eStopLatched={stabilizerState.eStopLatched}
        logs={logs}
        onClearLogs={() => setLogs([])}
      />
    </div>
  );
}

export default App;
