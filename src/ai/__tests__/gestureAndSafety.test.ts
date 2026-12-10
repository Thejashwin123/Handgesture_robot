import { describe, expect, it } from 'vitest';
import type { NormalizedLandmark } from '../../types/control';
import { GestureRecognitionEngine } from '../gestureEngine';
import { SafetyStabilizer } from '../safetyStabilizer';

function pt(x: number, y: number, z = 0): NormalizedLandmark {
  return { x, y, z };
}

/**
 * Generates an upright synthetic 21-point hand skeleton centered near (cx, cy)
 * with configurable extension for each finger and pointing direction.
 */
function buildHand(opts: {
  cx?: number;
  cy?: number;
  scale?: number;
  thumb?: 'tucked' | 'up' | 'down' | 'out';
  index?: 'extended' | 'curled' | 'up' | 'down' | 'left' | 'right' | 'diag';
  middle?: 'extended' | 'curled';
  ring?: 'extended' | 'curled';
  pinky?: 'extended' | 'curled';
}): NormalizedLandmark[] {
  const cx = opts.cx ?? 0.5;
  const cy = opts.cy ?? 0.65;
  const s = opts.scale ?? 0.16;

  const wrist = pt(cx, cy);
  const landmarks: NormalizedLandmark[] = new Array(21);
  landmarks[0] = wrist;

  // Helper to place a 4-joint finger along angle (dx, dy) or curled into palm
  const setFinger = (
    baseIdx: number,
    mcpOffsetX: number,
    mcpOffsetY: number,
    mode: 'extended' | 'curled' | 'up' | 'down' | 'left' | 'right' | 'diag'
  ) => {
    const mcp = pt(cx + mcpOffsetX * s, cy + mcpOffsetY * s);
    landmarks[baseIdx] = mcp;

    if (mode === 'curled') {
      // Curled back toward palm/wrist
      landmarks[baseIdx + 1] = pt(mcp.x, mcp.y - 0.18 * s);
      landmarks[baseIdx + 2] = pt(mcp.x, mcp.y + 0.05 * s);
      landmarks[baseIdx + 3] = pt(mcp.x, mcp.y + 0.16 * s);
      return;
    }

    let vx = 0;
    let vy = -1;
    if (mode === 'down') {
      vx = 0;
      vy = 1;
    } else if (mode === 'left') {
      vx = -1;
      vy = 0;
    } else if (mode === 'right') {
      vx = 1;
      vy = 0;
    } else if (mode === 'diag') {
      vx = Math.SQRT1_2;
      vy = -Math.SQRT1_2;
    }

    landmarks[baseIdx + 1] = pt(mcp.x + vx * 0.35 * s, mcp.y + vy * 0.35 * s);
    landmarks[baseIdx + 2] = pt(mcp.x + vx * 0.65 * s, mcp.y + vy * 0.65 * s);
    landmarks[baseIdx + 3] = pt(mcp.x + vx * 0.95 * s, mcp.y + vy * 0.95 * s);
  };

  // Thumb
  const thumbMode = opts.thumb ?? 'tucked';
  landmarks[1] = pt(cx - 0.25 * s, cy - 0.25 * s);
  landmarks[2] = pt(cx - 0.38 * s, cy - 0.45 * s);
  if (thumbMode === 'tucked') {
    landmarks[3] = pt(cx - 0.2 * s, cy - 0.48 * s);
    landmarks[4] = pt(cx - 0.05 * s, cy - 0.45 * s);
  } else if (thumbMode === 'up') {
    landmarks[3] = pt(cx - 0.38 * s, cy - 0.95 * s);
    landmarks[4] = pt(cx - 0.38 * s, cy - 1.45 * s);
  } else if (thumbMode === 'down') {
    landmarks[3] = pt(cx - 0.38 * s, cy + 0.05 * s);
    landmarks[4] = pt(cx - 0.38 * s, cy + 0.55 * s);
  } else {
    landmarks[3] = pt(cx - 0.72 * s, cy - 0.52 * s);
    landmarks[4] = pt(cx - 1.05 * s, cy - 0.58 * s);
  }

  setFinger(5, -0.32, -0.95, opts.index ?? 'curled');
  setFinger(9, -0.08, -1.0, opts.middle ?? 'curled');
  setFinger(13, 0.16, -0.95, opts.ring ?? 'curled');
  setFinger(17, 0.38, -0.85, opts.pinky ?? 'curled');

  return landmarks;
}

const UNMIRRORED = { mirrorX: false, invertHorizontalSteering: false };

describe('GestureRecognitionEngine', () => {
  it('detects OPEN_PALM and CLOSED_FIST as STOP', () => {
    const engine = new GestureRecognitionEngine();
    const openPalm = buildHand({
      thumb: 'out',
      index: 'extended',
      middle: 'extended',
      ring: 'extended',
      pinky: 'extended'
    });
    const r1 = engine.classify(openPalm, 0.95, 1000, UNMIRRORED);
    expect(r1.gesture).toBe('OPEN_PALM');
    expect(r1.command).toBe('STOP');
    expect(r1.confidence).toBeGreaterThan(0.75);

    engine.reset();
    const fist = buildHand({
      thumb: 'tucked',
      index: 'curled',
      middle: 'curled',
      ring: 'curled',
      pinky: 'curled'
    });
    const r2 = engine.classify(fist, 0.95, 1000, UNMIRRORED);
    expect(r2.gesture).toBe('CLOSED_FIST');
    expect(r2.command).toBe('STOP');
  });

  it('detects THUMBS_UP -> FORWARD and THUMBS_DOWN -> BACKWARD', () => {
    const engine = new GestureRecognitionEngine();
    const up = engine.classify(buildHand({ thumb: 'up' }), 0.95, 1000, UNMIRRORED);
    expect(up.gesture).toBe('THUMBS_UP');
    expect(up.command).toBe('FORWARD');

    engine.reset();
    const down = engine.classify(buildHand({ thumb: 'down' }), 0.95, 1000, UNMIRRORED);
    expect(down.gesture).toBe('THUMBS_DOWN');
    expect(down.command).toBe('BACKWARD');
  });

  it('detects directional index pointing (LEFT, RIGHT, FORWARD, BACKWARD) and rejects 45-deg diagonal as AMBIGUOUS', () => {
    const engine = new GestureRecognitionEngine();
    expect(
      engine.classify(buildHand({ index: 'left' }), 0.95, 1000, UNMIRRORED).command
    ).toBe('LEFT');

    engine.reset();
    expect(
      engine.classify(buildHand({ index: 'right' }), 0.95, 1000, UNMIRRORED).command
    ).toBe('RIGHT');

    engine.reset();
    expect(
      engine.classify(buildHand({ index: 'up' }), 0.95, 1000, UNMIRRORED).command
    ).toBe('FORWARD');

    engine.reset();
    expect(
      engine.classify(buildHand({ index: 'down' }), 0.95, 1000, UNMIRRORED).command
    ).toBe('BACKWARD');

    engine.reset();
    const diag = engine.classify(buildHand({ index: 'diag' }), 0.95, 1000, UNMIRRORED);
    expect(diag.isAmbiguous).toBe(true);
    expect(diag.command).toBe('STOP');
  });

  it('detects dynamic WAVE oscillation as SAFETY STOP', () => {
    const engine = new GestureRecognitionEngine();
    const xs = [0.35, 0.45, 0.62, 0.5, 0.34, 0.48, 0.64, 0.46];
    let lastResult = engine.classify(null, 0, 900, UNMIRRORED);
    for (let idx = 0; idx < xs.length; idx++) {
      const hand = buildHand({
        cx: xs[idx],
        thumb: 'out',
        index: 'extended',
        middle: 'extended',
        ring: 'extended',
        pinky: 'extended'
      });
      lastResult = engine.classify(hand, 0.95, 1000 + idx * 60, UNMIRRORED);
    }
    expect(lastResult.gesture).toBe('WAVE');
    expect(lastResult.kind).toBe('DYNAMIC');
    expect(lastResult.command).toBe('STOP');
  });

  it('detects dynamic directional SWIPE_RIGHT -> RIGHT', () => {
    const engine = new GestureRecognitionEngine();
    const xs = [0.25, 0.33, 0.42, 0.51, 0.60, 0.70];
    let lastResult = engine.classify(null, 0, 1900, UNMIRRORED);
    for (let idx = 0; idx < xs.length; idx++) {
      const hand = buildHand({
        cx: xs[idx],
        thumb: 'out',
        index: 'extended',
        middle: 'extended',
        ring: 'extended',
        pinky: 'extended'
      });
      lastResult = engine.classify(hand, 0.95, 2000 + idx * 35, UNMIRRORED);
    }
    expect(lastResult.gesture).toBe('SWIPE_RIGHT');
    expect(lastResult.kind).toBe('DYNAMIC');
    expect(lastResult.command).toBe('RIGHT');
  });
});

describe('SafetyStabilizer', () => {
  const settings = {
    confidenceThreshold: 0.75,
    stabilizationFrames: 4,
    trackingLostTimeoutMs: 300,
    ambiguityTimeoutMs: 200,
    requireBleForMotion: false
  };

  it('requires N stabilized frames before engaging motion and immediately halts on tracking loss', () => {
    const stabilizer = new SafetyStabilizer(4);
    const forwardClassification = {
      gesture: 'THUMBS_UP' as const,
      label: 'THUMBS UP',
      kind: 'STATIC' as const,
      command: 'FORWARD' as const,
      confidence: 0.91,
      secondBestConfidence: 0,
      isAmbiguous: false,
      reason: 'ok'
    };

    // Frames 1..3 stay STOP while stabilizing
    for (let i = 0; i < 3; i++) {
      const s = stabilizer.update(forwardClassification, 1000 + i * 33, settings, true);
      expect(s.activeCommand).toBe('STOP');
      expect(s.safetyReason).toBe('STABILIZING');
    }

    // Frame 4 locks FORWARD
    const locked = stabilizer.update(forwardClassification, 1100, settings, true);
    expect(locked.activeCommand).toBe('FORWARD');
    expect(locked.safetyReason).toBe('NOMINAL');

    // Tracking lost beyond trackingLostTimeoutMs forces STOP
    const noHand = {
      gesture: 'NO_HAND' as const,
      label: 'NO HAND',
      kind: 'NONE' as const,
      command: 'STOP' as const,
      confidence: 0,
      secondBestConfidence: 0,
      isAmbiguous: false,
      reason: 'lost'
    };
    const afterTimeout = stabilizer.update(noHand, 1500, settings, true);
    expect(afterTimeout.activeCommand).toBe('STOP');
    expect(afterTimeout.safetyReason).toBe('TRACKING_LOST');
  });

  it('latches E-STOP against valid gestures until explicitly released', () => {
    const stabilizer = new SafetyStabilizer(3);
    const estop = stabilizer.triggerEmergencyStop();
    expect(estop.eStopLatched).toBe(true);
    expect(estop.activeCommand).toBe('STOP');

    const forward = {
      gesture: 'POINT_UP' as const,
      label: 'POINT UP',
      kind: 'STATIC' as const,
      command: 'FORWARD' as const,
      confidence: 0.95,
      secondBestConfidence: 0,
      isAmbiguous: false,
      reason: 'ok'
    };
    for (let i = 0; i < 6; i++) {
      const s = stabilizer.update(forward, 2000 + i * 33, settings, true);
      expect(s.activeCommand).toBe('STOP');
      expect(s.eStopLatched).toBe(true);
    }

    const cleared = stabilizer.releaseEmergencyStop();
    expect(cleared.eStopLatched).toBe(false);
    expect(cleared.activeCommand).toBe('STOP');
  });

  it('forces STOP on BLE connectivity failure', () => {
    const stabilizer = new SafetyStabilizer(2);
    const fail = stabilizer.notifyConnectivityFailure('GATT link dropped');
    expect(fail.activeCommand).toBe('STOP');
    expect(fail.safetyReason).toBe('BLE_DISCONNECTED');
  });
});
