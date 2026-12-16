export type CameraStatus =
  | 'idle'
  | 'requesting'
  | 'ready'
  | 'denied'
  | 'not-found'
  | 'error';

export interface CameraState {
  status: CameraStatus;
  message: string;
  videoWidth: number;
  videoHeight: number;
}

export interface CoverTransform {
  scale: number;
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
  viewportWidth: number;
  viewportHeight: number;
}

/**
 * Computes cover-fit drawing dimensions for placing a video frame inside a
 * viewport without distortion or letterbox bars.
 */
export function computeCoverTransform(
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number,
): CoverTransform {
  if (videoWidth <= 0 || videoHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return {
      scale: 1,
      drawWidth: viewportWidth,
      drawHeight: viewportHeight,
      offsetX: 0,
      offsetY: 0,
      viewportWidth,
      viewportHeight,
    };
  }

  const scale = Math.max(viewportWidth / videoWidth, viewportHeight / videoHeight);
  const drawWidth = videoWidth * scale;
  const drawHeight = videoHeight * scale;
  const offsetX = (viewportWidth - drawWidth) / 2;
  const offsetY = (viewportHeight - drawHeight) / 2;

  return {
    scale,
    drawWidth,
    drawHeight,
    offsetX,
    offsetY,
    viewportWidth,
    viewportHeight,
  };
}

/**
 * Converts normalized raw video coordinates [0, 1]^2 into mirrored screen CSS
 * pixel coordinates aligned with the cover-fitted webcam background.
 */
export function videoNormToScreen(
  normX: number,
  normY: number,
  transform: CoverTransform,
): { x: number; y: number } {
  return {
    x: transform.offsetX + (1 - normX) * transform.drawWidth,
    y: transform.offsetY + normY * transform.drawHeight,
  };
}

export class CameraController {
  private readonly video: HTMLVideoElement;
  private stream: MediaStream | null = null;
  private state: CameraState = {
    status: 'idle',
    message: 'Allow camera access to play with hand gestures.',
    videoWidth: 0,
    videoHeight: 0,
  };
  private listeners = new Set<(state: CameraState) => void>();

  constructor() {
    this.video = document.createElement('video');
    this.video.autoplay = true;
    this.video.muted = true;
    this.video.playsInline = true;
    // Keep element in DOM offscreen-tiny so browsers consistently decode frames.
    this.video.style.position = 'fixed';
    this.video.style.width = '1px';
    this.video.style.height = '1px';
    this.video.style.opacity = '0';
    this.video.style.pointerEvents = 'none';
    document.body.appendChild(this.video);
  }

  getVideoElement(): HTMLVideoElement {
    return this.video;
  }

  getState(): CameraState {
    return { ...this.state };
  }

  isReady(): boolean {
    return (
      this.state.status === 'ready' &&
      this.video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      this.video.videoWidth > 0 &&
      this.video.videoHeight > 0
    );
  }

  onStateChange(listener: (state: CameraState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async start(): Promise<void> {
    if (this.state.status === 'requesting') return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.updateState({
        status: 'not-found',
        message: 'Camera API is unavailable in this browser context.',
        videoWidth: 0,
        videoHeight: 0,
      });
      return;
    }

    this.stopStreamOnly();
    this.updateState({
      status: 'requesting',
      message: 'Waiting for camera permission...',
      videoWidth: 0,
      videoHeight: 0,
    });

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      this.stream = stream;
      this.video.srcObject = stream;

      await this.waitForVideoReady();
      await this.video.play();

      this.updateState({
        status: 'ready',
        message: 'Camera active.',
        videoWidth: this.video.videoWidth,
        videoHeight: this.video.videoHeight,
      });
    } catch (err) {
      this.stopStreamOnly();
      this.handleCameraError(err);
    }
  }

  stop(): void {
    this.stopStreamOnly();
    this.updateState({
      status: 'idle',
      message: 'Camera stopped.',
      videoWidth: 0,
      videoHeight: 0,
    });
  }

  private stopStreamOnly(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    this.video.srcObject = null;
  }

  private waitForVideoReady(): Promise<void> {
    if (this.video.readyState >= HTMLMediaElement.HAVE_METADATA && this.video.videoWidth > 0) {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new Error('Failed to load webcam video stream.'));
      };
      const cleanup = () => {
        this.video.removeEventListener('loadedmetadata', onLoaded);
        this.video.removeEventListener('error', onError);
      };

      this.video.addEventListener('loadedmetadata', onLoaded);
      this.video.addEventListener('error', onError);
    });
  }

  private handleCameraError(err: unknown): void {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
      this.updateState({
        status: 'denied',
        message: 'Camera permission was denied. Allow camera access in your browser settings and try again.',
        videoWidth: 0,
        videoHeight: 0,
      });
      return;
    }

    if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
      this.updateState({
        status: 'not-found',
        message: 'No webcam was found on this device.',
        videoWidth: 0,
        videoHeight: 0,
      });
      return;
    }

    const detail = err instanceof Error ? err.message : 'Unable to start camera.';
    this.updateState({
      status: 'error',
      message: `Camera error: ${detail}`,
      videoWidth: 0,
      videoHeight: 0,
    });
  }

  private updateState(next: CameraState): void {
    this.state = next;
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
