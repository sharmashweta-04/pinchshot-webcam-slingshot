import {
  FilesetResolver,
  HandLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision';

export type HandTrackerStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface HandTrackerState {
  status: HandTrackerStatus;
  message: string;
}

export interface HandTrackingFrame {
  landmarks: NormalizedLandmark[] | null;
  detected: boolean;
  timestampMs: number;
}

const WASM_BASE_PATH = '/mediapipe/wasm';
const HAND_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export class HandTracker {
  private landmarker: HandLandmarker | null = null;
  private state: HandTrackerState = {
    status: 'idle',
    message: 'Hand tracking not started.',
  };
  private listeners = new Set<(state: HandTrackerState) => void>();
  private lastVideoTime = -1;
  private lastTimestampMs = -1;
  private lastFrame: HandTrackingFrame = {
    landmarks: null,
    detected: false,
    timestampMs: 0,
  };
  private initPromise: Promise<void> | null = null;

  getState(): HandTrackerState {
    return { ...this.state };
  }

  isReady(): boolean {
    return this.state.status === 'ready' && this.landmarker !== null;
  }

  onStateChange(listener: (state: HandTrackerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  async init(): Promise<void> {
    if (this.landmarker) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this.loadModel().finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  detect(video: HTMLVideoElement, nowMs: number): HandTrackingFrame {
    if (!this.landmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return this.lastFrame;
    }

    if (video.currentTime === this.lastVideoTime) {
      return this.lastFrame;
    }
    this.lastVideoTime = video.currentTime;

    const timestampMs = nowMs > this.lastTimestampMs ? nowMs : this.lastTimestampMs + 1;
    this.lastTimestampMs = timestampMs;

    const result = this.landmarker.detectForVideo(video, timestampMs);
    const hand = result.landmarks[0] ?? null;

    this.lastFrame = {
      landmarks: hand && hand.length >= 21 ? hand : null,
      detected: Boolean(hand && hand.length >= 21),
      timestampMs,
    };

    return this.lastFrame;
  }

  dispose(): void {
    this.landmarker?.close();
    this.landmarker = null;
    this.lastVideoTime = -1;
    this.lastFrame = { landmarks: null, detected: false, timestampMs: 0 };
  }

  private async loadModel(): Promise<void> {
    this.updateState({
      status: 'loading',
      message: 'Loading hand tracking model...',
    });

    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_BASE_PATH);

      try {
        this.landmarker = await this.createLandmarker(vision, 'GPU');
      } catch {
        // Fallback to CPU delegate if WebGL/GPU delegate is unavailable.
        this.landmarker = await this.createLandmarker(vision, 'CPU');
      }

      this.updateState({
        status: 'ready',
        message: 'Hand tracking ready.',
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unknown model load failure.';
      this.updateState({
        status: 'error',
        message: `Failed to load hand tracking model: ${detail}`,
      });
    }
  }

  private createLandmarker(
    vision: Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>,
    delegate: 'GPU' | 'CPU',
  ): Promise<HandLandmarker> {
    return HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate,
      },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.25,
      minHandPresenceConfidence: 0.25,
      minTrackingConfidence: 0.25,
    });
  }

  private updateState(next: HandTrackerState): void {
    this.state = next;
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
