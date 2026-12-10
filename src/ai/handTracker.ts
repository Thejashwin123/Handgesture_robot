import {
  FilesetResolver,
  HandLandmarker,
  type HandLandmarkerResult
} from '@mediapipe/tasks-vision';
import type { HandDetectionResult } from '../types/control';

export interface TrackerInitStatus {
  ready: boolean;
  delegate: 'GPU' | 'CPU';
  error?: string;
}

export class OfflineHandTracker {
  private landmarker: HandLandmarker | null = null;
  private delegate: 'GPU' | 'CPU' = 'GPU';
  private initPromise: Promise<TrackerInitStatus> | null = null;

  public async init(): Promise<TrackerInitStatus> {
    if (this.landmarker) {
      return { ready: true, delegate: this.delegate };
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = this.loadModel();
    return this.initPromise;
  }

  private async loadModel(): Promise<TrackerInitStatus> {
    try {
      // Uses bundled local WASM assets inside public/wasm for 100% offline inference
      const vision = await FilesetResolver.forVisionTasks('./wasm');

      try {
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: './models/hand_landmarker.task',
            delegate: 'GPU'
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6,
          minTrackingConfidence: 0.55
        });
        this.delegate = 'GPU';
        return { ready: true, delegate: 'GPU' };
      } catch {
        // Fallback to CPU XNNPACK delegate on devices without WebGL2 float textures
        this.landmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: './models/hand_landmarker.task',
            delegate: 'CPU'
          },
          runningMode: 'VIDEO',
          numHands: 2,
          minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6,
          minTrackingConfidence: 0.55
        });
        this.delegate = 'CPU';
        return { ready: true, delegate: 'CPU' };
      }
    } catch (err) {
      this.initPromise = null;
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to initialize offline MediaPipe HandLandmarker';
      return { ready: false, delegate: this.delegate, error: message };
    }
  }

  public detectVideoFrame(
    video: HTMLVideoElement,
    timestampMs: number
  ): { hands: HandDetectionResult[]; inferenceMs: number } {
    if (!this.landmarker || video.readyState < 2) {
      return { hands: [], inferenceMs: 0 };
    }

    const t0 = performance.now();
    const raw: HandLandmarkerResult = this.landmarker.detectForVideo(
      video,
      timestampMs
    );
    const inferenceMs = performance.now() - t0;

    if (!raw.landmarks || raw.landmarks.length === 0) {
      return { hands: [], inferenceMs };
    }

    const hands: HandDetectionResult[] = raw.landmarks.map((landmarks, idx) => {
      const cat = raw.handedness?.[idx]?.[0];
      const rawName = cat?.categoryName;
      const handedness: 'Left' | 'Right' | 'Unknown' =
        rawName === 'Left' || rawName === 'Right' ? rawName : 'Unknown';
      const score = cat?.score ?? 0.85;

      return {
        landmarks,
        handedness,
        score,
        timestampMs
      };
    });

    // If multiple hands appear, prioritize the largest/closest primary operator hand
    if (hands.length > 1) {
      hands.sort((a, b) => this.palmAreaProxy(b) - this.palmAreaProxy(a));
    }

    return { hands, inferenceMs };
  }

  private palmAreaProxy(hand: HandDetectionResult): number {
    const w = hand.landmarks[0];
    const m = hand.landmarks[9];
    return Math.hypot(w.x - m.x, w.y - m.y);
  }

  public dispose(): void {
    if (this.landmarker) {
      this.landmarker.close();
      this.landmarker = null;
    }
    this.initPromise = null;
  }
}
