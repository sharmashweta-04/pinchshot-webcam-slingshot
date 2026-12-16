export type GamePhase = 'playing' | 'won' | 'lost';

export interface GameSnapshot {
  phase: GamePhase;
  levelIndex: number;
  levelNumber: number;
  levelName: string;
  score: number;
  shotsLeft: number;
  targetsLeft: number;
  totalTargets: number;
}

export class GameState {
  private phase: GamePhase = 'playing';
  private levelIndex = 0;
  private levelNumber = 1;
  private levelName = '';
  private score = 0;
  private shotsLeft = 4;
  private targetsLeft = 0;
  private totalTargets = 0;
  private loseWaitMs = 0;
  private readonly LOSE_SETTLE_MS = 1100;

  startLevel(
    levelIndex: number,
    levelNumber: number,
    levelName: string,
    shots: number,
    totalTargets: number,
    keepScore = false,
  ): void {
    this.phase = 'playing';
    this.levelIndex = levelIndex;
    this.levelNumber = levelNumber;
    this.levelName = levelName;
    if (!keepScore) {
      this.score = 0;
    }
    this.shotsLeft = shots;
    this.targetsLeft = totalTargets;
    this.totalTargets = totalTargets;
    this.loseWaitMs = 0;
  }

  addScore(points: number): void {
    if (this.phase !== 'playing') return;
    this.score += points;
  }

  updateProgress(
    shotsLeft: number,
    targetsLeft: number,
    isOutOfShots: boolean,
    worldMoving: boolean,
    dtMs: number,
  ): GamePhase {
    this.shotsLeft = shotsLeft;
    this.targetsLeft = targetsLeft;

    if (this.phase !== 'playing') {
      return this.phase;
    }

    if (targetsLeft <= 0) {
      this.phase = 'won';
      this.score += shotsLeft * 250;
      return this.phase;
    }

    if (isOutOfShots) {
      if (worldMoving) {
        this.loseWaitMs = 0;
      } else {
        this.loseWaitMs += dtMs;
        if (this.loseWaitMs >= this.LOSE_SETTLE_MS) {
          this.phase = 'lost';
        }
      }
    } else {
      this.loseWaitMs = 0;
    }

    return this.phase;
  }

  getSnapshot(): GameSnapshot {
    return {
      phase: this.phase,
      levelIndex: this.levelIndex,
      levelNumber: this.levelNumber,
      levelName: this.levelName,
      score: this.score,
      shotsLeft: this.shotsLeft,
      targetsLeft: this.targetsLeft,
      totalTargets: this.totalTargets,
    };
  }
}
