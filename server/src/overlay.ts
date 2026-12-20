// Raster layer rendering: colour ramps + georeferenced PNG overlays for Leaflet.

import { PNG } from 'pngjs';
import { TerrainLayers } from './analysis.js';
import { SuitabilityResult } from './mobility.js';
import { clamp } from './math.js';

export type RampName = 'suitability' | 'slope' | 'vegetation' | 'water' | 'roughness' | 'soil' | 'relief' | 'concealment';

type RGB = [number, number, number];

const STOPS: Record<RampName, { t: number; c: RGB }[]> = {
  suitability: [
    { t: 0, c: [153, 27, 27] },      // deep red — no-go
    { t: 0.35, c: [194, 65, 12] },   // orange
    { t: 0.55, c: [202, 138, 4] },   // amber
    { t: 0.72, c: [101, 163, 13] },  // olive-green
    { t: 0.88, c: [22, 163, 74] },   // green
    { t: 1, c: [6, 148, 162] },      // teal — excellent
  ],
  slope: [
    { t: 0, c: [20, 40, 30] },
    { t: 0.2, c: [34, 100, 80] },
    { t: 0.45, c: [200, 180, 60] },
    { t: 0.7, c: [210, 110, 30] },
    { t: 1, c: [170, 20, 20] },
  ],
  vegetation: [
    { t: 0, c: [24, 24, 24] },
    { t: 0.4, c: [60, 90, 40] },
    { t: 0.7, c: [40, 120, 40] },
    { t: 1, c: [15, 90, 20] },
  ],
  water: [
    { t: 0, c: [10, 20, 30] },
    { t: 0.5, c: [20, 60, 110] },
    { t: 1, c: [40, 140, 220] },
  ],
  roughness: [
    { t: 0, c: [15, 23, 42] },
    { t: 0.4, c: [80, 70, 110] },
    { t: 0.7, c: [180, 120, 60] },
    { t: 1, c: [230, 200, 160] },
  ],
  soil: [
    { t: 0, c: [60, 50, 30] },
    { t: 0.5, c: [130, 100, 50] },
    { t: 1, c: [90, 70, 40] },
  ],
  relief: [
    { t: 0, c: [10, 20, 35] },
    { t: 0.35, c: [70, 110, 90] },
    { t: 0.6, c: [170, 160, 110] },
    { t: 0.8, c: [140, 100, 70] },
    { t: 1, c: [245, 245, 245] },
  ],
  concealment: [
    { t: 0, c: [60, 20, 20] },
    { t: 0.45, c: [110, 90, 30] },
    { t: 0.7, c: [40, 110, 60] },
    { t: 1, c: [10, 60, 30] },
  ],
};

export function rampColor(name: RampName, t: number): RGB {
  const stops = STOPS[name];
  const x = Math.max(0, Math.min(1, t));
  for (let i = 1; i < stops.length; i++) {
    if (x <= stops[i].t) {
      const a = stops[i - 1];
      const b = stops[i];
      const f = (x - a.t) / Math.max(1e-6, b.t - a.t);
      return [
        Math.round(a.c[0] + (b.c[0] - a.c[0]) * f),
        Math.round(a.c[1] + (b.c[1] - a.c[1]) * f),
        Math.round(a.c[2] + (b.c[2] - a.c[2]) * f),
      ];
    }
  }
  return stops[stops.length - 1].c;
}

/** Render a float layer (0..1 expected) to a transparent PNG data URL. */
export function renderLayerPng(
  layer: Float32Array,
  w: number,
  h: number,
  ramp: RampName,
  opts: { min?: number; max?: number; opacity?: number; gamma?: number; maskBelow?: number } = {}
): string {
  const min = opts.min ?? 0;
  const max = opts.max ?? 1;
  const alphaScale = Math.round((opts.opacity ?? 0.85) * 255);
  const gamma = opts.gamma ?? 1;
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    const raw = (layer[i] - min) / Math.max(1e-9, max - min);
    const t = Math.pow(Math.max(0, Math.min(1, raw)), gamma);
    const [r, g, b] = rampColor(ramp, t);
    const o = i * 4;
    png.data[o] = r;
    png.data[o + 1] = g;
    png.data[o + 2] = b;
    if (opts.maskBelow !== undefined && layer[i] < opts.maskBelow) {
      png.data[o + 3] = 0;
    } else {
      png.data[o + 3] = alphaScale;
    }
  }
  return `data:image/png;base64,${PNG.sync.write(png, { colorType: 6 }).toString('base64')}`;
}

/** Suitability overlay: constraint-first alpha so imagery remains readable. */
export function renderSuitabilityPng(suit: SuitabilityResult, opacity = 0.72): string {
  const { w, h, score, mobilityClass } = suit;
  const png = new PNG({ width: w, height: h });
  const baseAlpha = Math.round(opacity * 255);
  for (let i = 0; i < w * h; i++) {
    const t = score[i] / 100;
    const [r, g, b] = rampColor('suitability', t);
    const o = i * 4;
    png.data[o] = r;
    png.data[o + 1] = g;
    png.data[o + 2] = b;
    if (mobilityClass[i] === 0) {
      // No-go: hatched red, strongest visual weight.
      const x = i % w;
      const y = (i / w) | 0;
      png.data[o] = 168;
      png.data[o + 1] = 30;
      png.data[o + 2] = 34;
      png.data[o + 3] = (x + y) % 7 < 3 ? baseAlpha : Math.round(baseAlpha * 0.5);
    } else {
      // Good ground stays translucent; marginal ground becomes more solid.
      const constraint = 1 - t; // 0 = excellent, 1 = poor
      const alpha = 0.16 + Math.pow(constraint, 1.5) * 0.62;
      png.data[o + 3] = Math.round(clamp(alpha, 0, 1) * baseAlpha);
    }
  }
  return `data:image/png;base64,${PNG.sync.write(png, { colorType: 6 }).toString('base64')}`;
}

/** Utility: encode raw RGB mosaic as a data URL (used for the "raw imagery" toggle). */
export function rgbToPng(rgb: Uint8Array, w: number, h: number, alpha = 255): string {
  const png = new PNG({ width: w, height: h });
  for (let i = 0; i < w * h; i++) {
    png.data[i * 4] = rgb[i * 3];
    png.data[i * 4 + 1] = rgb[i * 3 + 1];
    png.data[i * 4 + 2] = rgb[i * 3 + 2];
    png.data[i * 4 + 3] = alpha;
  }
  return `data:image/png;base64,${PNG.sync.write(png, { colorType: 6 }).toString('base64')}`;
}

/** Downsampled legend samples for the UI. */
export function rampLegend(ramp: RampName, steps = 9): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const [r, g, b] = rampColor(ramp, i / (steps - 1));
    out.push(`rgb(${r},${g},${b})`);
  }
  return out;
}

/** Build the relief hillshade layer (0..1) from slope/aspect. */
export function hillshade(layers: TerrainLayers, azimuthDeg = 315, altitudeDeg = 45): Float32Array {
  const { w, h, slopeDeg, aspectDeg } = layers;
  const out = new Float32Array(w * h);
  const az = (azimuthDeg * Math.PI) / 180;
  const alt = (altitudeDeg * Math.PI) / 180;
  for (let i = 0; i < w * h; i++) {
    const slope = (slopeDeg[i] * Math.PI) / 180;
    const aspect = (aspectDeg[i] * Math.PI) / 180;
    const shade =
      Math.sin(alt) * Math.cos(slope) + Math.cos(alt) * Math.sin(slope) * Math.cos(az - aspect);
    out[i] = Math.max(0, Math.min(1, shade * 1.15));
  }
  return out;
}
