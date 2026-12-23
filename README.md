# Orbit

A procedural Earth, an orbiting Moon and a fictional Saturn-like ring, lit by one Sun. Everything you see is generated in the browser: there are no image textures, models or CDN requests.

Built with TypeScript, Vite and Three.js 0.188.0 (`WebGPURenderer` with its WebGL 2 fallback, shaders in TSL).

## Run

Needs Node 20.19 or newer (CI uses 22).

```sh
npm install
npm run dev       # development server with live reload
npm run build     # type-check and build into dist/
npm run preview   # serve the built site locally
```

## Deploy to GitHub Pages

`.github/workflows/deploy.yml` builds and publishes the site on every push to `main`.

1. Create a repository on GitHub and push this project to its `main` branch.
2. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push again, or run the workflow by hand from the **Actions** tab.

`base` in `vite.config.ts` is `./`, so assets load from any repository subpath.

## Change the theme

Every interface colour is a CSS custom property in [`src/theme.css`](src/theme.css), each with a comment saying what it changes. Edit a value and save; the dev server updates straight away. Eight-digit values such as `#0b1a3ad9` carry opacity in the last two digits. `--orbit-line` takes six digits only, because the 3D view reads it.

The colours of the planet, Moon, sky and ring are part of the shaders in `src/scene/`, not the theme.

## Controls

| Action | Desktop | Touch |
| --- | --- | --- |
| Look around | Drag | One-finger drag |
| Zoom / pan | Wheel / right-drag | Not available, by design |
| Focus | Earth and Moon buttons, or the Moon marker | Same |
| Pause | Space | Pause button |
| Faster / slower | Arrow up / down | Buttons |
| Reset date and speed | R | Reset button |

The clock starts at the current time, and 1x is real time. The speeds are 1x, 500x, 1000x and 2000x. With reduced motion switched on in the operating system, it starts paused.

### Eclipses

Sun and Moon positions follow simplified astronomical formulas, so eclipses happen near their real dates. Even at 2000x they are months apart, so add `?date=` to the address to jump to one:

- `?date=2027-08-02T10:20:00Z`: total solar eclipse (look at Earth from the Sun's side)
- `?date=2028-12-31T16:52:00Z`: total lunar eclipse (focus the Moon)

Reset returns to the date the page started with.

## Quality and performance

**Low** and **High** change the number of ring particles, the noise detail of Earth and Moon and the pixel ratio (never above 2). Touch devices start on Low. If frames stay slow the app lowers the resolution on its own.

To stay fast, the scene draws straight to the screen: each material tone maps itself, the Sun's glow is painted rather than post-processed, clouds are part of the ground shader, and stars are points.

## Layout

| Path | Contents |
| --- | --- |
| `src/main.ts` | Start-up and frame loop |
| `src/clock.ts`, `src/ephemeris.ts` | Simulation time and where things are |
| `src/camera.ts`, `src/ui.ts`, `src/moonLabel.ts` | Camera, control panel, Moon marker |
| `src/scene/` | Earth, Moon, ring, sky, orbit line, eclipse shadows |

Surface noise is baked into cube maps on the GPU at start-up (and again when quality changes). That avoids seams at the poles and keeps each frame cheap. The Sun is a single direction vector shared by all the custom shaders, not a Three.js light object.

## Font

[Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans) (SIL Open Font License), bundled from the `@fontsource/pixelify-sans` package.
