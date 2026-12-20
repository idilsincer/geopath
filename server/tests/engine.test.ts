// Network-free smoke tests for the terrain engine.
// Run with: npm test

import assert from 'node:assert/strict';
import { buildTerrainLayers } from '../src/analysis.js';
import { computeSuitability, computeVehicleSuitability, findDeploymentZones, findRoute } from '../src/mobility.js';
import { chamferDistance } from '../src/analysis.js';
import { getVehicle, VEHICLES } from '../src/vehicles.js';
import { boxBlur, localStats, gradientMagnitude, mapRange } from '../src/math.js';
import type { DemMosaic, ImageryMosaic } from '../src/tiles.js';
import type { BBox } from '../src/geo.js';

const BOUNDS: BBox = { west: 29, south: 41, east: 29.04, north: 41.03 };
const W = 96;
const H = 72;
const RES = 15;

function makeSynthetic(): { img: ImageryMosaic; dem: DemMosaic } {
  const rgb = new Uint8Array(W * H * 3);
  const elevation = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      // Left third: forest (green). Middle: gentle plains. Right: lake basin.
      // Elevation stays continuous so the synthetic map has no cliffs.
      const lakeT = Math.max(0, Math.min(1, (x - W * 0.64) / (W * 0.09)));
      const lakeFactor = lakeT * lakeT * (3 - 2 * lakeT);
      let r = 120, g = 140, b = 90;
      elevation[i] = 40 + x * 0.5 + 4 * Math.sin(y / 9) - 22 * lakeFactor;
      if (x > W * 0.7) {
        r = 14; g = 30; b = 55; // dark water
      } else if (x < W * 0.3) {
        r = 40; g = 95; b = 40; // dense vegetation
      }
      // Add texture noise outside forest.
      if (x >= W * 0.3 && x <= W * 0.68) {
        const n = ((x * 7 + y * 13) % 11) - 5;
        r += n; g += n; b += n;
      }
      rgb[i * 3] = Math.max(0, Math.min(255, r));
      rgb[i * 3 + 1] = Math.max(0, Math.min(255, g));
      rgb[i * 3 + 2] = Math.max(0, Math.min(255, b));
    }
  }
  const img: ImageryMosaic = {
    w: W,
    h: H,
    bounds: BOUNDS,
    zoom: 13,
    resolutionM: RES,
    rgb,
    source: 'esri',
    attribution: 'synthetic',
    tileCount: 1,
  };
  const dem: DemMosaic = {
    w: W,
    h: H,
    bounds: BOUNDS,
    zoom: 12,
    resolutionM: RES,
    elevation,
    attribution: 'synthetic',
    tileCount: 1,
  };
  return { img, dem };
}

const tests: { name: string; fn: () => void }[] = [];
const test = (name: string, fn: () => void) => tests.push({ name, fn });

test('vehicle catalogue is complete and self-consistent', () => {
  assert.ok(VEHICLES.length >= 6, 'expected at least six profiles');
  assert.equal(new Set(VEHICLES.map((v) => v.id)).size, VEHICLES.length, 'ids unique');
  for (const v of VEHICLES) {
    assert.ok(v.maxGradePct > 0 && v.maxGradePct < 100, `${v.id} grade limit`);
    assert.ok(v.groundPressureKpa > 0, `${v.id} ground pressure`);
    assert.ok(v.speedKph.primary >= v.speedKph.offroad, `${v.id} speeds ordered`);
    assert.ok(v.widthM > 0 && v.lengthM > 0, `${v.id} footprint`);
  }
});

test('math primitives behave', () => {
  const src = new Float32Array([0, 0, 0, 0, 9, 0, 0, 0, 0]);
  const blurred = boxBlur(src, 3, 3, 1);
  assert.ok(Math.abs(blurred[4] - 1) < 1e-6, 'box blur spreads 9 over 9 cells');
  const { variance } = localStats(src, 3, 3, 1);
  assert.ok(variance[4] > 1, 'variance detects edge');
  const grad = gradientMagnitude(src, 3, 3);
  assert.equal(grad[4], 0, 'flat interior');
  assert.ok(mapRange(5, 0, 10, 0, 100) === 50);
  assert.ok(mapRange(-5, 0, 10, 0, 100) === 0, 'clamped low');
});

test('chamfer distance grows away from the mask', () => {
  const mask = new Uint8Array(25);
  mask[12] = 1;
  const d = chamferDistance(mask, 5, 5, 100);
  assert.equal(d[12], 0);
  assert.ok(Math.abs(d[11] - 1) < 1e-6, 'adjacent = 1');
  assert.ok(Math.abs(d[0] - Math.SQRT2 * 2) < 1e-5, 'diagonal distance');
});

const { img, dem } = makeSynthetic();
const layers = buildTerrainLayers(img, dem);

test('terrain layers cover the raster', () => {
  assert.equal(layers.elevation.length, W * H);
  for (const key of ['vegetation', 'water', 'roughness', 'soilSoftness', 'builtup', 'slopeDeg'] as const) {
    assert.equal(layers[key].length, W * H, `${key} length`);
    for (let i = 0; i < W * H; i++) {
      const v = layers[key][i];
      assert.ok(Number.isFinite(v), `${key}[${i}] finite`);
      assert.ok(key === 'slopeDeg' ? v >= 0 && v < 90 : v >= 0 && v <= 1, `${key}[${i}] in range (${v})`);
    }
  }
});

test('water is detected on the synthetic lake, not on forest', () => {
  const lakeX = Math.floor(W * 0.88);
  const forestX = Math.floor(W * 0.15);
  let lakeHit = 0, forestHit = 0;
  for (let y = 0; y < H; y++) {
    if (layers.water[y * W + lakeX] > 0.45) lakeHit++;
    if (layers.water[y * W + forestX] > 0.45) forestHit++;
  }
  assert.ok(lakeHit > H * 0.8, `lake detected (${lakeHit}/${H})`);
  assert.ok(forestHit < H * 0.1, `forest not water (${forestHit}/${H})`);
  assert.ok(layers.distToWaterM[10] > 0, 'distance to water positive inland');
});

test('slope reflects the synthetic eastward climb and lake shore', () => {
  const midY = Math.floor(H / 2);
  const plain = layers.slopeDeg[midY * W + Math.floor(W * 0.45)];
  const shore = layers.slopeDeg[midY * W + Math.floor(W * 0.66)];
  assert.ok(plain > 0.2, `expected gentle slope on the plains, got ${plain}`);
  assert.ok(shore > plain, `lake shore should be steeper (${shore} vs ${plain})`);
});

test('vehicle scoring is ordered by capability', () => {
  const truck = getVehicle('truck-6x6')!;
  const apc = getVehicle('apc-8x8')!;
  const light = getVehicle('light-4x4')!;
  const sTruck = computeVehicleSuitability(layers, truck, {});
  const sApc = computeVehicleSuitability(layers, apc, {});
  const sLight = computeVehicleSuitability(layers, light, {});
  assert.ok(sTruck.summary.meanScore <= sApc.summary.meanScore, 'truck >= apc constraints');
  assert.ok(sApc.summary.meanScore <= sLight.summary.meanScore, 'apc >= light constraints');
  const shares = sTruck.summary.goPct + sTruck.summary.restrictedPct + sTruck.summary.nogoPct;
  assert.ok(Math.abs(shares - 100) < 0.2, `shares sum to 100 (${shares})`);
});

test('convoy gating takes the worst vehicle per cell', () => {
  const truck = getVehicle('truck-6x6')!;
  const light = getVehicle('light-4x4')!;
  const convoy = computeSuitability(layers, [truck, light], {});
  const sTruck = computeVehicleSuitability(layers, truck, {});
  for (let i = 0; i < W * H; i++) {
    assert.ok(convoy.score[i] <= sTruck.score[i], 'convoy no better than chief constraint');
  }
  assert.equal(convoy.summary.worstVehicleShare?.length, 2);
});

test('ignoreLimits never lowers suitability', () => {
  const truck = getVehicle('truck-6x6')!;
  const strict = computeVehicleSuitability(layers, truck, { ignoreLimits: false });
  const loose = computeVehicleSuitability(layers, truck, { ignoreLimits: true });
  let better = 0;
  for (let i = 0; i < W * H; i++) if (loose.score[i] > strict.score[i]) better++;
  assert.ok(better > 0, 'override opens additional ground');
});

test('routing connects two points and reports metrics', () => {
  const apc = getVehicle('apc-8x8')!;
  const suit = computeVehicleSuitability(layers, apc, {});
  const route = findRoute(layers, suit, apc, {
    waypoints: [
      { lat: 41.02, lng: 29.005 },
      { lat: 41.008, lng: 29.017 },
    ],
    caution: 0.6,
  });
  assert.ok(route.ok, `route should exist: ${JSON.stringify((route as any).error)}`);
  if (!route.ok) return;
  assert.ok(route.distanceM > 0, 'distance positive');
  assert.ok(route.coordinates.length > 2, 'polyline has vertices');
  assert.ok(route.durationMin > 0, 'duration positive');
  assert.ok(route.avgScore > 0 && route.avgScore <= 100, 'score in range');
  assert.ok(route.segments.length > 0, 'segments emitted');
});

test('routing rejects waypoints outside the analysed area', () => {
  const apc = getVehicle('apc-8x8')!;
  const suit = computeVehicleSuitability(layers, apc, {});
  const route = findRoute(layers, suit, apc, {
    waypoints: [
      { lat: 40.5, lng: 29.0 },
      { lat: 41.0, lng: 29.0 },
    ],
  });
  assert.equal(route.ok, false);
});

test('routing requires at least two waypoints', () => {
  const apc = getVehicle('apc-8x8')!;
  const suit = computeVehicleSuitability(layers, apc, {});
  const route = findRoute(layers, suit, apc, { waypoints: [{ lat: 41.01, lng: 29.01 }] });
  assert.equal(route.ok, false);
});

test('deployment search returns ranked, bounded zones', () => {
  const apc = getVehicle('apc-8x8')!;
  const suit = computeSuitability(layers, [apc], {});
  const { zones } = findDeploymentZones(layers, suit, [apc], {
    vehicleIds: [apc.id],
    elementSize: 'platoon',
    siteRadiusM: 150,
    maxZones: 4,
    minAreaHa: 0.5,
  });
  assert.ok(zones.length > 0, 'at least one candidate');
  assert.ok(zones.length <= 4, 'max zones respected');
  zones.forEach((z, i) => {
    assert.equal(z.rank, i + 1, 'ranked sequentially');
    assert.ok(z.polygon.length > 10, 'polygon closed enough');
    assert.ok(z.usableHa <= z.areaHa + 0.01, 'usable <= total');
    assert.ok(z.confidence >= 0 && z.confidence <= 100, 'confidence bounded');
    assert.ok(z.waterDistM >= 0, 'water distance bounded');
  });
});

test('suitability summary is internally consistent', () => {
  const apc = getVehicle('apc-8x8')!;
  const suit = computeSuitability(layers, [apc], { missionProfile: 'stealth' });
  const histTotal = suit.summary.histogram.reduce((a, b) => a + b, 0);
  assert.equal(histTotal, W * H, 'histogram covers all cells');
  assert.ok(suit.summary.limitingFactors.length <= 4);
  const shareSum = suit.summary.limitingFactors.reduce((a, f) => a + f.sharePct, 0);
  assert.ok(shareSum <= 100.5, 'limiting shares bounded');
});

let failed = 0;
for (const t of tests) {
  try {
    t.fn();
    console.log(`  ✓ ${t.name}`);
  } catch (err) {
    failed++;
    console.error(`  ✗ ${t.name}`);
    console.error(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
if (failed > 0) process.exit(1);
