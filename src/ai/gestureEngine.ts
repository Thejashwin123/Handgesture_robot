import type {
  GestureClassification,
  GestureId,
  NormalizedLandmark,
  VehicleCommand
} from '../types/control';

interface MotionSample {
  timestampMs: number;
  wristX: number;
  wristY: number;
  palmScale: number;
  openFingers: number;
}

interface GestureScore {
  gesture: GestureId;
  label: string;
  command: VehicleCommand;
  confidence: number;
  reason: string;
}

export interface EngineOrientationOptions {
  mirrorX: boolean;
  invertHorizontalSteering: boolean;
}

const MAX_HISTORY_MS = 850;
const DYNAMIC_HOLD_MS = 320;
const MIN_PALM_SCALE = 0.025;

function dist2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function dotCos(
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const magA = Math.hypot(ax, ay);
  const magB = Math.hypot(bx, by);
  if (magA < 1e-6 || magB < 1e-6) return 0;
  return (ax * bx + ay * by) / (magA * magB);
}

/**
 * Evaluates how strongly a non-thumb finger is extended (0 = tightly curled, 1 = fully straight).
 * Uses joint straightness + rotation-invariant tip-to-MCP span normalized by palmScale.
 */
function computeFingerExtension(
  landmarks: NormalizedLandmark[],
  mcpIdx: number,
  pipIdx: number,
  dipIdx: number,
  tipIdx: number,
  palmScale: number
): number {
  const mcp = landmarks[mcpIdx];
  const pip = landmarks[pipIdx];
  const dip = landmarks[dipIdx];
  const tip = landmarks[tipIdx];

  const straightCos1 = dotCos(
    pip.x - mcp.x,
    pip.y - mcp.y,
    dip.x - pip.x,
    dip.y - pip.y
  );
  const straightCos2 = dotCos(
    dip.x - pip.x,
    dip.y - pip.y,
    tip.x - dip.x,
    tip.y - dip.y
  );
  const straightScore = clamp01(((straightCos1 + straightCos2) * 0.5 + 0.15) / 1.1);

  const tipToMcpNorm = dist2D(tip, mcp) / palmScale;
  // Extended finger typically spans >= 0.72 * palmScale; curled <= 0.42
  const spanScore = clamp01((tipToMcpNorm - 0.38) / 0.48);

  return straightScore * 0.5 + spanScore * 0.5;
}

/**
 * Evaluates thumb extension (0 = tucked, 1 = clearly abducted/extended).
 */
function computeThumbExtension(
  landmarks: NormalizedLandmark[],
  palmScale: number
): number {
  const cmc = landmarks[1];
  const mcp = landmarks[2];
  const ip = landmarks[3];
  const tip = landmarks[4];
  const indexMcp = landmarks[5];
  const middleMcp = landmarks[9];
  const pinkyMcp = landmarks[17];

  const straightCos = dotCos(
    ip.x - mcp.x,
    ip.y - mcp.y,
    tip.x - ip.x,
    tip.y - ip.y
  );
  const straightCmc = dotCos(
    mcp.x - cmc.x,
    mcp.y - cmc.y,
    tip.x - mcp.x,
    tip.y - mcp.y
  );
  const straightScore = clamp01(((straightCos + straightCmc) * 0.5 + 0.1) / 1.05);

  const tipToMcpNorm = dist2D(tip, mcp) / palmScale;
  const distFromPinky = dist2D(tip, pinkyMcp) / palmScale;
  const distFromMiddle = dist2D(tip, middleMcp) / palmScale;
  const distFromIndex = dist2D(tip, indexMcp) / palmScale;

  const spreadScore = clamp01(
    Math.max(
      (tipToMcpNorm - 0.45) / 0.48,
      Math.min((distFromPinky - 0.85) / 0.6, (distFromMiddle - 0.55) / 0.45),
      (distFromIndex - 0.42) / 0.42
    )
  );

  return straightScore * 0.45 + spreadScore * 0.55;
}

const GESTURE_LABELS: Record<GestureId, string> = {
  OPEN_PALM: 'OPEN PALM',
  CLOSED_FIST: 'CLOSED FIST',
  POINT_UP: 'POINT UP',
  POINT_DOWN: 'POINT DOWN',
  POINT_LEFT: 'POINT LEFT',
  POINT_RIGHT: 'POINT RIGHT',
  THUMBS_UP: 'THUMBS UP',
  THUMBS_DOWN: 'THUMBS DOWN',
  WAVE: 'HAND WAVE',
  SWIPE_LEFT: 'SWIPE LEFT',
  SWIPE_RIGHT: 'SWIPE RIGHT',
  SWIPE_UP: 'SWIPE UP',
  SWIPE_DOWN: 'SWIPE DOWN',
  AMBIGUOUS: 'AMBIGUOUS',
  NO_HAND: 'NO HAND'
};

export class GestureRecognitionEngine {
  private history: MotionSample[] = [];
  private activeDynamicHold: {
    classification: GestureClassification;
    expiresAtMs: number;
  } | null = null;

  public reset(): void {
    this.history = [];
    this.activeDynamicHold = null;
  }

  public classify(
    landmarks: NormalizedLandmark[] | null | undefined,
    landmarkConfidence: number,
    timestampMs: number,
    orientation: EngineOrientationOptions
  ): GestureClassification {
    if (!landmarks || landmarks.length < 21) {
      this.pruneHistory(timestampMs);
      return {
        gesture: 'NO_HAND',
        label: GESTURE_LABELS.NO_HAND,
        kind: 'NONE',
        command: 'STOP',
        confidence: 0,
        secondBestConfidence: 0,
        isAmbiguous: false,
        reason: 'No hand landmarks detected in frame'
      };
    }

    const palmScale = Math.max(
      dist2D(landmarks[0], landmarks[9]),
      dist2D(landmarks[5], landmarks[17])
    );
    if (palmScale < MIN_PALM_SCALE) {
      return {
        gesture: 'AMBIGUOUS',
        label: GESTURE_LABELS.AMBIGUOUS,
        kind: 'NONE',
        command: 'STOP',
        confidence: 0.2,
        secondBestConfidence: 0,
        isAmbiguous: true,
        reason: 'Hand too far or scale below reliable threshold'
      };
    }

    const transformX = (rawX: number): number => {
      const mirrored = orientation.mirrorX ? 1 - rawX : rawX;
      return orientation.invertHorizontalSteering ? 1 - mirrored : mirrored;
    };

    const wristX = transformX(landmarks[0].x);
    const wristY = landmarks[0].y;

    const indexExt = computeFingerExtension(landmarks, 5, 6, 7, 8, palmScale);
    const middleExt = computeFingerExtension(landmarks, 9, 10, 11, 12, palmScale);
    const ringExt = computeFingerExtension(landmarks, 13, 14, 15, 16, palmScale);
    const pinkyExt = computeFingerExtension(landmarks, 17, 18, 19, 20, palmScale);
    const thumbExt = computeThumbExtension(landmarks, palmScale);

    const fingerExts = [indexExt, middleExt, ringExt, pinkyExt];
    const extendedCount = fingerExts.filter((e) => e >= 0.62).length;
    const curledCount = fingerExts.filter((e) => e <= 0.42).length;

    // Record motion sample for dynamic gesture analysis
    this.history.push({
      timestampMs,
      wristX,
      wristY,
      palmScale,
      openFingers: extendedCount + (thumbExt >= 0.6 ? 1 : 0)
    });
    this.pruneHistory(timestampMs);

    // 1. Evaluate Dynamic Movements (Wave & Directional Swipes)
    const dynamicResult = this.detectDynamicGesture(timestampMs);
    if (dynamicResult) {
      // Dynamic WAVE (safety stop) always takes highest priority
      if (dynamicResult.gesture === 'WAVE') {
        this.activeDynamicHold = {
          classification: dynamicResult,
          expiresAtMs: timestampMs + DYNAMIC_HOLD_MS
        };
        return dynamicResult;
      }

      // Directional swipes apply when not contradicted by a strong static stop fist
      if (curledCount < 4) {
        this.activeDynamicHold = {
          classification: dynamicResult,
          expiresAtMs: timestampMs + DYNAMIC_HOLD_MS
        };
        return dynamicResult;
      }
    }

    if (this.activeDynamicHold && timestampMs <= this.activeDynamicHold.expiresAtMs) {
      return this.activeDynamicHold.classification;
    }
    this.activeDynamicHold = null;

    // 2. Evaluate Static Gestures with Margin Scoring
    const candidates: GestureScore[] = [];

    // A) OPEN PALM -> STOP (4+ main fingers clearly extended)
    const avgFourExt = (indexExt + middleExt + ringExt + pinkyExt) / 4;
    if (extendedCount >= 4 || (extendedCount === 3 && avgFourExt > 0.72)) {
      const palmScore = clamp01(0.55 + avgFourExt * 0.42 + thumbExt * 0.05);
      candidates.push({
        gesture: 'OPEN_PALM',
        label: GESTURE_LABELS.OPEN_PALM,
        command: 'STOP',
        confidence: palmScore,
        reason: `${extendedCount}/4 fingers open — safety hold`
      });
    }

    // B) CLOSED FIST -> STOP (all 4 fingers curled and thumb tucked)
    const avgCurl = 1 - avgFourExt;
    if (curledCount === 4 && thumbExt < 0.56) {
      const fistScore = clamp01(0.58 + avgCurl * 0.34 + (1 - thumbExt) * 0.1);
      candidates.push({
        gesture: 'CLOSED_FIST',
        label: GESTURE_LABELS.CLOSED_FIST,
        command: 'STOP',
        confidence: fistScore,
        reason: 'Closed fist — brake lock'
      });
    }

    // C) THUMBS UP / DOWN -> FORWARD / BACKWARD
    const thumbDx = transformX(landmarks[4].x) - transformX(landmarks[2].x);
    const thumbDy = landmarks[4].y - landmarks[2].y;
    const thumbMag = Math.hypot(thumbDx, thumbDy);
    if (curledCount >= 3 && thumbExt >= 0.58 && thumbMag > 1e-4) {
      const verticalDominance = Math.abs(thumbDy) / (Math.abs(thumbDx) + 1e-5);
      if (verticalDominance > 1.25) {
        const axisPurity = clamp01((verticalDominance - 1.25) / 1.8);
        const conf = clamp01(0.62 + thumbExt * 0.22 + axisPurity * 0.16);
        if (thumbDy < 0) {
          candidates.push({
            gesture: 'THUMBS_UP',
            label: GESTURE_LABELS.THUMBS_UP,
            command: 'FORWARD',
            confidence: conf,
            reason: 'Thumbs up — forward drive'
          });
        } else {
          candidates.push({
            gesture: 'THUMBS_DOWN',
            label: GESTURE_LABELS.THUMBS_DOWN,
            command: 'BACKWARD',
            confidence: conf,
            reason: 'Thumbs down — reverse drive'
          });
        }
      }
    }

    // D) DIRECTIONAL INDEX POINTING -> UP / DOWN / LEFT / RIGHT
    const otherThreeCurl = 1 - (middleExt + ringExt + pinkyExt) / 3;
    const idxDx = transformX(landmarks[8].x) - transformX(landmarks[5].x);
    const idxDy = landmarks[8].y - landmarks[5].y;
    const idxMag = Math.hypot(idxDx, idxDy);

    let pointerVector: { dx: number; dy: number } | undefined;
    if (
      indexExt >= 0.62 &&
      middleExt < 0.5 &&
      ringExt < 0.48 &&
      pinkyExt < 0.48 &&
      idxMag > 1e-4
    ) {
      pointerVector = { dx: idxDx / idxMag, dy: idxDy / idxMag };
      const absX = Math.abs(idxDx);
      const absY = Math.abs(idxDy);
      const axisRatio = Math.max(absX, absY) / (Math.min(absX, absY) + 1e-5);

      // Guard against diagonal ~45 deg ambiguity: require >= 1.35 axis ratio
      if (axisRatio >= 1.35) {
        const axisClarity = clamp01((axisRatio - 1.35) / 1.7);
        const conf = clamp01(
          0.55 + indexExt * 0.2 + otherThreeCurl * 0.15 + axisClarity * 0.12
        );

        if (absX > absY) {
          if (idxDx < 0) {
            candidates.push({
              gesture: 'POINT_LEFT',
              label: GESTURE_LABELS.POINT_LEFT,
              command: 'LEFT',
              confidence: conf,
              reason: 'Index pointing left'
            });
          } else {
            candidates.push({
              gesture: 'POINT_RIGHT',
              label: GESTURE_LABELS.POINT_RIGHT,
              command: 'RIGHT',
              confidence: conf,
              reason: 'Index pointing right'
            });
          }
        } else if (idxDy < 0) {
          candidates.push({
            gesture: 'POINT_UP',
            label: GESTURE_LABELS.POINT_UP,
            command: 'FORWARD',
            confidence: conf,
            reason: 'Index pointing forward/up'
          });
        } else {
          candidates.push({
            gesture: 'POINT_DOWN',
            label: GESTURE_LABELS.POINT_DOWN,
            command: 'BACKWARD',
            confidence: conf,
            reason: 'Index pointing reverse/down'
          });
        }
      }
    }

    if (candidates.length === 0) {
      return {
        gesture: 'AMBIGUOUS',
        label: GESTURE_LABELS.AMBIGUOUS,
        kind: 'NONE',
        command: 'STOP',
        confidence: clamp01(landmarkConfidence * 0.4),
        secondBestConfidence: 0,
        isAmbiguous: true,
        reason: 'Unrecognized or diagonal posture — holding STOP',
        pointerVector
      };
    }

    candidates.sort((a, b) => b.confidence - a.confidence);
    const best = candidates[0];
    const second = candidates[1];
    const secondConf = second ? second.confidence : 0;
    const margin = best.confidence - secondConf;

    // Incorporate MediaPipe's hand presence score lightly
    const fusedConfidence = clamp01(best.confidence * (0.75 + 0.25 * clamp01(landmarkConfidence)));

    // If two conflicting commands are nearly tied, treat as ambiguous safety stop
    if (second && second.command !== best.command && margin < 0.12) {
      return {
        gesture: 'AMBIGUOUS',
        label: GESTURE_LABELS.AMBIGUOUS,
        kind: 'NONE',
        command: 'STOP',
        confidence: fusedConfidence,
        secondBestConfidence: secondConf,
        isAmbiguous: true,
        reason: `Ambiguous between ${best.label} and ${second.label}`,
        pointerVector
      };
    }

    return {
      gesture: best.gesture,
      label: best.label,
      kind: 'STATIC',
      command: best.command,
      confidence: fusedConfidence,
      secondBestConfidence: secondConf,
      isAmbiguous: false,
      reason: best.reason,
      pointerVector
    };
  }

  private pruneHistory(nowMs: number): void {
    const cutoff = nowMs - MAX_HISTORY_MS;
    while (this.history.length > 0 && this.history[0].timestampMs < cutoff) {
      this.history.shift();
    }
  }

  private detectDynamicGesture(nowMs: number): GestureClassification | null {
    if (this.history.length < 6) return null;

    const latest = this.history[this.history.length - 1];
    const avgScale =
      this.history.reduce((acc, s) => acc + s.palmScale, 0) / this.history.length;
    if (avgScale < MIN_PALM_SCALE) return null;

    // A) Wave detection: oscillatory X motion with >= 2 clear direction reversals
    const openSamples = this.history.filter((s) => s.openFingers >= 3);
    if (openSamples.length >= 6) {
      const xs = openSamples.map((s) => s.wristX);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const spanNorm = (maxX - minX) / avgScale;

      if (spanNorm >= 0.65) {
        let reversals = 0;
        let lastDir = 0;
        let anchorX = xs[0];
        const stepThreshold = avgScale * 0.16;

        for (let i = 1; i < xs.length; i++) {
          const diff = xs[i] - anchorX;
          if (Math.abs(diff) >= stepThreshold) {
            const dir = diff > 0 ? 1 : -1;
            if (lastDir !== 0 && dir !== lastDir) {
              reversals++;
            }
            lastDir = dir;
            anchorX = xs[i];
          }
        }

        if (reversals >= 2) {
          const conf = clamp01(0.76 + Math.min(0.2, (reversals - 2) * 0.08 + (spanNorm - 0.65) * 0.15));
          return {
            gesture: 'WAVE',
            label: GESTURE_LABELS.WAVE,
            kind: 'DYNAMIC',
            command: 'STOP',
            confidence: conf,
            secondBestConfidence: 0,
            isAmbiguous: false,
            reason: `Dynamic wave detected (${reversals} reversals) — halt`
          };
        }
      }
    }

    // B) Directional Swipe detection over the recent 260ms window
    const swipeWindowStart = nowMs - 280;
    const recent = this.history.filter((s) => s.timestampMs >= swipeWindowStart);
    if (recent.length >= 4) {
      const first = recent[0];
      const dtSec = (latest.timestampMs - first.timestampMs) / 1000;
      if (dtSec >= 0.09) {
        const netDx = latest.wristX - first.wristX;
        const netDy = latest.wristY - first.wristY;
        const netDist = Math.hypot(netDx, netDy);

        let pathLen = 0;
        for (let i = 1; i < recent.length; i++) {
          pathLen += Math.hypot(
            recent[i].wristX - recent[i - 1].wristX,
            recent[i].wristY - recent[i - 1].wristY
          );
        }

        const linearity = pathLen > 1e-5 ? netDist / pathLen : 0;
        const speedNorm = netDist / avgScale / dtSec; // palm-scales per second

        // Require crisp fast unidirectional swipe (not slow hand repositioning)
        if (speedNorm >= 2.2 && linearity >= 0.82 && netDist / avgScale >= 0.45) {
          const vx = netDx / avgScale / dtSec;
          const vy = netDy / avgScale / dtSec;
          const absX = Math.abs(netDx);
          const absY = Math.abs(netDy);
          const axisRatio = Math.max(absX, absY) / (Math.min(absX, absY) + 1e-5);

          if (axisRatio >= 1.45) {
            const conf = clamp01(0.76 + Math.min(0.2, (speedNorm - 2.2) * 0.08));
            if (absX > absY) {
              const gesture: GestureId = netDx < 0 ? 'SWIPE_LEFT' : 'SWIPE_RIGHT';
              const command: VehicleCommand = netDx < 0 ? 'LEFT' : 'RIGHT';
              return {
                gesture,
                label: GESTURE_LABELS[gesture],
                kind: 'DYNAMIC',
                command,
                confidence: conf,
                secondBestConfidence: 0,
                isAmbiguous: false,
                reason: `Dynamic ${command.toLowerCase()} sweep`,
                velocityVector: { vx, vy }
              };
            } else {
              const gesture: GestureId = netDy < 0 ? 'SWIPE_UP' : 'SWIPE_DOWN';
              const command: VehicleCommand = netDy < 0 ? 'FORWARD' : 'BACKWARD';
              return {
                gesture,
                label: GESTURE_LABELS[gesture],
                kind: 'DYNAMIC',
                command,
                confidence: conf,
                secondBestConfidence: 0,
                isAmbiguous: false,
                reason: `Dynamic ${command.toLowerCase()} sweep`,
                velocityVector: { vx, vy }
              };
            }
          }
        }
      }
    }

    return null;
  }
}
