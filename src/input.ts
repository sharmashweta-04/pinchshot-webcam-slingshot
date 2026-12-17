import { type PinchDebugInfo, type Point2D } from './pinchDetector.ts';

export type InputSource = 'mouse' | 'hand' | 'none';

export interface InputFrame {
  source: InputSource;
  pointer: Point2D | null;
  isDown: boolean;
  justPressed: boolean;
  justReleased: boolean;
  justCancelled: boolean;
}

export class InputManager {
  private readonly canvas: HTMLCanvasElement;
  private mousePointer: Point2D | null = null;
  private mouseDown = false;
  private pendingMousePress = false;
  private pendingMouseRelease = false;
  private pendingMouseCancel = false;
  private activePointerId: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.bindPointerEvents();
  }

  reset(): void {
    this.mouseDown = false;
    this.pendingMousePress = false;
    this.pendingMouseRelease = false;
    this.pendingMouseCancel = false;
    this.activePointerId = null;
  }

  poll(pinch: PinchDebugInfo | null): InputFrame {
    const mousePressed = this.pendingMousePress;
    const mouseReleased = this.pendingMouseRelease;
    const mouseCancelled = this.pendingMouseCancel;

    this.pendingMousePress = false;
    this.pendingMouseRelease = false;
    this.pendingMouseCancel = false;

    // Mouse control always works and takes precedence while a mouse drag is active.
    if (this.mouseDown || mousePressed || mouseReleased || mouseCancelled) {
      return {
        source: 'mouse',
        pointer: this.mousePointer ? { ...this.mousePointer } : null,
        isDown: this.mouseDown,
        justPressed: mousePressed,
        justReleased: mouseReleased,
        justCancelled: mouseCancelled,
      };
    }

    if (pinch && (pinch.smoothedPoint || pinch.justCancelled || pinch.justReleased)) {
      return {
        source: 'hand',
        pointer: pinch.smoothedPoint ? { ...pinch.smoothedPoint } : null,
        isDown: pinch.isPinching,
        justPressed: pinch.justStarted,
        justReleased: pinch.justReleased,
        justCancelled: pinch.justCancelled,
      };
    }

    return {
      source: this.mousePointer ? 'mouse' : 'none',
      pointer: this.mousePointer ? { ...this.mousePointer } : null,
      isDown: false,
      justPressed: false,
      justReleased: false,
      justCancelled: false,
    };
  }

  private bindPointerEvents(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.activePointerId = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable.
      }
      this.mousePointer = this.toCanvasPoint(e);
      this.mouseDown = true;
      this.pendingMousePress = true;
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this.mousePointer = this.toCanvasPoint(e);
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      this.mousePointer = this.toCanvasPoint(e);
      if (this.mouseDown) {
        this.mouseDown = false;
        this.pendingMouseRelease = true;
      }
      this.activePointerId = null;
    });

    this.canvas.addEventListener('pointercancel', (e) => {
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;
      if (this.mouseDown) {
        this.mouseDown = false;
        this.pendingMouseCancel = true;
      }
      this.activePointerId = null;
    });
  }

  private toCanvasPoint(e: PointerEvent): Point2D {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }
}
