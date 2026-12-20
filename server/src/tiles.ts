// Tile acquisition, stitching and decoding (imagery + terrain elevation).

import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import {
  BBox,
  TILE,
  groundResolution,
  lat2tileY,
  lon2tileX,
  pickZoom,
  tileX2lon,
  tileY2lat,
} from './geo.js';

export type ImagerySource = 'esri' | 'osm';

export interface Mosaic {
  w: number;
  h: number;
  bounds: BBox;
  zoom: number;
  resolutionM: number;
}

export interface ImageryMosaic extends Mosaic {
  rgb: Uint8Array; // interleaved RGB
  attribution: string;
  source: ImagerySource;
  tileCount: number;
}

export interface DemMosaic extends Mosaic {
  elevation: Float32Array; // metres
  attribution: string;
  tileCount: number;
}

const CACHE_DIR = process.env.GEOPATH_CACHE || path.join(os.tmpdir(), 'geopath-tile-cache');
const memCache = new Map<string, Buffer>();
const MEM_CACHE_MAX = 700;

const USER_AGENT =
  'GeoPath/0.1 (military terrain decision support; offline analysis tool)';

function imageryUrl(source: ImagerySource, z: number, x: number, y: number): string {
  if (source === 'osm') return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
  return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`;
}

function demUrl(z: number, x: number, y: number): string {
  return `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
}

async function cachedFetch(url: string, cacheKind: string): Promise<Buffer> {
  const hit = memCache.get(url);
  if (hit) return hit;

  const key = createHash('sha1').update(url).digest('hex');
  const file = path.join(CACHE_DIR, cacheKind, key.slice(0, 2), key);
  try {
    const buf = await fs.readFile(file);
    if (buf.length > 0) {
      putMem(url, buf);
      return buf;
    }
  } catch {
    /* cache miss */
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/png,image/jpeg,*/*' },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const buf = Buffer.from(await res.arrayBuffer());
      await fs.mkdir(path.dirname(file), { recursive: true }).catch(() => {});
      await fs.writeFile(file, buf).catch(() => {});
      putMem(url, buf);
      return buf;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
    }
  }
  throw new Error(`Tile fetch failed after retries: ${String(lastErr)}`);
}

function putMem(url: string, buf: Buffer) {
  if (memCache.size >= MEM_CACHE_MAX) {
    const first = memCache.keys().next().value;
    if (first) memCache.delete(first);
  }
  memCache.set(url, buf);
}

/** Simple concurrency-limited mapping. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let cursor = 0;
  const workers = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

function decodeImage(buf: Buffer): { w: number; h: number; rgba: Uint8Array } {
  const sig = buf.subarray(0, 4).toString('hex');
  if (sig === '89504e47') {
    const png = PNG.sync.read(buf);
    return { w: png.width, h: png.height, rgba: new Uint8Array(png.data) };
  }
  const jpg = jpeg.decode(buf, { useTArray: true, formatAsRGBA: true });
  return { w: jpg.width, h: jpg.height, rgba: new Uint8Array(jpg.data) };
}

interface TileGrid {
  z: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  bounds: BBox;
  resolutionM: number;
}

function planGrid(bbox: BBox, z: number): TileGrid {
  const x0 = Math.floor(lon2tileX(bbox.west, z));
  const x1 = Math.floor(lon2tileX(bbox.east, z));
  const y0 = Math.floor(lat2tileY(bbox.north, z));
  const y1 = Math.floor(lat2tileY(bbox.south, z));

  const left = (lon2tileX(bbox.west, z) - x0) * TILE;
  const top = (lat2tileY(bbox.north, z) - y0) * TILE;
  const right = (lon2tileX(bbox.east, z) - x0) * TILE;
  const bottom = (lat2tileY(bbox.south, z) - y0) * TILE;

  const cropX = Math.max(0, Math.floor(left));
  const cropY = Math.max(0, Math.floor(top));
  const cropW = Math.max(2, Math.ceil(right) - cropX);
  const cropH = Math.max(2, Math.ceil(bottom) - cropY);

  const westLon = tileX2lon(x0 + cropX / TILE, z);
  const eastLon = tileX2lon(x0 + (cropX + cropW) / TILE, z);
  const northLat = tileY2lat(y0 + cropY / TILE, z);
  const southLat = tileY2lat(y0 + (cropY + cropH) / TILE, z);

  const midLat = (northLat + southLat) / 2;
  return {
    z,
    x0,
    x1,
    y0,
    y1,
    cropX,
    cropY,
    cropW,
    cropH,
    bounds: { west: westLon, east: eastLon, south: southLat, north: northLat },
    resolutionM: groundResolution(midLat, z),
  };
}

function tileJobs(grid: TileGrid) {
  const jobs: { x: number; y: number }[] = [];
  const max = Math.pow(2, grid.z);
  for (let x = grid.x0; x <= grid.x1; x++) {
    for (let y = Math.max(0, grid.y0); y <= Math.min(max - 1, grid.y1); y++) {
      jobs.push({ x: ((x % max) + max) % max, y });
    }
  }
  return jobs;
}

export async function fetchImagery(
  bbox: BBox,
  opts: { zoom?: number; source?: ImagerySource; maxSidePx?: number } = {}
): Promise<ImageryMosaic> {
  const source = opts.source ?? 'esri';
  const z = opts.zoom ?? pickZoom(bbox, opts.maxSidePx ?? 900);
  const grid = planGrid(bbox, z);
  const cols = grid.x1 - grid.x0 + 1;
  const rows = grid.y1 - grid.y0 + 1;
  const mosaicW = cols * TILE;
  const mosaicH = rows * TILE;
  const mosaic = new Uint8Array(mosaicW * mosaicH * 3);
  const jobs = tileJobs(grid);

  await mapLimit(jobs, 8, async ({ x, y }) => {
    const buf = await cachedFetch(imageryUrl(source, z, x, y), source);
    const img = decodeImage(buf);
    const ox = (x - grid.x0) * TILE;
    const oy = (y - grid.y0) * TILE;
    for (let py = 0; py < img.h; py++) {
      const my = oy + py;
      if (my < 0 || my >= mosaicH) continue;
      for (let px = 0; px < img.w; px++) {
        const mx = ox + px;
        if (mx < 0 || mx >= mosaicW) continue;
        const s = (py * img.w + px) * 4;
        const d = (my * mosaicW + mx) * 3;
        mosaic[d] = img.rgba[s];
        mosaic[d + 1] = img.rgba[s + 1];
        mosaic[d + 2] = img.rgba[s + 2];
      }
    }
  });

  const out = new Uint8Array(grid.cropW * grid.cropH * 3);
  for (let y = 0; y < grid.cropH; y++) {
    const sy = grid.cropY + y;
    const srcStart = (sy * mosaicW + grid.cropX) * 3;
    out.set(mosaic.subarray(srcStart, srcStart + grid.cropW * 3), y * grid.cropW * 3);
  }

  return {
    w: grid.cropW,
    h: grid.cropH,
    bounds: grid.bounds,
    zoom: z,
    resolutionM: grid.resolutionM,
    rgb: out,
    source,
    tileCount: jobs.length,
    attribution:
      source === 'osm'
        ? 'Map data © OpenStreetMap contributors'
        : 'Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community',
  };
}

export async function fetchDem(bbox: BBox, opts: { zoom?: number } = {}): Promise<DemMosaic> {
  // Aim for ~10-20 m posting; cap tile count.
  let z = opts.zoom ?? 13;
  for (; z >= 8; z--) {
    const grid = planGrid(bbox, z);
    const cols = grid.x1 - grid.x0 + 1;
    const rows = grid.y1 - grid.y0 + 1;
    if (cols * rows <= 36 && grid.cropW <= 1100 && grid.cropH <= 1100) break;
  }
  const grid = planGrid(bbox, z);
  const cols = grid.x1 - grid.x0 + 1;
  const rows = grid.y1 - grid.y0 + 1;
  const mosaicW = cols * TILE;
  const mosaicH = rows * TILE;
  const elevMosaic = new Float32Array(mosaicW * mosaicH).fill(NaN);
  const jobs = tileJobs(grid);

  await mapLimit(jobs, 8, async ({ x, y }) => {
    let buf: Buffer;
    try {
      buf = await cachedFetch(demUrl(z, x, y), 'dem');
    } catch {
      return; // leave NaN, filled later
    }
    const img = decodeImage(buf);
    const ox = (x - grid.x0) * TILE;
    const oy = (y - grid.y0) * TILE;
    for (let py = 0; py < img.h; py++) {
      const my = oy + py;
      if (my < 0 || my >= mosaicH) continue;
      for (let px = 0; px < img.w; px++) {
        const mx = ox + px;
        if (mx < 0 || mx >= mosaicW) continue;
        const s = (py * img.w + px) * 4;
        const r = img.rgba[s];
        const g = img.rgba[s + 1];
        const b = img.rgba[s + 2];
        elevMosaic[my * mosaicW + mx] = r * 256 + g + b / 256 - 32768;
      }
    }
  });

  const out = new Float32Array(grid.cropW * grid.cropH);
  for (let y = 0; y < grid.cropH; y++) {
    const sy = grid.cropY + y;
    out.set(elevMosaic.subarray(sy * mosaicW + grid.cropX, sy * mosaicW + grid.cropX + grid.cropW), y * grid.cropW);
  }

  return {
    w: grid.cropW,
    h: grid.cropH,
    bounds: grid.bounds,
    zoom: z,
    resolutionM: grid.resolutionM,
    elevation: out,
    tileCount: jobs.length,
    attribution: 'Elevation © Mapzen / AWS Terrain Tiles (SRTM, GMTED, NED)',
  };
}

/** Resample a rectangular band onto another raster grid (bilinear). */
export function resampleFloat(
  src: Float32Array,
  sw: number,
  sh: number,
  dw: number,
  dh: number
): Float32Array {
  const out = new Float32Array(dw * dh);
  for (let y = 0; y < dh; y++) {
    const sy = ((y + 0.5) / dh) * sh - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
    const y1 = Math.min(sh - 1, y0 + 1);
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < dw; x++) {
      const sx = ((x + 0.5) / dw) * sw - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const x1 = Math.min(sw - 1, x0 + 1);
      const fx = Math.max(0, Math.min(1, sx - x0));
      const a = src[y0 * sw + x0];
      const b = src[y0 * sw + x1];
      const c = src[y1 * sw + x0];
      const d = src[y1 * sw + x1];
      const va = isNaN(a) ? (isNaN(b) ? (isNaN(c) ? d : c) : b) : a;
      const vb = isNaN(b) ? va : b;
      const vc = isNaN(c) ? va : c;
      const vd = isNaN(d) ? (vc + vb) / 2 : d;
      out[y * dw + x] = (va * (1 - fx) + vb * fx) * (1 - fy) + (vc * (1 - fx) + vd * fx) * fy;
    }
  }
  return out;
}
