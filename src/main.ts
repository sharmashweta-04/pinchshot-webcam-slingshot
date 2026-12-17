import './style.css';
import { SoundEngine } from './audio.ts';
import { CameraController } from './camera.ts';
import { GameState } from './gameState.ts';
import { HandTracker } from './handTracker.ts';
import { InputManager } from './input.ts';
import { LEVELS } from './levels.ts';
import { FIXED_DT_MS, PhysicsWorld } from './physics.ts';
import { PinchDetector, type PinchDebugInfo } from './pinchDetector.ts';
import { Renderer } from './renderer.ts';
import { Slingshot } from './slingshot.ts';
import { UIController } from './ui.ts';

function main(): void {
  const canvas = document.getElementById('game-canvas');
  const uiRoot = document.getElementById('ui-root');

  if (!(canvas instanceof HTMLCanvasElement) || !(uiRoot instanceof HTMLElement)) {
    throw new Error('Missing required DOM elements.');
  }

  const camera = new CameraController();
  const handTracker = new HandTracker();
  const pinchDetector = new PinchDetector();
  const renderer = new Renderer(canvas);
  const input = new InputManager(canvas);
  const audio = new SoundEngine();

  const initialViewport = renderer.getViewport();
  const physics = new PhysicsWorld(initialViewport.width, initialViewport.height);
  const slingshot = new Slingshot(physics, initialViewport.width);
  const gameState = new GameState();

  let showDebugOverlay = false;
  let lastPhase = gameState.getSnapshot().phase;
  let wasAiming = false;
  let accumulatorMs = 0;

  const startLevel = (levelIndex: number, keepScore: boolean) => {
    const level = LEVELS[levelIndex] ?? LEVELS[0];
    input.reset();
    physics.loadLevel(level);
    slingshot.reset(renderer.getViewport().width, level.shots);
    renderer.clearEffects();
    gameState.startLevel(
      levelIndex,
      level.id,
      level.name,
      level.shots,
      physics.getTargetsLeft(),
      keepScore,
    );
    lastPhase = 'playing';
    wasAiming = false;
    accumulatorMs = 0;
  };

  startLevel(0, false);

  const ui = new UIController(uiRoot, {
    onRequestCamera: () => {
      void handTracker.init();
      void camera.start();
    },
    onRestartLevel: () => {
      const idx = gameState.getSnapshot().levelIndex;
      startLevel(idx, false);
    },
    onNextLevel: () => {
      const nextIdx = Math.min(LEVELS.length - 1, gameState.getSnapshot().levelIndex + 1);
      startLevel(nextIdx, true);
    },
    onPlayFromStart: () => {
      startLevel(0, false);
    },
    onToggleMute: () => audio.toggleMute(),
    onToggleDebug: () => {
      showDebugOverlay = !showDebugOverlay;
      return showDebugOverlay;
    },
    onUserInteract: () => audio.unlock(),
  });

  canvas.addEventListener('pointerdown', () => {
    audio.unlock();
  });

  camera.onStateChange((state) => {
    ui.updateCameraState(state);
    if (state.status !== 'ready') {
      pinchDetector.reset();
    }
  });

  handTracker.onStateChange((state) => {
    ui.updateHandTrackerState(state);
  });

  window.addEventListener('resize', () => {
    renderer.resize();
    const vp = renderer.getViewport();
    physics.resize(vp.width, vp.height);
    slingshot.resize(vp.width);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'r' || e.key === 'R') {
      startLevel(gameState.getSnapshot().levelIndex, false);
    }
  });

  let lastFrameMs = performance.now();
  let noHandElapsedMs = 0;

  const loop = (nowMs: number) => {
    const frameDtMs = Math.min(50, Math.max(0, nowMs - lastFrameMs));
    lastFrameMs = nowMs;

    const transform = renderer.renderWebcamFrame(camera);
    let pinch: PinchDebugInfo | null = null;
    let handLandmarks = null;

    if (transform && camera.isReady() && handTracker.isReady()) {
      const frame = handTracker.detect(camera.getVideoElement(), nowMs);
      if (frame.detected) {
        noHandElapsedMs = 0;
        ui.updateHandDetected(true);
      } else {
        noHandElapsedMs += frameDtMs;
        if (noHandElapsedMs >= 450) {
          ui.updateHandDetected(false);
        }
      }
      handLandmarks = frame.landmarks;

      const video = camera.getVideoElement();
      pinch = pinchDetector.update(
        frame.landmarks,
        video.videoWidth,
        video.videoHeight,
        transform,
        nowMs,
      );
    } else {
      ui.updateHandDetected(false);
    }

    const inputFrame = input.poll(pinch);
    const viewport = renderer.getViewport();
    const prevSnap = gameState.getSnapshot();

    if (prevSnap.phase === 'playing') {
      const slingEvents = slingshot.update(inputFrame, frameDtMs, viewport);
      const isAimingNow = slingshot.getSnapshot().state === 'aiming';
      if (!wasAiming && isAimingNow) {
        audio.playGrab();
      }
      wasAiming = isAimingNow;

      if (slingEvents.justLaunched) {
        audio.playLaunch();
      }
    }

    accumulatorMs += frameDtMs;
    while (accumulatorMs >= FIXED_DT_MS) {
      const events = physics.step(FIXED_DT_MS);
      if (events.targetsBroken > 0) {
        gameState.addScore(events.targetsBroken * 500);
        audio.playTargetBreak();
      }
      if (events.blocksBroken > 0) {
        gameState.addScore(events.blocksBroken * 100);
        audio.playBlockBreak();
      }
      if (events.strongestImpact > 0) {
        audio.playImpact(events.strongestImpact);
      }
      for (const brk of events.breaks) {
        renderer.spawnBreakEffect(brk);
      }
      accumulatorMs -= FIXED_DT_MS;
    }

    const slingSnap = slingshot.getSnapshot();
    const currentPhase = gameState.updateProgress(
      slingSnap.shotsLeft,
      physics.getTargetsLeft(),
      slingSnap.state === 'out-of-shots',
      physics.isWorldMoving(),
      frameDtMs,
    );

    if (lastPhase === 'playing' && currentPhase !== 'playing') {
      if (currentPhase === 'won') {
        audio.playWin();
      } else {
        audio.playLose();
      }
    }
    lastPhase = currentPhase;

    ui.updateGameState(gameState.getSnapshot());

    renderer.renderWorld(
      slingSnap,
      physics.getProjectile(),
      physics.getBlocks(),
      physics.getTargets(),
    );
    renderer.updateAndRenderEffects(frameDtMs);

    if (showDebugOverlay) {
      if (handLandmarks && transform) {
        renderer.renderHandLandmarks(handLandmarks, transform);
      }
      if (pinch) {
        renderer.renderPinchDebug(pinch, handLandmarks, transform);
      }
    } else if (pinch && pinch.smoothedPoint) {
      // Subtle non-debug hand cursor dot when hand tracking is active.
      renderer.renderPinchCursor(pinch);
    }

    requestAnimationFrame(loop);
  };

  requestAnimationFrame(loop);
}

main();
