export interface CameraStartOptions {
  facingMode: 'user' | 'environment';
  width?: number;
  height?: number;
  onStreamLost?: () => void;
}

export interface CameraStatus {
  active: boolean;
  facingMode: 'user' | 'environment';
  width: number;
  height: number;
  label: string;
  error?: string;
}

export class CameraService {
  private stream: MediaStream | null = null;

  public async start(
    videoElement: HTMLVideoElement,
    options: CameraStartOptions
  ): Promise<CameraStatus> {
    this.stop(videoElement);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        active: false,
        facingMode: options.facingMode,
        width: 0,
        height: 0,
        label: 'Unavailable',
        error: 'Camera API requires HTTPS or localhost / native Capacitor WebView.'
      };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: options.facingMode },
          width: { ideal: options.width ?? 640 },
          height: { ideal: options.height ?? 480 },
          frameRate: { ideal: 30, max: 60 }
        }
      });

      this.stream = stream;
      videoElement.srcObject = stream;
      videoElement.setAttribute('playsinline', 'true');
      videoElement.muted = true;

      const track = stream.getVideoTracks()[0];
      if (track && options.onStreamLost) {
        track.addEventListener('ended', () => {
          options.onStreamLost?.();
        });
      }

      await videoElement.play();

      const settings = track?.getSettings();
      return {
        active: true,
        facingMode: options.facingMode,
        width: settings?.width ?? videoElement.videoWidth ?? 640,
        height: settings?.height ?? videoElement.videoHeight ?? 480,
        label: track?.label || (options.facingMode === 'user' ? 'Front Camera' : 'Rear Camera')
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Camera permission denied or device unavailable';
      return {
        active: false,
        facingMode: options.facingMode,
        width: 0,
        height: 0,
        label: 'Error',
        error: message
      };
    }
  }

  public stop(videoElement?: HTMLVideoElement | null): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (videoElement) {
      videoElement.srcObject = null;
    }
  }
}
