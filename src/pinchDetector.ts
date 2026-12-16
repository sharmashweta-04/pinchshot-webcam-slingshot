import { type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { type CoverTransform, videoNormToScreen } from './camera.ts';

export type PinchPhase = 'no-hand' | 'open' | 'pinching' | 'lost-hold';

export interface Point2D {
  x: number;
  y: number;
}

export interface PinchDebugInfo {
  phase: PinchPhase;
  isPinching: boolean;
  justStarted: boolean;
  justReleased: boolean;
  justCancelled: boolean;
  ratio: number | null;
  rawPoint: Point2D | null;
  smoothedPoint: Point2D | null;
  holdRemainingMs: number;
}

export const PINCH_START_THRESHOLD = 0.35;
export const PINCH_RELEASE_THRESHOLD = 0.50;
export const HAND_LOST_HOLD_MS = 300;

export class PinchDetector {
  private phase: PinchPhase = 'no-hand';
  private smoothedPoint: Point2D | null = null;
  private lastTimestampMs = 0;
  private handLostAtMs: number | null = null;
  private lastRatio: number | null = null;
  private releaseStreak = 0;

  reset(): void {
    this.phase = 'no-hand';
    this.smoothedPoint = null;
    this.handLostAtMs = null;
    this.lastRatio = null;
    this.releaseStreak = 0;
  }

  update(
    landmarks: NormalizedLandmark[] | null,
    videoWidth: number,
    videoHeight: number,
    transform: CoverTransform | null,
    nowMs: number,
  ): PinchDebugInfo {
    const dtSec = this.lastTimestampMs > 0 ? Math.max(0.001, (nowMs - this.lastTimestampMs) / 1000) : 1 / 60;
    this.lastTimestampMs = nowMs;

    if (!landmarks || landmarks.length < 21 || !transform || videoWidth <= 0 || videoHeight <= 0) {
      return this.handleHandLost(nowMs);
    }

    this.handLostAtMs = null;

    const thumbTip = landmarks[4];
    const indexTip = landmarks[8];
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];

    const pinchDistPx = Math.hypot(
      (thumbTip.x - indexTip.x) * videoWidth,
      (thumbTip.y - indexTip.y) * videoHeight,
    );
    const palmSizePx = Math.hypot(
      (wrist.x - middleMcp.x) * videoWidth,
      (wrist.y - middleMcp.y) * videoHeight,
    );

    const ratio = palmSizePx > 1e-3 ? pinchDistPx / palmSizePx : 1;
    this.lastRatio = ratio;

    const midNormX = (thumbTip.x + indexTip.x) * 0.5;
    const midNormY = (thumbTip.y + indexTip.y) * 0.5;
    const rawPoint = videoNormToScreen(midNormX, midNormY, transform);
    const smoothedPoint = this.smooth(rawPoint, dtSec);

    const wasPinching = this.phase === 'pinching' || this.phase === 'lost-hold';
    let isPinching: boolean;

    if (wasPinching) {
      if (ratio > PINCH_RELEASE_THRESHOLD) {
        this.releaseStreak++;
        isPinching = this.releaseStreak < 2;
      } else {
        this.releaseStreak = 0;
        isPinching = true;
      }
    } else {
      this.releaseStreak = 0;
      isPinching = ratio < PINCH_START_THRESHOLD;
    }

    const justStarted = !wasPinching && isPinching;
    const justReleased = wasPinching && !isPinching;
    this.phase = isPinching ? 'pinching' : 'open';

    return {
      phase: this.phase,
      isPinching,
      justStarted,
      justReleased,
      justCancelled: false,
      ratio,
      rawPoint,
      smoothedPoint,
      holdRemainingMs: 0,
    };
  }

  private handleHandLost(nowMs: number): PinchDebugInfo {
    const wasActive = this.phase === 'pinching' || this.phase === 'lost-hold';

    if (!wasActive) {
      this.phase = 'no-hand';
      this.smoothedPoint = null;
      this.lastRatio = null;
      return {
        phase: 'no-hand',
        isPinching: false,
        justStarted: false,
        justReleased: false,
        justCancelled: false,
        ratio: null,
        rawPoint: null,
        smoothedPoint: null,
        holdRemainingMs: 0,
      };
    }

    if (this.handLostAtMs === null) {
      this.handLostAtMs = nowMs;
    }

    const elapsedMs = nowMs - this.handLostAtMs;
    if (elapsedMs < HAND_LOST_HOLD_MS) {
      this.phase = 'lost-hold';
      return {
        phase: 'lost-hold',
        isPinching: true,
        justStarted: false,
        justReleased: false,
        justCancelled: false,
        ratio: this.lastRatio,
        rawPoint: null,
        smoothedPoint: this.smoothedPoint ? { ...this.smoothedPoint } : null,
        holdRemainingMs: Math.max(0, HAND_LOST_HOLD_MS - elapsedMs),
      };
    }

    // Hold expired: cancel without firing.
    this.phase = 'no-hand';
    this.handLostAtMs = null;
    this.smoothedPoint = null;
    this.lastRatio = null;
    return {
      phase: 'no-hand',
      isPinching: false,
      justStarted: false,
      justReleased: false,
      justCancelled: true,
      ratio: null,
      rawPoint: null,
      smoothedPoint: null,
      holdRemainingMs: 0,
    };
  }

  /**
   * Speed-adaptive exponential smoothing: damps small jitter when stationary
   * while keeping fast movements responsive with minimal lag.
   */
  private smooth(target: Point2D, dtSec: number): Point2D {
    if (!this.smoothedPoint) {
      this.smoothedPoint = { ...target };
      return { ...this.smoothedPoint };
    }

    const dx = target.x - this.smoothedPoint.x;
    const dy = target.y - this.smoothedPoint.y;
    const speedPxPerSec = Math.hypot(dx, dy) / dtSec;

    // Adaptive cutoff frequency (Hz): 7 Hz at rest -> up to 28 Hz on fast sweeps.
    const cutoffHz = Math.min(28, 7 + speedPxPerSec * 0.02);
    const tau = 1 / (2 * Math.PI * cutoffHz);
    const alpha = 1 - Math.exp(-dtSec / tau);

    this.smoothedPoint = {
      x: this.smoothedPoint.x + alpha * dx,
      y: this.smoothedPoint.y + alpha * dy,
    };
    return { ...this.smoothedPoint };
  }
}
