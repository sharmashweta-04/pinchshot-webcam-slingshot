import { type InputFrame } from './input.ts';
import { type Point2D } from './pinchDetector.ts';
import {
  PROJECTILE_FRICTION_AIR,
  PhysicsWorld,
} from './physics.ts';

export type SlingshotState = 'ready' | 'aiming' | 'flying' | 'out-of-shots';

export const MAX_SHOTS_PER_LEVEL = 4;
export const GRAB_RADIUS_PX = 80;
export const MAX_PULL_PX = 150;
export const MIN_PULL_CANCEL_PX = 18;
export const LAUNCH_POWER = 0.21;
export const RELOAD_TIMEOUT_MS = 5000;
const STOP_SPEED_THRESHOLD = 0.35;
const STOP_SUSTAIN_MS = 350;

export interface SlingshotSnapshot {
  state: SlingshotState;
  anchor: Point2D;
  pullPos: Point2D;
  shotsLeft: number;
  pullDistance: number;
  canGrabHover: boolean;
  trajectory: Point2D[];
  flightElapsedMs: number;
}

export class Slingshot {
  private readonly physics: PhysicsWorld;
  private state: SlingshotState = 'ready';
  private anchor: Point2D = { x: 200, y: 400 };
  private pullPos: Point2D = { x: 200, y: 400 };
  private shotsLeft = MAX_SHOTS_PER_LEVEL;
  private flightElapsedMs = 0;
  private lowSpeedMs = 0;
  private canGrabHover = false;

  constructor(physics: PhysicsWorld, viewportWidth: number) {
    this.physics = physics;
    this.anchor = this.computeAnchor(viewportWidth);
    this.reset(viewportWidth);
  }

  reset(viewportWidth: number, shots = MAX_SHOTS_PER_LEVEL): void {
    this.anchor = this.computeAnchor(viewportWidth);
    this.pullPos = { ...this.anchor };
    this.shotsLeft = shots;
    this.flightElapsedMs = 0;
    this.lowSpeedMs = 0;
    this.canGrabHover = false;
    this.state = shots > 0 ? 'ready' : 'out-of-shots';
    if (shots > 0) {
      this.physics.spawnProjectile(this.anchor);
    } else {
      this.physics.removeProjectile();
    }
  }

  resize(viewportWidth: number): void {
    this.anchor = this.computeAnchor(viewportWidth);
    if (this.state === 'ready') {
      this.pullPos = { ...this.anchor };
      this.physics.setProjectilePosition(this.anchor);
    }
  }

  update(
    input: InputFrame,
    dtMs: number,
    viewport: { width: number; height: number },
  ): { justLaunched: boolean; justCancelled: boolean; justReloaded: boolean } {
    let justLaunched = false;
    let justCancelled = false;
    let justReloaded = false;

    if (this.state === 'ready') {
      this.pullPos = { ...this.anchor };
      this.canGrabHover =
        input.pointer !== null &&
        Math.hypot(input.pointer.x - this.anchor.x, input.pointer.y - this.anchor.y) <= GRAB_RADIUS_PX;

      if (input.justPressed && input.pointer && this.canGrabHover) {
        this.state = 'aiming';
        this.updatePullPosition(input.pointer);
      }
    } else if (this.state === 'aiming') {
      this.canGrabHover = false;

      if (input.justCancelled || input.source === 'none') {
        this.cancelAim();
        justCancelled = true;
      } else {
        if (input.pointer) {
          this.updatePullPosition(input.pointer);
        }

        if (input.justReleased) {
          const pullDist = this.getPullDistance();
          if (pullDist < MIN_PULL_CANCEL_PX) {
            this.cancelAim();
            justCancelled = true;
          } else {
            this.launch();
            justLaunched = true;
          }
        }
      }
    } else if (this.state === 'flying') {
      this.canGrabHover = false;
      this.flightElapsedMs += dtMs;

      const projectile = this.physics.getProjectile();
      if (!projectile) {
        this.reloadOrFinish();
        justReloaded = true;
      } else {
        const pos = projectile.position;
        const speed = Math.hypot(projectile.velocity.x, projectile.velocity.y);
        if (speed < STOP_SPEED_THRESHOLD) {
          this.lowSpeedMs += dtMs;
        } else {
          this.lowSpeedMs = 0;
        }

        const offScreen =
          pos.x < -80 ||
          pos.x > viewport.width + 80 ||
          pos.y > viewport.height + 80;
        const stopped = this.lowSpeedMs >= STOP_SUSTAIN_MS;
        const timedOut = this.flightElapsedMs >= RELOAD_TIMEOUT_MS;

        if (offScreen || stopped || timedOut) {
          this.reloadOrFinish();
          justReloaded = true;
        }
      }
    } else {
      this.canGrabHover = false;
    }

    return { justLaunched, justCancelled, justReloaded };
  }

  getSnapshot(): SlingshotSnapshot {
    return {
      state: this.state,
      anchor: { ...this.anchor },
      pullPos: { ...this.pullPos },
      shotsLeft: this.shotsLeft,
      pullDistance: this.getPullDistance(),
      canGrabHover: this.canGrabHover,
      trajectory: this.getTrajectoryPoints(),
      flightElapsedMs: this.flightElapsedMs,
    };
  }

  private computeAnchor(viewportWidth: number): Point2D {
    return {
      x: Math.max(220, Math.min(320, viewportWidth * 0.24)),
      y: this.physics.getGroundTopY() - 135,
    };
  }

  private updatePullPosition(pointer: Point2D): void {
    const dx = pointer.x - this.anchor.x;
    const dy = pointer.y - this.anchor.y;
    const dist = Math.hypot(dx, dy);

    if (dist > MAX_PULL_PX && dist > 1e-6) {
      const scale = MAX_PULL_PX / dist;
      this.pullPos = {
        x: this.anchor.x + dx * scale,
        y: this.anchor.y + dy * scale,
      };
    } else {
      this.pullPos = { x: pointer.x, y: pointer.y };
    }

    // Prevent pulling the projectile below the ground plane.
    const maxY = this.physics.getGroundTopY() - 20;
    if (this.pullPos.y > maxY) {
      this.pullPos.y = maxY;
    }

    this.physics.setProjectilePosition(this.pullPos);
  }

  private getPullDistance(): number {
    return Math.hypot(this.pullPos.x - this.anchor.x, this.pullPos.y - this.anchor.y);
  }

  private cancelAim(): void {
    this.state = 'ready';
    this.pullPos = { ...this.anchor };
    this.physics.setProjectilePosition(this.anchor);
  }

  private launch(): void {
    const velocity = {
      x: (this.anchor.x - this.pullPos.x) * LAUNCH_POWER,
      y: (this.anchor.y - this.pullPos.y) * LAUNCH_POWER,
    };
    this.physics.launchProjectile(velocity);
    this.shotsLeft = Math.max(0, this.shotsLeft - 1);
    this.flightElapsedMs = 0;
    this.lowSpeedMs = 0;
    this.state = 'flying';
  }

  private reloadOrFinish(): void {
    this.flightElapsedMs = 0;
    this.lowSpeedMs = 0;
    if (this.shotsLeft > 0) {
      this.state = 'ready';
      this.pullPos = { ...this.anchor };
      this.physics.spawnProjectile(this.anchor);
    } else {
      this.state = 'out-of-shots';
      this.physics.removeProjectile();
    }
  }

  private getTrajectoryPoints(): Point2D[] {
    if (this.state !== 'aiming' || this.getPullDistance() < MIN_PULL_CANCEL_PX) {
      return [];
    }

    const points: Point2D[] = [];
    let x = this.pullPos.x;
    let y = this.pullPos.y;
    let vx = (this.anchor.x - this.pullPos.x) * LAUNCH_POWER;
    let vy = (this.anchor.y - this.pullPos.y) * LAUNCH_POWER;
    const gravity = this.physics.getGravityPerStepSq();
    const groundY = this.physics.getGroundTopY();

    for (let step = 1; step <= 96; step++) {
      vx *= 1 - PROJECTILE_FRICTION_AIR;
      vy = vy * (1 - PROJECTILE_FRICTION_AIR) + gravity;
      x += vx;
      y += vy;

      if (y > groundY) break;
      if (step % 3 === 0) {
        points.push({ x, y });
      }
    }

    return points;
  }
}
