import type { SimClock } from './clock';
import type { Body } from './camera';

export type Toggle = 'ring' | 'clouds' | 'orbit' | 'bloom';
export type Quality = 'low' | 'high';

export interface UiActions {
  focus(body: Body): void;
  toggle(name: Toggle, on: boolean): void;
  quality(q: Quality): void;
}

const all = <T extends Element>(selector: string) => [...document.querySelectorAll<T>(selector)];
const one = <T extends Element>(selector: string) => document.querySelector<T>(selector)!;

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

const setPressed = (el: Element, on: boolean) => el.setAttribute('aria-pressed', String(on));

export function createUi(clock: SimClock, actions: UiActions, quality: Quality) {
  const panel = one<HTMLElement>('#panel');
  const date = one<HTMLElement>('#date');
  const speed = one<HTMLElement>('#speed');
  const pause = one<HTMLButtonElement>('#pause');
  const collapse = one<HTMLButtonElement>('#collapse');
  const presets = all<HTMLButtonElement>('[data-speed]');

  let shown = '';
  const refresh = () => {
    const text = `${dateFormat.format(clock.timeMs)} UTC`;
    const state = `${text}|${clock.speed}|${clock.paused}`;
    if (state === shown) return;
    shown = state;
    date.textContent = text;
    speed.textContent = clock.paused ? `${clock.speed}x (paused)` : `${clock.speed}x`;
    pause.textContent = clock.paused ? 'Play' : 'Pause';
    setPressed(pause, clock.paused);
    for (const b of presets) setPressed(b, Number(b.dataset.speed) === clock.speed);
  };

  const focusButtons = all<HTMLButtonElement>('[data-focus]');
  const focus = (body: Body) => {
    for (const b of focusButtons) setPressed(b, b.dataset.focus === body);
    actions.focus(body);
  };
  for (const b of focusButtons) b.addEventListener('click', () => focus(b.dataset.focus as Body));
  one('#moon-label').addEventListener('click', () => focus('moon'));

  for (const b of presets) b.addEventListener('click', () => clock.setSpeed(Number(b.dataset.speed)));
  pause.addEventListener('click', () => (clock.paused = !clock.paused));
  one('#slower').addEventListener('click', () => clock.step(-1));
  one('#faster').addEventListener('click', () => clock.step(1));
  one('#reset').addEventListener('click', () => clock.reset());

  for (const b of all<HTMLButtonElement>('[data-toggle]')) {
    b.addEventListener('click', () => {
      const on = b.getAttribute('aria-pressed') !== 'true';
      setPressed(b, on);
      actions.toggle(b.dataset.toggle as Toggle, on);
    });
  }

  const qualityButtons = all<HTMLButtonElement>('[data-quality]');
  const showQuality = (q: Quality) => {
    for (const b of qualityButtons) setPressed(b, b.dataset.quality === q);
  };
  showQuality(quality);
  for (const b of qualityButtons) {
    b.addEventListener('click', () => {
      const q = b.dataset.quality as Quality;
      showQuality(q);
      actions.quality(q);
    });
  }

  const setCollapsed = (collapsed: boolean) => {
    panel.classList.toggle('collapsed', collapsed);
    collapse.setAttribute('aria-expanded', String(!collapsed));
    collapse.setAttribute('aria-label', collapsed ? 'Expand control panel' : 'Collapse control panel');
    collapse.textContent = collapsed ? '+' : '–';
  };
  collapse.addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));

  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      // A button reached with Tab keeps its normal Space behaviour. One that
      // merely has focus because it was clicked does not swallow the shortcut.
      if (document.activeElement?.matches('button:focus-visible')) return;
      e.preventDefault();
      if (!e.repeat) clock.paused = !clock.paused;
    } else if (e.code === 'ArrowUp') {
      e.preventDefault();
      clock.step(1);
    } else if (e.code === 'ArrowDown') {
      e.preventDefault();
      clock.step(-1);
    } else if (e.code === 'KeyR') {
      clock.reset();
    }
  });
  // Stop the browser from "clicking" a mouse-focused button when Space is released.
  addEventListener('keyup', (e) => {
    if (e.code === 'Space' && !document.activeElement?.matches('button:focus-visible')) e.preventDefault();
  });

  panel.hidden = false;
  return { refresh, panel, setCollapsed };
}
