/**
 * Keeps the frame rate up on slower machines: if frames stay slow, step down
 * antialiasing first and then resolution. It only steps down, so the picture
 * never oscillates; changing quality or reloading starts again from the top.
 */
export interface RenderLevel {
  scale: number;
  samples: number;
}

const LEVELS: RenderLevel[] = [
  { scale: 1, samples: 4 },
  { scale: 1, samples: 0 },
  { scale: 0.85, samples: 0 },
  { scale: 0.72, samples: 0 },
];
const SLOW_FRAME = 1 / 42;
const WINDOW_SECONDS = 2;
const WARM_UP_SECONDS = 3;

export function createRenderScale(apply: () => void) {
  let index = 0;
  let floor = 0;
  let elapsed = 0;
  let frames = 0;
  let warmUp = WARM_UP_SECONDS;

  return {
    get level() {
      return LEVELS[index];
    },
    /** `dense` screens do not need antialiasing; Low quality skips it too. */
    restart(antialias: boolean) {
      floor = antialias ? 0 : 1;
      index = floor;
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
        index++;
        apply();
        warmUp = 1;
      }
      elapsed = frames = 0;
    },
  };
}
