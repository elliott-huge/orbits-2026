import type { Quality } from './ui';

export const QUALITY = {
  low: {
    pixelRatio: 1.5,
    ringCount: 2400,
    earth: { size: 512, octaves: 7, fineCoast: false },
    moon: { size: 512, craterLayers: 4 },
    bloomScale: 0.25,
  },
  high: {
    pixelRatio: 2,
    ringCount: 6000,
    earth: { size: 1024, octaves: 9, fineCoast: true },
    moon: { size: 1024, craterLayers: 6 },
    bloomScale: 0.5,
  },
} satisfies Record<Quality, unknown>;
