import { Bodies, Body, Engine, Events, type IEventCollision, World } from 'matter-js';
import { type BlockMaterial, type LevelDef } from './levels.ts';
import { type Point2D } from './pinchDetector.ts';

export const FIXED_DT_MS = 1000 / 60;
export const GROUND_HEIGHT = 48;
export const PROJECTILE_RADIUS = 18;
export const PROJECTILE_FRICTION_AIR = 0.005;

export interface BlockEntity {
  id: number;
  body: Body;
  width: number;
  height: number;
  material: BlockMaterial;
  hp: number;
  maxHp: number;
}

export interface TargetEntity {
  id: number;
  body: Body;
  radius: number;
  hp: number;
  maxHp: number;
}

export interface BreakEvent {
  x: number;
  y: number;
  kind: 'target' | BlockMaterial;
  points: number;
}

export interface StepEvents {
  targetsBroken: number;
  blocksBroken: number;
  strongestImpact: number;
  breaks: BreakEvent[];
}

const MATERIAL_CONFIG: Record<
  BlockMaterial,
  { density: number; friction: number; restitution: number; maxHp: number }
> = {
  glass: { density: 0.0014, friction: 0.5, restitution: 0.1, maxHp: 32 },
  wood: { density: 0.0022, friction: 0.78, restitution: 0.08, maxHp: 68 },
  stone: { density: 0.0042, friction: 0.85, restitution: 0.05, maxHp: 135 },
};

const TARGET_IMPACT_THRESHOLD = 2.4;
const BLOCK_IMPACT_THRESHOLD = 3.6;
const SPAWN_GRACE_MS = 300;

export class PhysicsWorld {
  readonly engine: Engine;
  private ground: Body;
  private projectile: Body | null = null;
  private blocks = new Map<number, BlockEntity>();
  private targets = new Map<number, TargetEntity>();
  private viewportWidth: number;
  private viewportHeight: number;
  private spawnGraceRemainingMs = 0;

  private pendingTargetsBroken = 0;
  private pendingBlocksBroken = 0;
  private pendingStrongestImpact = 0;
  private pendingBreaks: BreakEvent[] = [];

  constructor(viewportWidth: number, viewportHeight: number) {
    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;

    this.engine = Engine.create({
      gravity: { x: 0, y: 1, scale: 0.001 },
    });

    this.ground = this.createGround(viewportWidth, viewportHeight);
    World.add(this.engine.world, this.ground);

    Events.on(this.engine, 'collisionStart', (event: IEventCollision<Engine>) => {
      this.handleCollisions(event);
    });
  }

  getGroundTopY(): number {
    return this.viewportHeight - GROUND_HEIGHT;
  }

  resize(viewportWidth: number, viewportHeight: number): void {
    const prevGroundTop = this.getGroundTopY();
    const prevOriginX = this.getStructureOriginX(this.viewportWidth);

    this.viewportWidth = viewportWidth;
    this.viewportHeight = viewportHeight;

    const newGroundTop = this.getGroundTopY();
    const newOriginX = this.getStructureOriginX(viewportWidth);
    const dx = newOriginX - prevOriginX;
    const dy = newGroundTop - prevGroundTop;

    World.remove(this.engine.world, this.ground);
    this.ground = this.createGround(viewportWidth, viewportHeight);
    World.add(this.engine.world, this.ground);

    // Keep structures grounded and aligned when the window resizes.
    if (dx !== 0 || dy !== 0) {
      for (const block of this.blocks.values()) {
        Body.translate(block.body, { x: dx, y: dy });
      }
      for (const target of this.targets.values()) {
        Body.translate(target.body, { x: dx, y: dy });
      }
    }
  }

  loadLevel(level: LevelDef): void {
    this.clearStructure();
    this.removeProjectile();

    const originX = this.getStructureOriginX(this.viewportWidth);
    const groundTop = this.getGroundTopY();

    for (const def of level.blocks) {
      const cfg = MATERIAL_CONFIG[def.material];
      const body = Bodies.rectangle(
        originX + def.dx,
        groundTop - def.dyAboveGround,
        def.width,
        def.height,
        {
          density: cfg.density,
          friction: cfg.friction,
          frictionStatic: 1.0,
          restitution: cfg.restitution,
          slop: 0.01,
          label: 'block',
        },
      );
      this.blocks.set(body.id, {
        id: body.id,
        body,
        width: def.width,
        height: def.height,
        material: def.material,
        hp: cfg.maxHp,
        maxHp: cfg.maxHp,
      });
      World.add(this.engine.world, body);
    }

    for (const def of level.targets) {
      const body = Bodies.circle(
        originX + def.dx,
        groundTop - def.dyAboveGround,
        def.radius,
        {
          density: 0.0018,
          friction: 0.72,
          frictionStatic: 1.0,
          restitution: 0.25,
          slop: 0.01,
          label: 'target',
        },
      );
      this.targets.set(body.id, {
        id: body.id,
        body,
        radius: def.radius,
        hp: 45,
        maxHp: 45,
      });
      World.add(this.engine.world, body);
    }

    this.spawnGraceRemainingMs = SPAWN_GRACE_MS;
    this.pendingTargetsBroken = 0;
    this.pendingBlocksBroken = 0;
    this.pendingStrongestImpact = 0;
    this.pendingBreaks = [];
  }

  clearStructure(): void {
    for (const block of this.blocks.values()) {
      World.remove(this.engine.world, block.body);
    }
    this.blocks.clear();

    for (const target of this.targets.values()) {
      World.remove(this.engine.world, target.body);
    }
    this.targets.clear();
  }

  spawnProjectile(pos: Point2D): Body {
    this.removeProjectile();

    const body = Bodies.circle(pos.x, pos.y, PROJECTILE_RADIUS, {
      restitution: 0.48,
      friction: 0.45,
      frictionAir: PROJECTILE_FRICTION_AIR,
      density: 0.004,
      label: 'projectile',
    });
    // Set static after creation so Matter.js records _original mass/inertia.
    Body.setStatic(body, true);

    this.projectile = body;
    World.add(this.engine.world, body);
    return body;
  }

  getProjectile(): Body | null {
    return this.projectile;
  }

  getBlocks(): IterableIterator<BlockEntity> {
    return this.blocks.values();
  }

  getTargets(): IterableIterator<TargetEntity> {
    return this.targets.values();
  }

  getTargetsLeft(): number {
    return this.targets.size;
  }

  isWorldMoving(): boolean {
    const threshold = 0.28;
    for (const block of this.blocks.values()) {
      if (Math.hypot(block.body.velocity.x, block.body.velocity.y) > threshold) {
        return true;
      }
    }
    for (const target of this.targets.values()) {
      if (Math.hypot(target.body.velocity.x, target.body.velocity.y) > threshold) {
        return true;
      }
    }
    return false;
  }

  setProjectilePosition(pos: Point2D): void {
    if (!this.projectile) return;
    Body.setPosition(this.projectile, pos);
    Body.setVelocity(this.projectile, { x: 0, y: 0 });
  }

  launchProjectile(velocity: Point2D): void {
    if (!this.projectile) return;
    Body.setStatic(this.projectile, false);
    Body.setVelocity(this.projectile, velocity);
  }

  removeProjectile(): void {
    if (this.projectile) {
      World.remove(this.engine.world, this.projectile);
      this.projectile = null;
    }
  }

  step(dtMs: number = FIXED_DT_MS): StepEvents {
    if (this.spawnGraceRemainingMs > 0) {
      this.spawnGraceRemainingMs = Math.max(0, this.spawnGraceRemainingMs - dtMs);
    }

    Engine.update(this.engine, dtMs);
    this.pruneOffScreen();

    const events: StepEvents = {
      targetsBroken: this.pendingTargetsBroken,
      blocksBroken: this.pendingBlocksBroken,
      strongestImpact: this.pendingStrongestImpact,
      breaks: this.pendingBreaks,
    };
    this.pendingTargetsBroken = 0;
    this.pendingBlocksBroken = 0;
    this.pendingStrongestImpact = 0;
    this.pendingBreaks = [];
    return events;
  }

  getGravityPerStepSq(): number {
    return this.engine.gravity.y * this.engine.gravity.scale * FIXED_DT_MS * FIXED_DT_MS;
  }

  private getStructureOriginX(viewportWidth: number): number {
    const anchorX = Math.max(140, Math.min(240, viewportWidth * 0.18));
    return Math.max(anchorX + 320, viewportWidth * 0.68);
  }

  private handleCollisions(event: IEventCollision<Engine>): void {
    if (this.spawnGraceRemainingMs > 0) return;

    for (const pair of event.pairs) {
      const { bodyA, bodyB } = pair;
      const relSpeed = Math.hypot(
        bodyA.velocity.x - bodyB.velocity.x,
        bodyA.velocity.y - bodyB.velocity.y,
      );

      this.applyImpactToBody(bodyA, bodyB, relSpeed);
      this.applyImpactToBody(bodyB, bodyA, relSpeed);
    }
  }

  private applyImpactToBody(body: Body, other: Body, relSpeed: number): void {
    const massBoost = other.isStatic
      ? 1.0
      : Math.min(2.2, Math.max(0.85, other.mass / 2.0));

    const target = this.targets.get(body.id);
    if (target) {
      if (relSpeed > TARGET_IMPACT_THRESHOLD) {
        const damage = (relSpeed - TARGET_IMPACT_THRESHOLD) * 18 * massBoost;
        target.hp -= damage;
        this.pendingStrongestImpact = Math.max(this.pendingStrongestImpact, relSpeed);
        if (target.hp <= 0) {
          this.pendingBreaks.push({
            x: target.body.position.x,
            y: target.body.position.y,
            kind: 'target',
            points: 500,
          });
          World.remove(this.engine.world, target.body);
          this.targets.delete(target.id);
          this.pendingTargetsBroken++;
        }
      }
      return;
    }

    const block = this.blocks.get(body.id);
    if (block) {
      if (relSpeed > BLOCK_IMPACT_THRESHOLD) {
        const damage = (relSpeed - BLOCK_IMPACT_THRESHOLD) * 14 * massBoost;
        block.hp -= damage;
        this.pendingStrongestImpact = Math.max(this.pendingStrongestImpact, relSpeed);
        if (block.hp <= 0) {
          this.pendingBreaks.push({
            x: block.body.position.x,
            y: block.body.position.y,
            kind: block.material,
            points: 100,
          });
          World.remove(this.engine.world, block.body);
          this.blocks.delete(block.id);
          this.pendingBlocksBroken++;
        }
      }
    }
  }

  private pruneOffScreen(): void {
    const minX = -140;
    const maxX = this.viewportWidth + 140;
    const maxY = this.viewportHeight + 140;

    for (const target of this.targets.values()) {
      const p = target.body.position;
      if (p.x < minX || p.x > maxX || p.y > maxY) {
        World.remove(this.engine.world, target.body);
        this.targets.delete(target.id);
        this.pendingTargetsBroken++;
      }
    }

    for (const block of this.blocks.values()) {
      const p = block.body.position;
      if (p.x < minX || p.x > maxX || p.y > maxY) {
        World.remove(this.engine.world, block.body);
        this.blocks.delete(block.id);
        this.pendingBlocksBroken++;
      }
    }
  }

  private createGround(width: number, height: number): Body {
    const span = Math.max(width * 2, 2400);
    return Bodies.rectangle(
      width * 0.5,
      height - GROUND_HEIGHT * 0.5,
      span,
      GROUND_HEIGHT,
      {
        isStatic: true,
        friction: 0.85,
        frictionStatic: 1.0,
        restitution: 0.15,
        label: 'ground',
      },
    );
  }
}
