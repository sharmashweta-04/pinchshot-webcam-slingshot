import { HandLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision';
import { type Body } from 'matter-js';
import {
  CameraController,
  type CoverTransform,
  computeCoverTransform,
  videoNormToScreen,
} from './camera.ts';
import {
  PINCH_RELEASE_THRESHOLD,
  PINCH_START_THRESHOLD,
  type PinchDebugInfo,
} from './pinchDetector.ts';
import {
  type BlockEntity,
  type BreakEvent,
  GROUND_HEIGHT,
  PROJECTILE_RADIUS,
  type TargetEntity,
} from './physics.ts';
import {
  GRAB_RADIUS_PX,
  MIN_PULL_CANCEL_PX,
  type SlingshotSnapshot,
} from './slingshot.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  lifeMs: number;
  maxLifeMs: number;
}

interface ScorePopup {
  x: number;
  y: number;
  text: string;
  color: string;
  lifeMs: number;
  maxLifeMs: number;
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private viewportWidth = 0;
  private viewportHeight = 0;
  private dpr = 1;
  private particles: Particle[] = [];
  private popups: ScorePopup[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D rendering context.');
    }
    this.ctx = context;
    this.resize();
  }

  resize(): void {
    this.viewportWidth = window.innerWidth;
    this.viewportHeight = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.max(1, Math.floor(this.viewportWidth * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.viewportHeight * this.dpr));
    this.canvas.style.width = `${this.viewportWidth}px`;
    this.canvas.style.height = `${this.viewportHeight}px`;
  }

  getViewport(): { width: number; height: number } {
    return { width: this.viewportWidth, height: this.viewportHeight };
  }

  renderWebcamFrame(camera: CameraController): CoverTransform | null {
    const { ctx, viewportWidth, viewportHeight, dpr } = this;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);

    if (!camera.isReady()) {
      this.drawFallbackBackground();
      return null;
    }

    const video = camera.getVideoElement();
    const transform = computeCoverTransform(
      video.videoWidth,
      video.videoHeight,
      viewportWidth,
      viewportHeight,
    );

    ctx.save();
    // Mirror horizontally around the viewport so movement matches a physical mirror.
    ctx.translate(viewportWidth, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(
      video,
      transform.offsetX,
      transform.offsetY,
      transform.drawWidth,
      transform.drawHeight,
    );
    ctx.restore();

    // Subtle atmospheric vignette so foreground game elements pop cleanly.
    const vignette = ctx.createRadialGradient(
      viewportWidth * 0.5,
      viewportHeight * 0.5,
      Math.min(viewportWidth, viewportHeight) * 0.3,
      viewportWidth * 0.5,
      viewportHeight * 0.5,
      Math.max(viewportWidth, viewportHeight) * 0.75,
    );
    vignette.addColorStop(0, 'rgba(11, 16, 27, 0.08)');
    vignette.addColorStop(1, 'rgba(11, 16, 27, 0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);

    return transform;
  }

  renderHandLandmarks(
    landmarks: NormalizedLandmark[],
    transform: CoverTransform,
  ): void {
    if (landmarks.length < 21) return;

    const { ctx } = this;
    const points = landmarks.map((lm) => videoNormToScreen(lm.x, lm.y, transform));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(56, 239, 210, 0.85)';
    ctx.lineWidth = 2.5;

    ctx.beginPath();
    for (const connection of HandLandmarker.HAND_CONNECTIONS) {
      const start = points[connection.start];
      const end = points[connection.end];
      if (!start || !end) continue;
      ctx.moveTo(start.x, start.y);
      ctx.lineTo(end.x, end.y);
    }
    ctx.stroke();

    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const isPinchTip = i === 4 || i === 8;
      const radius = isPinchTip ? 6 : 4;

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(11, 16, 27, 0.85)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = isPinchTip ? '#ffd166' : '#38efd2';
      ctx.fill();
    }

    ctx.restore();
  }

  renderWorld(
    slingshot: SlingshotSnapshot,
    projectile: Body | null,
    blocks: Iterable<BlockEntity>,
    targets: Iterable<TargetEntity>,
  ): void {
    const { ctx, viewportWidth, viewportHeight } = this;
    const groundTop = viewportHeight - GROUND_HEIGHT;

    ctx.save();

    // Ground platform (translucent so mirrored webcam stays visible behind).
    const groundGrad = ctx.createLinearGradient(0, groundTop, 0, viewportHeight);
    groundGrad.addColorStop(0, 'rgba(34, 84, 61, 0.92)');
    groundGrad.addColorStop(0.22, 'rgba(46, 36, 28, 0.94)');
    groundGrad.addColorStop(1, 'rgba(24, 19, 15, 0.97)');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, groundTop, viewportWidth, GROUND_HEIGHT);

    ctx.fillStyle = 'rgba(110, 231, 183, 0.45)';
    ctx.fillRect(0, groundTop, viewportWidth, 3);

    for (const block of blocks) {
      this.drawBlock(block);
    }

    for (const target of targets) {
      this.drawTarget(target);
    }

    const anchor = slingshot.anchor;
    const baseY = groundTop;
    const leftFork = { x: anchor.x - 16, y: anchor.y - 6 };
    const rightFork = { x: anchor.x + 16, y: anchor.y - 6 };

    // Subtle 80px grab zone ring when ready to grab.
    if (slingshot.state === 'ready') {
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, GRAB_RADIUS_PX, 0, Math.PI * 2);
      ctx.strokeStyle = slingshot.canGrabHover
        ? 'rgba(255, 209, 102, 0.65)'
        : 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = slingshot.canGrabHover ? 2.5 : 1.5;
      ctx.setLineDash([6, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Back fork prong & back elastic band.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#6b4226';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(anchor.x, baseY);
    ctx.lineTo(anchor.x, anchor.y + 34);
    ctx.lineTo(rightFork.x, rightFork.y);
    ctx.stroke();

    const bandTarget =
      slingshot.state === 'aiming' ? slingshot.pullPos : anchor;

    if (slingshot.state === 'ready' || slingshot.state === 'aiming') {
      this.drawBand(rightFork.x, rightFork.y, bandTarget.x, bandTarget.y, '#c27d38');
    }

    // Dotted trajectory preview.
    if (slingshot.trajectory.length > 0) {
      for (let i = 0; i < slingshot.trajectory.length; i++) {
        const pt = slingshot.trajectory[i];
        const alpha = Math.max(0.15, 1 - i / slingshot.trajectory.length);
        const r = Math.max(2.2, 4.5 - i * 0.08);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 232, 163, ${alpha.toFixed(2)})`;
        ctx.fill();
      }
    }

    // Cancel hint if pulled too short while aiming.
    if (
      slingshot.state === 'aiming' &&
      slingshot.pullDistance < MIN_PULL_CANCEL_PX
    ) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.9)';
      ctx.font = '600 12px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Pull farther to launch', anchor.x, anchor.y - 50);
    }

    // Projectile.
    if (projectile) {
      this.drawProjectile(projectile.position.x, projectile.position.y, projectile.angle);
    }

    // Front elastic band & front fork prong.
    if (slingshot.state === 'ready' || slingshot.state === 'aiming') {
      this.drawBand(leftFork.x, leftFork.y, bandTarget.x, bandTarget.y, '#e89d4f');
    }

    ctx.strokeStyle = '#8c5835';
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.moveTo(anchor.x, baseY);
    ctx.lineTo(anchor.x, anchor.y + 34);
    ctx.lineTo(leftFork.x, leftFork.y);
    ctx.stroke();

    // Fork tips.
    ctx.fillStyle = '#3e2723';
    for (const tip of [leftFork, rightFork]) {
      ctx.beginPath();
      ctx.arc(tip.x, tip.y, 6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  spawnBreakEffect(ev: BreakEvent): void {
    const colorMap: Record<BreakEvent['kind'], string[]> = {
      target: ['#a7f3d0', '#34d399', '#ffd166'],
      wood: ['#d97706', '#b45309', '#f59e0b'],
      stone: ['#94a3b8', '#64748b', '#cbd5e1'],
      glass: ['#bae6fd', '#7dd3fc', '#ffffff'],
    };

    const palette = colorMap[ev.kind];
    const count = ev.kind === 'target' ? 16 : 10;

    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = 1.5 + Math.random() * 4.5;
      this.particles.push({
        x: ev.x,
        y: ev.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        size: 3 + Math.random() * 4,
        color: palette[i % palette.length],
        lifeMs: 480 + Math.random() * 240,
        maxLifeMs: 720,
      });
    }

    this.popups.push({
      x: ev.x,
      y: ev.y - 12,
      text: `+${ev.points}`,
      color: ev.kind === 'target' ? '#6ee7b7' : '#fde68a',
      lifeMs: 850,
      maxLifeMs: 850,
    });
  }

  clearEffects(): void {
    this.particles = [];
    this.popups = [];
  }

  updateAndRenderEffects(dtMs: number): void {
    const { ctx } = this;
    const dtScale = dtMs / 16.6667;

    ctx.save();

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.lifeMs -= dtMs;
      if (p.lifeMs <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += 0.14 * dtScale;
      p.x += p.vx * dtScale;
      p.y += p.vy * dtScale;

      ctx.globalAlpha = Math.max(0, p.lifeMs / p.maxLifeMs);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.font = '700 18px "Inter", "Segoe UI", system-ui, sans-serif';
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.lifeMs -= dtMs;
      if (pop.lifeMs <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y -= 0.7 * dtScale;

      const alpha = Math.max(0, pop.lifeMs / pop.maxLifeMs);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = 'rgba(11, 16, 27, 0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);
    }

    ctx.restore();
  }

  private drawBlock(block: BlockEntity): void {
    const { ctx } = this;
    const { position, angle } = block.body;
    const hw = block.width * 0.5;
    const hh = block.height * 0.5;
    const hpRatio = Math.max(0, block.hp / block.maxHp);

    ctx.save();
    ctx.translate(position.x, position.y);
    ctx.rotate(angle);

    if (block.material === 'wood') {
      ctx.fillStyle = '#b4743b';
      ctx.strokeStyle = '#6e4219';
    } else if (block.material === 'stone') {
      ctx.fillStyle = '#788496';
      ctx.strokeStyle = '#475569';
    } else {
      ctx.fillStyle = 'rgba(125, 211, 252, 0.62)';
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
    }

    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, block.width, block.height, 4);
    ctx.fill();
    ctx.stroke();

    // Subtle grain or highlight.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(-hw + 3, -hh + 3, Math.max(2, block.width - 6), 4);

    // Damage crack lines when below 65% HP.
    if (hpRatio < 0.65) {
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(-hw * 0.4, -hh * 0.5);
      ctx.lineTo(0, 0);
      ctx.lineTo(hw * 0.35, hh * 0.45);
      if (hpRatio < 0.35) {
        ctx.moveTo(hw * 0.3, -hh * 0.4);
        ctx.lineTo(-hw * 0.25, hh * 0.5);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawTarget(target: TargetEntity): void {
    const { ctx } = this;
    const { position, angle } = target.body;
    const r = target.radius;

    ctx.save();
    ctx.translate(position.x, position.y);
    ctx.rotate(angle);

    // Original jelly-slime target ("Mint Blob").
    const grad = ctx.createRadialGradient(-r * 0.25, -r * 0.3, r * 0.15, 0, 0, r);
    grad.addColorStop(0, '#a7f3d0');
    grad.addColorStop(0.6, '#10b981');
    grad.addColorStop(1, '#047857');

    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(236, 253, 245, 0.75)';
    ctx.stroke();

    // Little leaf/sprout on top.
    ctx.beginPath();
    ctx.ellipse(3, -r - 3, 6, 3.2, -0.45, 0, Math.PI * 2);
    ctx.fillStyle = '#6ee7b7';
    ctx.fill();

    // Eyes.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-6, -3, 4.4, 0, Math.PI * 2);
    ctx.arc(6, -3, 4.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-5.5, -3, 2.1, 0, Math.PI * 2);
    ctx.arc(6.5, -3, 2.1, 0, Math.PI * 2);
    ctx.fill();

    // Mouth.
    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (target.hp < target.maxHp * 0.75) {
      // Surprised mouth when damaged.
      ctx.arc(0, 6, 3.2, 0, Math.PI * 2);
    } else {
      ctx.arc(0, 4, 4.5, 0.15, Math.PI - 0.15);
    }
    ctx.stroke();

    ctx.restore();
  }

  private drawBand(x1: number, y1: number, x2: number, y2: number, color: string): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    ctx.stroke();
  }

  private drawProjectile(x: number, y: number, angle: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // Original glowing orb-critter projectile ("Pebble Spark").
    const grad = ctx.createRadialGradient(-5, -6, 3, 0, 0, PROJECTILE_RADIUS);
    grad.addColorStop(0, '#ffe082');
    grad.addColorStop(0.65, '#ff8f3f');
    grad.addColorStop(1, '#d84315');

    ctx.beginPath();
    ctx.arc(0, 0, PROJECTILE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.stroke();

    // Top crest.
    ctx.beginPath();
    ctx.moveTo(-4, -PROJECTILE_RADIUS + 1);
    ctx.lineTo(2, -PROJECTILE_RADIUS - 8);
    ctx.lineTo(6, -PROJECTILE_RADIUS + 2);
    ctx.closePath();
    ctx.fillStyle = '#ffd166';
    ctx.fill();

    // Eyes.
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(5, -3, 4.2, 0, Math.PI * 2);
    ctx.arc(12, -3, 3.6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#111827';
    ctx.beginPath();
    ctx.arc(6.5, -3, 2, 0, Math.PI * 2);
    ctx.arc(13, -3, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  renderPinchDebug(
    pinch: PinchDebugInfo,
    landmarks: NormalizedLandmark[] | null,
    transform: CoverTransform | null,
  ): void {
    const { ctx } = this;

    // Draw thumb-to-index bridge and smoothed pinch cursor on the canvas.
    if (landmarks && landmarks.length >= 21 && transform) {
      const thumb = videoNormToScreen(landmarks[4].x, landmarks[4].y, transform);
      const index = videoNormToScreen(landmarks[8].x, landmarks[8].y, transform);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(thumb.x, thumb.y);
      ctx.lineTo(index.x, index.y);
      ctx.strokeStyle = pinch.isPinching ? '#ffd166' : 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = pinch.isPinching ? 3 : 1.5;
      ctx.stroke();
      ctx.restore();
    }

    if (pinch.smoothedPoint) {
      this.renderPinchCursor(pinch);
    }

    // Draw top-left debug panel with ratio, hysteresis thresholds, and state.
    const boxX = 16;
    const boxY = 16;
    const boxW = 248;
    const boxH = 122;

    ctx.save();
    ctx.fillStyle = 'rgba(11, 16, 27, 0.8)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#9fb0cc';
    ctx.font = '600 11px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('PINCH DEBUG', boxX + 14, boxY + 22);

    const stateLabel =
      pinch.phase === 'pinching'
        ? 'PINCHING'
        : pinch.phase === 'lost-hold'
          ? `HOLD (${Math.ceil(pinch.holdRemainingMs)}ms)`
          : pinch.phase === 'open'
            ? 'OPEN'
            : 'NO HAND';

    const stateColor =
      pinch.phase === 'pinching'
        ? '#ffd166'
        : pinch.phase === 'lost-hold'
          ? '#ff7b54'
          : pinch.phase === 'open'
            ? '#38efd2'
            : '#94a3b8';

    ctx.fillStyle = stateColor;
    ctx.font = '700 13px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(stateLabel, boxX + 14, boxY + 44);

    const ratioText = pinch.ratio !== null ? pinch.ratio.toFixed(3) : '—';
    ctx.fillStyle = '#e6eefc';
    ctx.font = '600 13px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`ratio: ${ratioText}`, boxX + 132, boxY + 44);

    // Ratio meter bar [0 .. 1.0]
    const barX = boxX + 14;
    const barY = boxY + 58;
    const barW = boxW - 28;
    const barH = 10;

    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, barH, 5);
    ctx.fill();

    if (pinch.ratio !== null) {
      const clamped = Math.max(0, Math.min(1, pinch.ratio));
      ctx.fillStyle = pinch.isPinching ? '#ffd166' : '#38efd2';
      ctx.beginPath();
      ctx.roundRect(barX, barY, barW * clamped, barH, 5);
      ctx.fill();
    }

    // Threshold markers at 0.35 (start) and 0.50 (release)
    const startX = barX + barW * PINCH_START_THRESHOLD;
    const releaseX = barX + barW * PINCH_RELEASE_THRESHOLD;
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startX, barY - 3);
    ctx.lineTo(startX, barY + barH + 3);
    ctx.stroke();

    ctx.strokeStyle = '#ff7b54';
    ctx.beginPath();
    ctx.moveTo(releaseX, barY - 3);
    ctx.lineTo(releaseX, barY + barH + 3);
    ctx.stroke();

    ctx.fillStyle = '#9fb0cc';
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(`start < ${PINCH_START_THRESHOLD.toFixed(2)}  |  rel > ${PINCH_RELEASE_THRESHOLD.toFixed(2)}`, boxX + 14, boxY + 88);

    const ptText = pinch.smoothedPoint
      ? `pt: (${Math.round(pinch.smoothedPoint.x)}, ${Math.round(pinch.smoothedPoint.y)})`
      : 'pt: (—, —)';
    ctx.fillText(ptText, boxX + 14, boxY + 106);

    ctx.restore();
  }

  renderPinchCursor(pinch: PinchDebugInfo): void {
    if (!pinch.smoothedPoint) return;
    const { ctx } = this;
    const { x, y } = pinch.smoothedPoint;
    ctx.save();

    if (pinch.phase === 'pinching') {
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 209, 102, 0.28)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(x, y, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#ffd166';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#0b101b';
      ctx.stroke();
    } else if (pinch.phase === 'lost-hold') {
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff7b54';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(56, 239, 210, 0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawFallbackBackground(): void {
    const { ctx, viewportWidth, viewportHeight } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, viewportHeight);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(1, '#1e293b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, viewportWidth, viewportHeight);
  }
}
