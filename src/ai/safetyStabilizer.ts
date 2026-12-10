import type {
  AppSettings,
  GestureClassification,
  SafetyReason,
  StabilizerState,
  VehicleCommand
} from '../types/control';

export class SafetyStabilizer {
  private state: StabilizerState;
  private badGestureSinceMs: number | null = null;
  private stopConfirmFrames = 0;

  constructor(requiredFrames = 5) {
    this.state = {
      activeCommand: 'STOP',
      pendingCommand: 'STOP',
      stabilizationProgress: 0,
      consecutiveFrames: 0,
      requiredFrames,
      eStopLatched: false,
      safetyReason: 'NOMINAL',
      lastValidHandMs: 0,
      statusMessage: 'System armed — awaiting hand gesture'
    };
  }

  public getState(): StabilizerState {
    return { ...this.state };
  }

  public triggerEmergencyStop(): StabilizerState {
    this.state = {
      ...this.state,
      activeCommand: 'STOP',
      pendingCommand: 'STOP',
      stabilizationProgress: 0,
      consecutiveFrames: 0,
      eStopLatched: true,
      safetyReason: 'MANUAL_ESTOP',
      statusMessage: 'EMERGENCY STOP LATCHED — Hold Reset to resume'
    };
    return this.getState();
  }

  public releaseEmergencyStop(): StabilizerState {
    this.badGestureSinceMs = null;
    this.stopConfirmFrames = 0;
    this.state = {
      ...this.state,
      activeCommand: 'STOP',
      pendingCommand: 'STOP',
      stabilizationProgress: 0,
      consecutiveFrames: 0,
      eStopLatched: false,
      safetyReason: 'NOMINAL',
      statusMessage: 'E-STOP cleared — show gesture to operate'
    };
    return this.getState();
  }

  public notifyConnectivityFailure(message = 'ESP32 link lost — fail-safe STOP'): StabilizerState {
    this.state = {
      ...this.state,
      activeCommand: 'STOP',
      pendingCommand: 'STOP',
      stabilizationProgress: 0,
      consecutiveFrames: 0,
      safetyReason: 'BLE_DISCONNECTED',
      statusMessage: message
    };
    return this.getState();
  }

  public update(
    classification: GestureClassification,
    nowMs: number,
    settings: Pick<
      AppSettings,
      | 'confidenceThreshold'
      | 'stabilizationFrames'
      | 'trackingLostTimeoutMs'
      | 'ambiguityTimeoutMs'
      | 'requireBleForMotion'
    >,
    bleConnected: boolean
  ): StabilizerState {
    this.state.requiredFrames = settings.stabilizationFrames;

    // 1. Hard override: Manual E-STOP latch
    if (this.state.eStopLatched) {
      return this.forceStop('MANUAL_ESTOP', 'EMERGENCY STOP LATCHED — Hold Reset to resume');
    }

    // 2. Connectivity gate (if required for motion)
    if (settings.requireBleForMotion && !bleConnected) {
      return this.forceStop(
        'BLE_DISCONNECTED',
        'ESP32 disconnected — motion locked to STOP'
      );
    }

    // 3. Hand tracking lost watchdog
    if (classification.gesture === 'NO_HAND') {
      const elapsedLost =
        this.state.lastValidHandMs > 0 ? nowMs - this.state.lastValidHandMs : Infinity;

      if (elapsedLost >= settings.trackingLostTimeoutMs) {
        return this.forceStop(
          'TRACKING_LOST',
          'Hand tracking lost — fail-safe STOP engaged'
        );
      }

      // Brief grace window to survive 1-2 frame blur, but freeze pending progression
      this.state.consecutiveFrames = 0;
      this.state.stabilizationProgress = 0;
      this.state.statusMessage = 'Tracking interrupted — holding briefly...';
      return this.getState();
    }

    // Hand is visible in frame
    this.state.lastValidHandMs = nowMs;

    // 4. Explicit STOP gesture (fast-path safety bias)
    if (
      classification.command === 'STOP' &&
      !classification.isAmbiguous &&
      classification.confidence >= Math.min(0.65, settings.confidenceThreshold)
    ) {
      this.badGestureSinceMs = null;
      this.stopConfirmFrames += 1;

      const requiredStopFrames = classification.gesture === 'WAVE' ? 1 : 2;
      if (this.stopConfirmFrames >= requiredStopFrames) {
        return this.forceStop(
          'GESTURE_STOP',
          `${classification.label} confirmed — vehicle STOPPED`
        );
      }

      this.state.pendingCommand = 'STOP';
      this.state.stabilizationProgress = this.stopConfirmFrames / requiredStopFrames;
      this.state.statusMessage = `Confirming ${classification.label}...`;
      return this.getState();
    }

    this.stopConfirmFrames = 0;

    // 5. Ambiguity or Low-Confidence Gate
    if (
      classification.isAmbiguous ||
      classification.confidence < settings.confidenceThreshold
    ) {
      if (this.badGestureSinceMs === null) {
        this.badGestureSinceMs = nowMs;
      }

      const badElapsed = nowMs - this.badGestureSinceMs;
      const reason: SafetyReason = classification.isAmbiguous
        ? 'AMBIGUOUS_GESTURE'
        : 'LOW_CONFIDENCE';

      if (badElapsed >= settings.ambiguityTimeoutMs || this.state.activeCommand === 'STOP') {
        return this.forceStop(
          reason,
          classification.isAmbiguous
            ? 'Ambiguous gesture — fail-safe STOP'
            : `Low confidence (${Math.round(classification.confidence * 100)}%) — holding STOP`
        );
      }

      // Reset stabilization progress while uncertain
      this.state.consecutiveFrames = 0;
      this.state.stabilizationProgress = 0;
      this.state.safetyReason = reason;
      this.state.statusMessage = 'Uncertain gesture — awaiting clarity';
      return this.getState();
    }

    // 6. Valid Motion Gesture (F/B/L/R) above confidence threshold
    this.badGestureSinceMs = null;
    const candidate: VehicleCommand = classification.command;

    if (this.state.pendingCommand === candidate) {
      this.state.consecutiveFrames = Math.min(
        settings.stabilizationFrames,
        this.state.consecutiveFrames + 1
      );
    } else {
      this.state.pendingCommand = candidate;
      this.state.consecutiveFrames = 1;
    }

    const progress = Math.min(
      1,
      this.state.consecutiveFrames / Math.max(1, settings.stabilizationFrames)
    );
    this.state.stabilizationProgress = progress;

    if (this.state.consecutiveFrames >= settings.stabilizationFrames) {
      this.state.activeCommand = candidate;
      this.state.safetyReason = 'NOMINAL';
      this.state.statusMessage = `${classification.label} locked — transmitting ${candidate}`;
    } else {
      this.state.safetyReason = 'STABILIZING';
      this.state.statusMessage = `Stabilizing ${candidate} (${this.state.consecutiveFrames}/${settings.stabilizationFrames})`;
    }

    return this.getState();
  }

  private forceStop(reason: SafetyReason, message: string): StabilizerState {
    this.state.activeCommand = 'STOP';
    this.state.pendingCommand = 'STOP';
    this.state.consecutiveFrames = 0;
    this.state.stabilizationProgress = 0;
    this.state.safetyReason = reason;
    this.state.statusMessage = message;
    return this.getState();
  }
}
