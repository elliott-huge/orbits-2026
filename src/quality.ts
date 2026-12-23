import type { Quality } from './ui';

export const QUALITY = {
  low: {
    pixelRatio: 1.5,
    particles: 3000,
    earth: { size: 512, octaves: 7 },
    moon: { size: 512, craterLayers: 4 },
  },
  high: {
    pixelRatio: 2,
    particles: 9000,
    earth: { size: 1024, octaves: 9 },
    moon: { size: 1024, craterLayers: 6 },
  },
} satisfies Record<Quality, unknown>;
