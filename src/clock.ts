/** Simulation clock: the single source of time for everything that moves. */
export const SPEED_LADDER = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];
const MAX_STEP_SECONDS = 1;

export class SimClock {
  speed = 1;
  paused: boolean;
  timeMs: number;

  constructor(
    readonly startMs: number,
    startPaused: boolean,
  ) {
    this.timeMs = startMs;
    this.paused = startPaused;
  }

  /** `dt` is real elapsed seconds, so motion does not depend on frame rate. */
  tick(dt: number) {
    if (!this.paused) this.timeMs += Math.min(dt, MAX_STEP_SECONDS) * this.speed * 1000;
  }

  setSpeed(speed: number) {
    this.speed = Math.min(1000, Math.max(1, speed));
  }

  step(direction: 1 | -1) {
    const next =
      direction > 0
        ? SPEED_LADDER.find((s) => s > this.speed)
        : [...SPEED_LADDER].reverse().find((s) => s < this.speed);
    if (next !== undefined) this.speed = next;
  }

  reset() {
    this.timeMs = this.startMs;
    this.speed = 1;
  }

  /** Simulated days since the clock's start date. */
  get elapsedDays() {
    return (this.timeMs - this.startMs) / 86_400_000;
  }
}
