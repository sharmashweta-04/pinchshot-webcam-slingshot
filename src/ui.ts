import { type CameraState } from './camera.ts';
import { type GameSnapshot } from './gameState.ts';
import { type HandTrackerState } from './handTracker.ts';
import { LEVELS } from './levels.ts';

export interface UICallbacks {
  onRequestCamera: () => void;
  onRestartLevel: () => void;
  onNextLevel: () => void;
  onPlayFromStart: () => void;
  onToggleMute: () => boolean;
  onToggleDebug: () => boolean;
  onUserInteract: () => void;
}

export class UIController {
  private readonly root: HTMLElement;
  private readonly card: HTMLDivElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly mouseBtn: HTMLButtonElement;
  private readonly statusBanner: HTMLDivElement;
  private readonly statusPill: HTMLDivElement;
  private readonly hudBar: HTMLDivElement;
  private readonly levelValue: HTMLElement;
  private readonly scoreValue: HTMLElement;
  private readonly shotsValue: HTMLElement;
  private readonly targetsValue: HTMLElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly debugBtn: HTMLButtonElement;
  private readonly resultCard: HTMLDivElement;
  private readonly resultTitle: HTMLHeadingElement;
  private readonly resultSummary: HTMLParagraphElement;
  private readonly nextBtn: HTMLButtonElement;
  private readonly retryBtn: HTMLButtonElement;

  private cameraState: CameraState = {
    status: 'idle',
    message: '',
    videoWidth: 0,
    videoHeight: 0,
  };
  private trackerState: HandTrackerState = {
    status: 'idle',
    message: '',
  };
  private handDetected = false;
  private mouseOnlyDismissed = false;
  private currentLevelIndex = 0;

  constructor(root: HTMLElement, callbacks: UICallbacks) {
    this.root = root;

    this.card = document.createElement('div');
    this.card.className = 'start-card';

    const title = document.createElement('h1');
    title.textContent = 'PinchShot';

    const subtitle = document.createElement('p');
    subtitle.textContent =
      'Webcam-controlled slingshot game. Clear all 3 levels by knocking down the Mint Blobs.';

    const instructions = document.createElement('div');
    instructions.className = 'instructions-list';
    instructions.innerHTML = [
      '<div><strong>Hand:</strong> Pinch thumb &amp; index near the orb, pull back, and open to fire.</div>',
      '<div><strong>Mouse:</strong> Click and drag the orb anytime — mouse control always works.</div>',
    ].join('');

    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';

    this.startBtn = document.createElement('button');
    this.startBtn.type = 'button';
    this.startBtn.className = 'primary-btn';
    this.startBtn.textContent = 'Enable Camera';
    this.startBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      callbacks.onRequestCamera();
    });

    this.mouseBtn = document.createElement('button');
    this.mouseBtn.type = 'button';
    this.mouseBtn.className = 'secondary-btn';
    this.mouseBtn.textContent = 'Play with Mouse';
    this.mouseBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      this.mouseOnlyDismissed = true;
      this.render();
    });

    btnRow.append(this.startBtn, this.mouseBtn);

    this.statusBanner = document.createElement('div');
    this.statusBanner.className = 'status-banner info hidden';

    this.statusPill = document.createElement('div');
    this.statusPill.className = 'status-pill hidden';

    // Top-right HUD bar
    this.hudBar = document.createElement('div');
    this.hudBar.className = 'hud-bar';

    const levelStat = this.makeStat('Level: ', `1/${LEVELS.length}`);
    const scoreStat = this.makeStat('Score: ', '0');
    const shotsStat = this.makeStat('Shots: ', '4');
    const targetsStat = this.makeStat('Targets: ', '0');

    this.levelValue = levelStat.value;
    this.scoreValue = scoreStat.value;
    this.shotsValue = shotsStat.value;
    this.targetsValue = targetsStat.value;

    const restartBtn = document.createElement('button');
    restartBtn.type = 'button';
    restartBtn.className = 'hud-btn';
    restartBtn.textContent = 'Restart';
    restartBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      callbacks.onRestartLevel();
    });

    this.muteBtn = document.createElement('button');
    this.muteBtn.type = 'button';
    this.muteBtn.className = 'hud-btn';
    this.muteBtn.textContent = 'Sound: On';
    this.muteBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      const muted = callbacks.onToggleMute();
      this.muteBtn.textContent = muted ? 'Sound: Off' : 'Sound: On';
    });

    this.debugBtn = document.createElement('button');
    this.debugBtn.type = 'button';
    this.debugBtn.className = 'hud-btn';
    this.debugBtn.textContent = 'Debug: Off';
    this.debugBtn.addEventListener('click', () => {
      const enabled = callbacks.onToggleDebug();
      this.debugBtn.textContent = enabled ? 'Debug: On' : 'Debug: Off';
    });

    this.hudBar.append(
      levelStat.el,
      scoreStat.el,
      shotsStat.el,
      targetsStat.el,
      restartBtn,
      this.muteBtn,
      this.debugBtn,
    );

    // Win / Lose result overlay
    this.resultCard = document.createElement('div');
    this.resultCard.className = 'result-card hidden';

    this.resultTitle = document.createElement('h2');
    this.resultSummary = document.createElement('p');

    const resultBtns = document.createElement('div');
    resultBtns.className = 'btn-row';

    this.nextBtn = document.createElement('button');
    this.nextBtn.type = 'button';
    this.nextBtn.className = 'primary-btn';
    this.nextBtn.textContent = 'Next Level';
    this.nextBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      if (this.currentLevelIndex < LEVELS.length - 1) {
        callbacks.onNextLevel();
      } else {
        callbacks.onPlayFromStart();
      }
    });

    this.retryBtn = document.createElement('button');
    this.retryBtn.type = 'button';
    this.retryBtn.className = 'secondary-btn';
    this.retryBtn.textContent = 'Replay';
    this.retryBtn.addEventListener('click', () => {
      callbacks.onUserInteract();
      callbacks.onRestartLevel();
    });

    resultBtns.append(this.nextBtn, this.retryBtn);
    this.resultCard.append(this.resultTitle, this.resultSummary, resultBtns);

    this.card.append(title, subtitle, instructions, btnRow, this.statusBanner);
    this.root.append(this.card, this.statusPill, this.hudBar, this.resultCard);
  }

  updateCameraState(state: CameraState): void {
    this.cameraState = state;
    this.render();
  }

  updateHandTrackerState(state: HandTrackerState): void {
    this.trackerState = state;
    this.render();
  }

  updateHandDetected(detected: boolean): void {
    if (this.handDetected === detected) return;
    this.handDetected = detected;
    this.render();
  }

  updateGameState(game: GameSnapshot): void {
    this.currentLevelIndex = game.levelIndex;
    this.levelValue.textContent = `${game.levelNumber}/${LEVELS.length}`;
    this.scoreValue.textContent = `${game.score}`;
    this.shotsValue.textContent = `${game.shotsLeft}`;
    this.targetsValue.textContent = `${game.targetsLeft}`;

    if (game.phase === 'playing') {
      this.resultCard.className = 'result-card hidden';
      return;
    }

    if (game.phase === 'won') {
      this.resultCard.className = 'result-card won';
      const isFinal = game.levelIndex >= LEVELS.length - 1;
      this.resultTitle.textContent = isFinal ? 'All Levels Cleared!' : `${game.levelName} Cleared!`;
      this.resultSummary.textContent = isFinal
        ? `Total Score: ${game.score} (includes ${game.shotsLeft * 250} unused shot bonus)`
        : `Score: ${game.score} (includes ${game.shotsLeft * 250} unused shot bonus)`;
      this.nextBtn.classList.remove('hidden');
      this.nextBtn.textContent = isFinal ? 'Play Again' : 'Next Level';
      this.retryBtn.textContent = 'Replay Level';
    } else {
      this.resultCard.className = 'result-card lost';
      this.resultTitle.textContent = 'Out of Shots';
      this.resultSummary.textContent = `${game.targetsLeft} target(s) remaining. Score: ${game.score}`;
      this.nextBtn.classList.add('hidden');
      this.retryBtn.textContent = 'Retry Level';
    }
  }

  private makeStat(label: string, initial: string): { el: HTMLSpanElement; value: HTMLElement } {
    const el = document.createElement('span');
    el.className = 'hud-stat';
    el.textContent = label;
    const value = document.createElement('strong');
    value.textContent = initial;
    el.appendChild(value);
    return { el, value };
  }

  private render(): void {
    const cam = this.cameraState;
    if (cam.status === 'ready') {
      this.card.classList.add('hidden');
      this.hudBar.classList.remove('hidden');
      this.renderStatusPill();
      return;
    }

    if (this.mouseOnlyDismissed) {
      this.card.classList.add('hidden');
      this.hudBar.classList.remove('hidden');
      this.statusPill.classList.add('hidden');
      return;
    }

    this.card.classList.remove('hidden');
    this.hudBar.classList.add('hidden');
    this.statusPill.classList.add('hidden');

    if (cam.status === 'requesting') {
      this.startBtn.disabled = true;
      this.startBtn.textContent = 'Starting Camera...';
      this.setBanner(cam.message, 'info');
      return;
    }

    this.startBtn.disabled = false;
    this.startBtn.textContent = cam.status === 'idle' ? 'Enable Camera' : 'Retry Camera';

    if (cam.status === 'idle') {
      this.statusBanner.classList.add('hidden');
    } else {
      this.setBanner(cam.message, 'error');
    }
  }

  private renderStatusPill(): void {
    if (this.trackerState.status === 'loading') {
      this.statusPill.textContent = this.trackerState.message;
      this.statusPill.className = 'status-pill';
      return;
    }

    if (this.trackerState.status === 'error') {
      this.statusPill.textContent = this.trackerState.message;
      this.statusPill.className = 'status-pill error';
      return;
    }

    if (this.trackerState.status === 'ready' && !this.handDetected) {
      this.statusPill.textContent = 'No hand detected — hold one hand in front of the camera (mouse works too)';
      this.statusPill.className = 'status-pill warning';
      return;
    }

    this.statusPill.classList.add('hidden');
  }

  private setBanner(text: string, variant: 'info' | 'error'): void {
    this.statusBanner.textContent = text;
    this.statusBanner.className = `status-banner ${variant}`;
  }
}
