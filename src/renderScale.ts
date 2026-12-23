/**
 * Keeps the frame rate up on slower machines: if frames stay slow, step down
 * the resolution. It only steps down, so the picture
 * never oscillates; changing quality or reloading starts again from the top.
 */
const LEVELS = [{ scale: 1 }, { scale: 0.85 }, { scale: 0.72 }, { scale: 0.6 }, { scale: 0.5 }];
const SLOW_FRAME = 1 / 42;
const VERY_SLOW_FRAME = 1 / 27;
const WINDOW_SECONDS = 1.5;
const WARM_UP_SECONDS = 2;

export function createRenderScale(apply: () => void) {
  let index = 0;
  let elapsed = 0;
  let frames = 0;
  let warmUp = WARM_UP_SECONDS;

  return {
    get level() {
      return LEVELS[index];
    },
    restart() {
      index = 0;
      elapsed = frames = 0;
      warmUp = WARM_UP_SECONDS;
    },
    frame(dt: number) {
      // Ignore start-up hitches and gaps from hidden tabs.
      if (dt > 0.5) return;
      if (warmUp > 0) {
        warmUp -= dt;
        return;
      }
      elapsed += dt;
      frames++;
      if (elapsed < WINDOW_SECONDS) return;
      if (elapsed / frames > SLOW_FRAME && index < LEVELS.length - 1) {
        const step = elapsed / frames > VERY_SLOW_FRAME ? 2 : 1;
        index = Math.min(LEVELS.length - 1, index + step);
        apply();
        warmUp = 1;
      }
      elapsed = frames = 0;
    },
  };
}
