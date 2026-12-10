import type {
  GestureClassification,
  NormalizedLandmark,
  StabilizerState
} from '../types/control';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],       // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8],       // Index
  [5, 9], [9, 10], [10, 11], [11, 12],  // Middle
  [9, 13], [13, 14], [14, 15], [15, 16],// Ring
  [13, 17], [17, 18], [18, 19], [19, 20],// Pinky
  [0, 17]                               // Palm base
];

const FINGERTIPS = new Set([4, 8, 12, 16, 20]);

interface OverlayPalette {
  stroke: string;
  glow: string;
  joint: string;
  reticle: string;
}

function getPalette(
  stabilizer: StabilizerState,
  classification: GestureClassification
): OverlayPalette {
  if (stabilizer.eStopLatched || stabilizer.activeCommand === 'STOP' && classification.command === 'STOP') {
    if (classification.gesture === 'WAVE' || stabilizer.eStopLatched) {
      return {
        stroke: '#ef4444',
        glow: 'rgba(239, 68, 68, 0.55)',
        joint: '#fca5a5',
        reticle: 'rgba(239, 68, 68, 0.85)'
      };
    }
  }

  if (classification.isAmbiguous || stabilizer.safetyReason === 'LOW_CONFIDENCE') {
    return {
      stroke: '#f59e0b',
      glow: 'rgba(245, 158, 11, 0.45)',
      joint: '#fde68a',
      reticle: 'rgba(245, 158, 11, 0.85)'
    };
  }

  if (stabilizer.activeCommand !== 'STOP') {
    return {
      stroke: '#10b981',
      glow: 'rgba(16, 185, 129, 0.6)',
      joint: '#a7f3d0',
      reticle: 'rgba(16, 185, 129, 0.9)'
    };
  }

  if (stabilizer.safetyReason === 'STABILIZING') {
    return {
      stroke: '#38bdf8',
      glow: 'rgba(56, 189, 248, 0.55)',
      joint: '#bae6fd',
      reticle: 'rgba(56, 189, 248, 0.85)'
    };
  }

  return {
    stroke: '#06b6d4',
    glow: 'rgba(6, 182, 212, 0.5)',
    joint: '#cffafe',
    reticle: 'rgba(6, 182, 212, 0.75)'
  };
}

/**
 * Maps normalized video coordinates [0..1] into displayed canvas pixels
 * accounting for CSS `object-fit: cover` cropping and optional horizontal mirroring.
 */
function projectLandmark(
  lm: NormalizedLandmark,
  canvasWidth: number,
  canvasHeight: number,
  videoWidth: number,
  videoHeight: number,
  mirrorX: boolean
): { x: number; y: number } {
  const vw = videoWidth || canvasWidth;
  const vh = videoHeight || canvasHeight;
  const scale = Math.max(canvasWidth / vw, canvasHeight / vh);
  const renderedW = vw * scale;
  const renderedH = vh * scale;
  const offsetX = (canvasWidth - renderedW) / 2;
  const offsetY = (canvasHeight - renderedH) / 2;

  const nx = mirrorX ? 1 - lm.x : lm.x;
  return {
    x: offsetX + nx * renderedW,
    y: offsetY + lm.y * renderedH
  };
}

export function renderHandHudOverlay(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  videoWidth: number,
  videoHeight: number,
  landmarks: NormalizedLandmark[] | null,
  mirrorX: boolean,
  stabilizer: StabilizerState,
  classification: GestureClassification
): void {
  ctx.clearRect(0, 0, canvasWidth, canvasHeight);

  if (!landmarks || landmarks.length < 21) {
    return;
  }

  const pts = landmarks.map((lm) =>
    projectLandmark(lm, canvasWidth, canvasHeight, videoWidth, videoHeight, mirrorX)
  );
  const palette = getPalette(stabilizer, classification);

  // Bounding box for corner-bracket targeting reticle
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  const pad = 22;
  minX -= pad;
  minY -= pad;
  maxX += pad;
  maxY += pad;

  ctx.save();

  // Corner-bracket reticle
  const cornerLen = Math.min(24, (maxX - minX) * 0.25, (maxY - minY) * 0.25);
  ctx.strokeStyle = palette.reticle;
  ctx.lineWidth = 2;
  ctx.beginPath();
  // Top-left
  ctx.moveTo(minX, minY + cornerLen);
  ctx.lineTo(minX, minY);
  ctx.lineTo(minX + cornerLen, minY);
  // Top-right
  ctx.moveTo(maxX - cornerLen, minY);
  ctx.lineTo(maxX, minY);
  ctx.lineTo(maxX, minY + cornerLen);
  // Bottom-right
  ctx.moveTo(maxX, maxY - cornerLen);
  ctx.lineTo(maxX, maxY);
  ctx.lineTo(maxX - cornerLen, maxY);
  // Bottom-left
  ctx.moveTo(minX + cornerLen, maxY);
  ctx.lineTo(minX, maxY);
  ctx.lineTo(minX, maxY - cornerLen);
  ctx.stroke();

  // Skeleton connections with subtle HUD glow
  ctx.shadowColor = palette.glow;
  ctx.shadowBlur = 10;
  ctx.strokeStyle = palette.stroke;
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(pts[a].x, pts[a].y);
    ctx.lineTo(pts[b].x, pts[b].y);
  }
  ctx.stroke();

  // Pointer direction vector indicator when pointing
  if (classification.pointerVector) {
    const idxTip = pts[8];
    const arrowLen = 44;
    const tx = idxTip.x + classification.pointerVector.dx * arrowLen;
    const ty = idxTip.y + classification.pointerVector.dy * arrowLen;

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(idxTip.x, idxTip.y);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    const angle = Math.atan2(ty - idxTip.y, tx - idxTip.x);
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 10 * Math.cos(angle - 0.45), ty - 10 * Math.sin(angle - 0.45));
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 10 * Math.cos(angle + 0.45), ty - 10 * Math.sin(angle + 0.45));
    ctx.stroke();
  }

  // Landmark joint nodes
  ctx.shadowBlur = 0;
  pts.forEach((p, idx) => {
    const isTip = FINGERTIPS.has(idx);
    const radius = isTip ? 5.2 : idx === 0 ? 6 : 3.4;

    ctx.fillStyle = isTip ? '#ffffff' : palette.joint;
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });

  // Stabilization progress ring around palm center (landmark 9)
  if (stabilizer.stabilizationProgress > 0 && stabilizer.stabilizationProgress < 1) {
    const palm = pts[9];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(palm.x, palm.y, 26, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(
      palm.x,
      palm.y,
      26,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * stabilizer.stabilizationProgress
    );
    ctx.stroke();
  }

  ctx.restore();
}
