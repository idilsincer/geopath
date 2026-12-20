// Terrain intelligence: derive thematic layers from true-colour imagery + DEM.

import { BBox } from './geo.js';
import {
  boxBlur,
  clamp,
  gradientMagnitude,
  localStats,
  mapRange,
} from './math.js';
import { DemMosaic, ImageryMosaic, resampleFloat } from './tiles.js';

export interface TerrainLayers {
  w: number;
  h: number;
  bounds: BBox;
  resolutionM: number;
  imagery: { zoom: number; source: string; attribution: string; tileCount: number };
  elevation: Float32Array;
  slopeDeg: Float32Array;
  macroSlopeDeg: Float32Array;
  aspectDeg: Float32Array;
  /** 0..1 green biomass proxy (excess-green based). */
  vegetation: Float32Array;
  /** 0..1 open-water likelihood. */
  water: Float32Array;
  /** 0..1 surface roughness from image texture. */
  texture: Float32Array;
  /** 0..1 combined micro-relief / obstacle roughness. */
  roughness: Float32Array;
  /** 0..1 soft-ground / low bearing-capacity likelihood. */
  soilSoftness: Float32Array;
  /** 0..1 built-up / hard-surface likelihood. */
  builtup: Float32Array;
  /** 0..1 exposed rock / hard ground likelihood. */
  rockiness: Float32Array;
  /** 0..1 bare soil / sand. */
  bare: Float32Array;
  /** Metres to nearest non-water pixel (capped). */
  distToLandM: Float32Array;
  /** Metres to nearest water pixel (capped). */
  distToWaterM: Float32Array;
  /** Metres to nearest hard surface (built-up / paved), capped at 2 km. */
  distToHardM: Float32Array;
  classes: Uint8Array;
  classShares: Record<string, number>;
  stats: TerrainStats;
  elevationSource: { zoom: number; attribution: string; tileCount: number };
}

export const TERRAIN_CLASSES = [
  'water',
  'dense_vegetation',
  'sparse_vegetation',
  'cropland',
  'bare_soil',
  'rock',
  'builtup',
] as const;
export type TerrainClass = (typeof TERRAIN_CLASSES)[number];

export interface TerrainStats {
  elevationMin: number;
  elevationMax: number;
  elevationMean: number;
  slopeMeanDeg: number;
  slopeP95Deg: number;
  waterPct: number;
  vegetationPct: number;
  builtupPct: number;
  roughPct: number;
  reliefM: number;
}

export interface AnalysisOptions {
  /** Global multiplier for water detection sensitivity (1 = default). */
  waterSensitivity?: number;
  /** Global multiplier for vegetation sensitivity. */
  vegetationSensitivity?: number;
  /** Optional pre-fetched DEM. */
  dem?: DemMosaic;
}

export function buildTerrainLayers(
  img: ImageryMosaic,
  dem: DemMosaic,
  opts: AnalysisOptions = {}
): TerrainLayers {
  const { w, h } = img;
  const n = w * h;
  const res = img.resolutionM;
  const waterSens = opts.waterSensitivity ?? 1;
  const vegSens = opts.vegetationSensitivity ?? 1;

  // --- Imagery channels -----------------------------------------------------
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const lum = new Float32Array(n);
  const maxCh = new Float32Array(n);
  const minCh = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const R = img.rgb[i * 3] / 255;
    const G = img.rgb[i * 3 + 1] / 255;
    const B = img.rgb[i * 3 + 2] / 255;
    r[i] = R;
    g[i] = G;
    b[i] = B;
    lum[i] = 0.299 * R + 0.587 * G + 0.114 * B;
    maxCh[i] = Math.max(R, G, B);
    minCh[i] = Math.min(R, G, B);
  }

  const lumSmooth = boxBlur(lum, w, h, 2);
  const { variance: lumVar } = localStats(lum, w, h, 3);
  const gradient = gradientMagnitude(boxBlur(lum, w, h, 1), w, h);
  const { mean: gradMean } = localStats(gradient, w, h, 5);

  // --- Elevation ------------------------------------------------------------
  let elevation: Float32Array;
  if (dem.w === w && dem.h === h) {
    elevation = dem.elevation.slice();
  } else {
    elevation = resampleFloat(dem.elevation, dem.w, dem.h, w, h);
  }
  // Fill voids.
  let voidCount = 0;
  for (let i = 0; i < n; i++) if (!Number.isFinite(elevation[i])) voidCount++;
  if (voidCount > 0) {
    const mask = new Uint8Array(n);
    for (let i = 0; i < n; i++) mask[i] = Number.isFinite(elevation[i]) ? 0 : 1;
    const filled = fillVoids(elevation, mask, w, h);
    elevation = filled;
  }
  const demResRatio = Math.max(1, dem.resolutionM / Math.max(0.3, res));
  const smoothRadius = Math.min(12, Math.max(1, Math.round(demResRatio * 0.8)));
  const elevSmooth = boxBlur(elevation, w, h, smoothRadius);

  // --- Slope / aspect -------------------------------------------------------
  const slopeDeg = new Float32Array(n);
  const macroSlopeDeg = new Float32Array(n);
  const aspectDeg = new Float32Array(n);
  const slopeFrom = (src: Float32Array, step: number, out: Float32Array) => {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const x0 = Math.max(0, x - step);
        const x1 = Math.min(w - 1, x + step);
        const y0 = Math.max(0, y - step);
        const y1 = Math.min(h - 1, y + step);
        const dzdx = (src[y * w + x1] - src[y * w + x0]) / Math.max(1e-6, (x1 - x0) * res);
        const dzdy = (src[y1 * w + x] - src[y0 * w + x]) / Math.max(1e-6, (y1 - y0) * res);
        const slope = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
        out[i] = slope;
        if (out === slopeDeg) {
          const aspect = ((Math.atan2(-dzdx, dzdy) * 180) / Math.PI + 360) % 360;
          aspectDeg[i] = aspect;
        }
      }
    }
  };
  slopeFrom(elevSmooth, Math.max(1, Math.round(smoothRadius * 0.5)), slopeDeg);
  slopeFrom(boxBlur(elevation, w, h, Math.max(2, Math.round(6 / Math.max(0.5, res)))), Math.max(2, Math.round(10 / Math.max(0.5, res))), macroSlopeDeg);

  // --- Elevation residual (micro-relief) ------------------------------------
  const relief = new Float32Array(n);
  for (let i = 0; i < n; i++) relief[i] = Math.abs(elevation[i] - elevSmooth[i]);
  const reliefSmooth = boxBlur(relief, w, h, 2);
  const reliefScale = Math.max(2, res * 1.5);
  for (let i = 0; i < n; i++) relief[i] = clamp(reliefSmooth[i] / reliefScale, 0, 1);

  // --- Indices --------------------------------------------------------------
  const exG = new Float32Array(n); // excess green
  const brightness = lum;
  const sat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    exG[i] = clamp((2 * g[i] - r[i] - b[i]) * 1.6 + 0.12);
    sat[i] = maxCh[i] > 0.01 ? (maxCh[i] - minCh[i]) / maxCh[i] : 0;
  }
  const exGSmooth = boxBlur(exG, w, h, 2);
  const veg = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = clamp((exGSmooth[i] - 0.03) / 0.34) * clamp(0.35 + brightness[i] * 1.2);
    veg[i] = clamp(v * vegSens);
  }

  // Topographic depression: water sits below the local mean surface.
  const sinkRadiusPx = Math.max(3, Math.round(22 / Math.max(1, res)));
  const { mean: elevLocalMean } = localStats(boxBlur(elevation, w, h, 1), w, h, sinkRadiusPx);
  const lowness = new Float32Array(n);
  for (let i = 0; i < n; i++) lowness[i] = clamp((elevLocalMean[i] - elevation[i]) / 3.0);

  const blueIdx = new Float32Array(n);
  const waterRaw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    blueIdx[i] = (b[i] - (r[i] + g[i]) / 2) * 3.2;
    const dark = 1 - clamp((brightness[i] - 0.05) / 0.34);
    const smooth = 1 - clamp(lumVar[i] / 0.0018);
    const blueness = clamp(blueIdx[i] * 1.6 + 0.18);
    const vegSuppress = 1 - clamp(veg[i] * 1.4);
    const spectral = dark * smooth * blueness * vegSuppress * 2.2;
    // Dark, smooth, flat depressions are water even without blue reflectance
    // (turbid reservoirs, shadowed ponds, canopy-hidden lakes).
    const flat = 1 - clamp(slopeDeg[i] / 8);
    const sink = clamp((lowness[i] - 0.18) / 0.55) * flat * smooth * clamp(1 - veg[i] * 0.55);
    waterRaw[i] = clamp((spectral + sink * 1.35) * waterSens);
  }
  const waterBlurred = boxBlur(waterRaw, w, h, 1);
  const water = new Float32Array(n);
  for (let i = 0; i < n; i++) water[i] = clamp((waterBlurred[i] - 0.12) / 0.5);
  // Morphological opening (erode then dilate) suppresses one-pixel drainage
  // streaks while keeping genuine water bodies.
  openMask(water, w, h, 1);

  // Texture / built-up.
  const texture = new Float32Array(n);
  for (let i = 0; i < n; i++) texture[i] = clamp(Math.sqrt(lumVar[i]) / 0.13);
  const textureSmooth = boxBlur(texture, w, h, 2);
  const edgeDensity = new Float32Array(n);
  for (let i = 0; i < n; i++) edgeDensity[i] = clamp(gradMean[i] / 0.055);
  const builtup = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const grayish = 1 - clamp(sat[i] * 1.6);
    const midTone = 1 - clamp(Math.abs(brightness[i] - 0.42) / 0.35);
    builtup[i] = clamp(
      edgeDensity[i] * 0.55 + textureSmooth[i] * 0.25 + grayish * midTone * 0.35 - veg[i] * 0.6 - water[i] * 0.8
    );
  }

  const rockiness = new Float32Array(n);
  const bare = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const warm = clamp((r[i] - b[i]) * 2.2);
    const dry = 1 - clamp(veg[i] * 1.8);
    bare[i] = clamp((0.45 * warm + 0.4 * brightness[i] + 0.15 * (1 - sat[i])) * dry * 1.15 - water[i]);
    rockiness[i] = clamp((brightness[i] - 0.55) * 1.4 * dry * (0.5 + sat[i] * 0.5) * 0.9);
  }
  const textureBlur = boxBlur(texture, w, h, 3);

  const roughness = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    roughness[i] = clamp(textureBlur[i] * 0.55 + relief[i] * 0.45);
  }

  // --- Wetness & soft ground ------------------------------------------------
  const waterMask = new Uint8Array(n);
  const landMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    waterMask[i] = water[i] > 0.35 ? 1 : 0;
    landMask[i] = water[i] > 0.35 ? 0 : 1;
  }
  const distToWaterPx = chamferDistance(waterMask, w, h, 600 / res);
  const distToLandPx = chamferDistance(landMask, w, h, 600 / res);
  const hardMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) hardMask[i] = builtup[i] > 0.5 ? 1 : 0;
  const distToHardPx = chamferDistance(hardMask, w, h, 2000 / res);
  const distToWaterM = new Float32Array(n);
  const distToLandM = new Float32Array(n);
  const distToHardM = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    distToWaterM[i] = distToWaterPx[i] * res;
    distToLandM[i] = distToLandPx[i] * res;
    distToHardM[i] = distToHardPx[i] * res;
  }
  const wetProximity = new Float32Array(n);
  for (let i = 0; i < n; i++) wetProximity[i] = clamp(1 - distToWaterM[i] / 120);

  const soilSoftness = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const organic = clamp(veg[i] * 0.55);
    const sand = clamp((brightness[i] - 0.5) * 1.2) * bare[i];
    const flatWet = lowness[i] * clamp(1 - macroSlopeDeg[i] / 12);
    soilSoftness[i] = clamp(
      flatWet * 0.36 + wetProximity[i] * 0.26 + organic * 0.16 + sand * 0.2 + water[i] * 0.3,
      0,
      1
    );
  }

  // --- Classification -------------------------------------------------------
  const classes = new Uint8Array(n);
  const classCounts = new Array(TERRAIN_CLASSES.length).fill(0);
  for (let i = 0; i < n; i++) {
    let c = 0;
    if (water[i] > 0.45) c = 0;
    else if (builtup[i] > 0.55) c = 6;
    else if (rockiness[i] > 0.55) c = 5;
    else if (veg[i] > 0.68) c = 1;
    else if (veg[i] > 0.42) c = 2;
    else if (bare[i] > 0.42) c = 4;
    else if (veg[i] > 0.2) c = 3;
    else c = 4;
    classes[i] = c;
    classCounts[c]++;
  }
  const classShares: Record<string, number> = {};
  TERRAIN_CLASSES.forEach((name, idx) => {
    classShares[name] = Math.round((classCounts[idx] / n) * 1000) / 10;
  });

  // --- Stats ----------------------------------------------------------------
  let eMin = Infinity, eMax = -Infinity, eSum = 0;
  for (let i = 0; i < n; i++) {
    const e = elevation[i];
    if (e < eMin) eMin = e;
    if (e > eMax) eMax = e;
    eSum += e;
  }
  const slopeSorted = Array.from(slopeDeg).sort((a, b) => a - b);
  const slopeMean = slopeSorted.reduce((a, b) => a + b, 0) / n;
  const slopeP95 = slopeSorted[Math.floor(n * 0.95)] ?? 0;
  let waterN = 0, vegN = 0, builtN = 0, roughN = 0;
  for (let i = 0; i < n; i++) {
    if (classes[i] === 0) waterN++;
    if (classes[i] === 1) vegN++;
    if (classes[i] === 6) builtN++;
    if (roughness[i] > 0.6) roughN++;
  }

  return {
    w,
    h,
    bounds: img.bounds,
    resolutionM: res,
    imagery: {
      zoom: img.zoom,
      source: img.source,
      attribution: img.attribution,
      tileCount: img.tileCount,
    },
    elevation,
    slopeDeg,
    macroSlopeDeg,
    aspectDeg,
    vegetation: veg,
    water,
    texture: textureSmooth,
    roughness,
    soilSoftness,
    builtup,
    rockiness,
    bare,
    distToLandM,
    distToWaterM,
    distToHardM,
    classes,
    classShares,
    stats: {
      elevationMin: Math.round(eMin),
      elevationMax: Math.round(eMax),
      elevationMean: Math.round(eSum / n),
      slopeMeanDeg: Math.round(slopeMean * 10) / 10,
      slopeP95Deg: Math.round(slopeP95 * 10) / 10,
      waterPct: Math.round((waterN / n) * 1000) / 10,
      vegetationPct: Math.round((vegN / n) * 1000) / 10,
      builtupPct: Math.round((builtN / n) * 1000) / 10,
      roughPct: Math.round((roughN / n) * 1000) / 10,
      reliefM: Math.round(eMax - eMin),
    },
    elevationSource: {
      zoom: dem.zoom,
      attribution: dem.attribution,
      tileCount: dem.tileCount,
    },
  };
}

/** In-place grey-scale morphological opening with a 3x3 structuring element. */
function openMask(a: Float32Array, w: number, h: number, radius: number): void {
  const tmp = a.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = Infinity;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          v = Math.min(v, tmp[yy * w + xx]);
        }
      }
      a[y * w + x] = v;
    }
  }
  const eroded = a.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = -Infinity;
      for (let dy = -radius; dy <= radius; dy++) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -radius; dx <= radius; dx++) {
          const xx = Math.min(w - 1, Math.max(0, x + dx));
          v = Math.max(v, eroded[yy * w + xx]);
        }
      }
      a[y * w + x] = v;
    }
  }
}

/** Two-pass chamfer distance transform (pixels) for cells where mask=true. */
export function chamferDistance(mask: Uint8Array, w: number, h: number, capPx: number): Float32Array {
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) d[i] = mask[i] ? 0 : INF;
  const a = 1;
  const b = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let best = d[i];
      if (x > 0) best = Math.min(best, d[i - 1] + a);
      if (y > 0) best = Math.min(best, d[i - w] + a);
      if (x > 0 && y > 0) best = Math.min(best, d[i - w - 1] + b);
      if (x < w - 1 && y > 0) best = Math.min(best, d[i - w + 1] + b);
      d[i] = best;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let best = d[i];
      if (x < w - 1) best = Math.min(best, d[i + 1] + a);
      if (y < h - 1) best = Math.min(best, d[i + w] + a);
      if (x < w - 1 && y < h - 1) best = Math.min(best, d[i + w + 1] + b);
      if (x > 0 && y < h - 1) best = Math.min(best, d[i + w - 1] + b);
      d[i] = best;
    }
  }
  for (let i = 0; i < w * h; i++) d[i] = Math.min(d[i], capPx);
  return d;
}

function fillVoids(src: Float32Array, mask: Uint8Array, w: number, h: number): Float32Array {
  const out = src.slice();
  let cur = mask;
  for (let p = 0; p < 8; p++) {
    let remaining = 0;
    const next = cur.slice();
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!cur[i]) continue;
        remaining++;
        let sum = 0, cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = (y + dy) * w + (x + dx);
            if (!cur[j] && Number.isFinite(out[j])) {
              sum += out[j];
              cnt++;
            }
          }
        }
        if (cnt > 0) {
          out[i] = sum / cnt;
          next[i] = 0;
        }
      }
    }
    cur = next;
    if (remaining === 0) break;
  }
  for (let i = 0; i < w * h; i++) if (!Number.isFinite(out[i])) out[i] = 0;
  return out;
}

export function sampleLayer(layer: Float32Array, w: number, h: number, x: number, y: number): number {
  const xi = clamp(x, 0, w - 1);
  const yi = clamp(y, 0, h - 1);
  const x0 = Math.floor(xi);
  const y0 = Math.floor(yi);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = xi - x0;
  const fy = yi - y0;
  const a = layer[y0 * w + x0];
  const b = layer[y0 * w + x1];
  const c = layer[y1 * w + x0];
  const d = layer[y1 * w + x1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}

export { mapRange };
