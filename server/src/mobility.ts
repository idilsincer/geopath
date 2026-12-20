// Vehicle-specific trafficability, least-cost routing and deployment site search.

import { BBox, bearing, haversine, LatLng } from './geo.js';
import { TerrainLayers, sampleLayer } from './analysis.js';
import { clamp, mapRange } from './math.js';
import { VehicleProfile, gradePctToDeg } from './vehicles.js';

export type MissionProfile = 'balanced' | 'speed' | 'stealth' | 'heavy';
export type MobilityClass = 0 | 1 | 2; // 0 = no-go, 1 = restricted, 2 = go

export interface LayerOptions {
  missionProfile?: MissionProfile;
  allowWaterCrossing?: boolean;
  ignoreLimits?: boolean;
}

export interface SuitabilityResult {
  w: number;
  h: number;
  bounds: BBox;
  resolutionM: number;
  score: Uint8Array; // 0..100
  mobilityClass: Uint8Array;
  components: Record<string, Float32Array>;
  summary: SuitabilitySummary;
}

export interface SuitabilitySummary {
  vehicleId: string;
  vehicleName: string;
  goPct: number;
  restrictedPct: number;
  nogoPct: number;
  meanScore: number;
  medianScore: number;
  histogram: number[]; // 10 bins
  limitingFactors: { factor: string; label: string; sharePct: number }[];
  worstVehicleShare?: { label: string; sharePct: number }[];
  maxSlopeDeg: number;
  gradeLimitDeg: number;
  wadingDepthM: number;
}

const FACTOR_LABELS: Record<string, string> = {
  slope: 'Slope / grade',
  roughness: 'Surface roughness',
  water: 'Water obstacles',
  vegetation: 'Vegetation density',
  soil: 'Soft ground / bearing',
  obstacle: 'Discrete obstacles',
  urban: 'Built-up exposure',
};

const MISSION_WEIGHTS: Record<MissionProfile, Record<string, number>> = {
  balanced: { slope: 0.26, roughness: 0.2, water: 0.16, vegetation: 0.14, soil: 0.16, obstacle: 0.08 },
  speed: { slope: 0.3, roughness: 0.18, water: 0.1, vegetation: 0.1, soil: 0.24, obstacle: 0.08 },
  stealth: { slope: 0.24, roughness: 0.2, water: 0.16, vegetation: 0.18, soil: 0.14, obstacle: 0.08 },
  heavy: { slope: 0.24, roughness: 0.2, water: 0.14, vegetation: 0.14, soil: 0.2, obstacle: 0.08 },
};

export function computeSuitability(
  layers: TerrainLayers,
  vehicles: VehicleProfile[],
  opts: LayerOptions = {}
): SuitabilityResult {
  const perVehicle = vehicles.map((v) => computeVehicleSuitability(layers, v, opts));
  if (perVehicle.length === 1) return perVehicle[0];

  // Convoy: constrained by the weakest vehicle in each cell.
  const { w, h } = layers;
  const n = w * h;
  const score = new Uint8Array(n);
  const mobilityClass = new Uint8Array(n);
  const components: Record<string, Float32Array> = {};
  const keys = Object.keys(perVehicle[0].components);
  for (const k of keys) components[k] = new Float32Array(n);

  const worstVehicle = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    let worst = 255;
    let worstIdx = 0;
    for (let vi = 0; vi < perVehicle.length; vi++) {
      const s = perVehicle[vi].score[i];
      if (s < worst) {
        worst = s;
        worstIdx = vi;
      }
    }
    score[i] = worst;
    worstVehicle[i] = worstIdx;
    mobilityClass[i] = perVehicle[worstIdx].mobilityClass[i];
    for (const k of keys) components[k][i] = perVehicle[worstIdx].components[k][i];
  }

  const summary = summarize(score, mobilityClass, components, vehicles[0]);
  summary.vehicleName = `Convoy (${vehicles.map((v) => v.shortName).join(' + ')})`;
  summary.vehicleId = vehicles.map((v) => v.id).join('+');
  summary.worstVehicleShare = vehicles
    .map((v, idx) => ({
      label: v.shortName,
      sharePct: Math.round((countOf(worstVehicle, idx) / n) * 1000) / 10,
    }))
    .sort((a, b) => b.sharePct - a.sharePct);
  return { w, h, bounds: layers.bounds, resolutionM: layers.resolutionM, score, mobilityClass, components, summary };
}

function countOf(arr: Uint8Array, value: number): number {
  let c = 0;
  for (let i = 0; i < arr.length; i++) if (arr[i] === value) c++;
  return c;
}

export function computeVehicleSuitability(
  layers: TerrainLayers,
  vehicle: VehicleProfile,
  opts: LayerOptions
): SuitabilityResult {
  const { w, h } = layers;
  const n = w * h;
  const tol = vehicle.tolerances;
  const weights = MISSION_WEIGHTS[opts.missionProfile ?? 'balanced'];
  const ignore = opts.ignoreLimits ?? false;
  const allowWater = opts.allowWaterCrossing ?? true;
  const gradeLimit = vehicle.maxGradePct / 100;
  const gradeLimitDeg = gradePctToDeg(vehicle.maxGradePct);

  const components: Record<string, Float32Array> = {
    slope: new Float32Array(n),
    roughness: new Float32Array(n),
    water: new Float32Array(n),
    vegetation: new Float32Array(n),
    soil: new Float32Array(n),
    obstacle: new Float32Array(n),
  };
  const score = new Uint8Array(n);
  const mobilityClass = new Uint8Array(n);
  const softCap = new Float32Array(n);
  const gated = new Uint8Array(n); // 1 if hard-limited

  for (let i = 0; i < n; i++) {
    // --- Slope -------------------------------------------------------------
    const slope = Math.max(layers.slopeDeg[i], layers.macroSlopeDeg[i] * 0.85);
    const grade = Math.tan((slope * Math.PI) / 180);
    const slopeRatio = grade / gradeLimit;
    let slopeScore = 1 - Math.pow(clamp(slopeRatio, 0, 1), 1.5);
    // Slopes just above the limit are passable only in exceptional cases.
    if (slopeRatio > 1) slopeScore = ignore ? 0.12 : 0;
    else if (slopeRatio > 0.8) slopeScore *= 0.85;
    components.slope[i] = slopeScore;

    // --- Roughness ---------------------------------------------------------
    const roughSens = 0.45 + tol.roughness * 1.1 + (vehicle.traction === 'wheeled' ? 0.12 : 0);
    const roughnessScore = Math.pow(1 - clamp(layers.roughness[i] * roughSens), 1.1);
    components.roughness[i] = roughnessScore;

    // --- Vegetation --------------------------------------------------------
    const stemBlock = clamp((layers.vegetation[i] - 0.42) / 0.5); // dense canopy/stems
    const vegScore = (1 - clamp(layers.vegetation[i] * (0.3 + tol.vegetation * 0.7))) * (1 - stemBlock * 0.55 * tol.vegetation);
    components.vegetation[i] = clamp(vegScore);

    // --- Soil / bearing capacity -------------------------------------------
    const soft = layers.soilSoftness[i];
    // Bearing capacity falls exponentially with softness index.
    const bearing = 420 * Math.exp(-3.0 * soft) + 25;
    const ratio = vehicle.groundPressureKpa / bearing;
    let soilScore = 1 - Math.pow(clamp(ratio / 1.9, 0, 1), 1.6);
    if (ratio > 1.9) soilScore = ignore ? 0.1 : 0;
    components.soil[i] = soilScore;
    softCap[i] = clamp(ratio / 2.2);

    // --- Water -------------------------------------------------------------
    const waterProb = layers.water[i];
    let waterScore = 1;
    if (waterProb > 0.25) {
      const depthProxy = clamp(layers.distToLandM[i] / 55, 0, 1) * 2.4 + 0.15;
      const wade = vehicle.wadingDepthM;
      if (depthProxy <= wade) {
        waterScore = 0.62 - 0.42 * (depthProxy / Math.max(0.4, wade));
      } else {
        waterScore = ignore && allowWater ? 0.08 : 0;
      }
      waterScore *= 1 - clamp((waterProb - 0.25) * 0.5);
      if (!allowWater) waterScore = 0;
    }
    components.water[i] = clamp(waterScore);

    // --- Obstacles ---------------------------------------------------------
    const bankRisk = clamp(1 - layers.distToWaterM[i] / 14) * 0.3;
    const obstacleIdx = clamp(
      layers.roughness[i] * 0.8 +
        clamp((layers.builtup[i] - 0.55) * 1.6) * 0.5 +
        bankRisk
    );
    const obstacleScore = Math.pow(1 - clamp(obstacleIdx * (0.5 + tol.obstacle * 0.6)), 1.2);
    components.obstacle[i] = obstacleScore;

    // --- Combine -----------------------------------------------------------
    let num = 0;
    let wsum = 0;
    let harmNum = 0;
    for (const k of Object.keys(weights)) {
      const wk = weights[k];
      const s = Math.max(0.02, components[k][i]);
      num += wk * s;
      harmNum += wk / s;
      wsum += wk;
    }
    const arithmetic = num / wsum;
    const harmonic = wsum / harmNum;
    let combined = 0.7 * arithmetic + 0.3 * harmonic;

    // Hard gates: a single fatal condition dominates.
    const hardNoGo =
      (!ignore && slopeRatio > 1.02) ||
      (!ignore && waterProb > 0.45 && components.water[i] === 0) ||
      (!ignore && ratio > 1.9) ||
      components.obstacle[i] < 0.04;
    if (hardNoGo) {
      combined = Math.min(combined, 0.1);
      gated[i] = 1;
    }

    const s100 = Math.round(clamp(combined, 0, 1) * 100);
    score[i] = s100;
    mobilityClass[i] = s100 < 38 || gated[i] ? 0 : s100 < 62 ? 1 : 2;
  }

  const summary = summarize(score, mobilityClass, components, vehicle);
  return {
    w,
    h,
    bounds: layers.bounds,
    resolutionM: layers.resolutionM,
    score,
    mobilityClass,
    components,
    summary,
  };
}

function summarize(
  score: Uint8Array,
  mobilityClass: Uint8Array,
  components: Record<string, Float32Array>,
  vehicle: VehicleProfile
): SuitabilitySummary {
  const n = score.length;
  let go = 0, restricted = 0, nogo = 0, sum = 0;
  const histogram = new Array(10).fill(0);
  const limitingCounts: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const s = score[i];
    sum += s;
    histogram[Math.min(9, Math.floor(s / 10))]++;
    if (mobilityClass[i] === 0) nogo++;
    else if (mobilityClass[i] === 1) restricted++;
    else go++;
    if (s < 62) {
      let worstKey = 'slope';
      let worstVal = Infinity;
      for (const k of Object.keys(components)) {
        const v = components[k][i];
        if (v < worstVal) {
          worstVal = v;
          worstKey = k;
        }
      }
      limitingCounts[worstKey] = (limitingCounts[worstKey] ?? 0) + 1;
    }
  }
  const limitingTotal = Object.values(limitingCounts).reduce((a, b) => a + b, 0) || 1;
  const limitingFactors = Object.entries(limitingCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([factor, count]) => ({
      factor,
      label: FACTOR_LABELS[factor] ?? factor,
      sharePct: Math.round((count / limitingTotal) * 1000) / 10,
    }));

  const sorted = Array.from(score).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;

  return {
    vehicleId: vehicle.id,
    vehicleName: vehicle.name,
    goPct: Math.round((go / n) * 1000) / 10,
    restrictedPct: Math.round((restricted / n) * 1000) / 10,
    nogoPct: Math.round((nogo / n) * 1000) / 10,
    meanScore: Math.round((sum / n) * 10) / 10,
    medianScore: median,
    histogram,
    limitingFactors,
    maxSlopeDeg: Math.round(gradePctToDeg(vehicle.maxGradePct) * 10) / 10,
    gradeLimitDeg: Math.round(gradePctToDeg(vehicle.maxGradePct) * 10) / 10,
    wadingDepthM: vehicle.wadingDepthM,
  };
}

// ---------------------------------------------------------------------------
// Waypoint resolution helpers
// ---------------------------------------------------------------------------

export interface GridPoint { x: number; y: number }

export function latLngToPixel(bounds: BBox, w: number, h: number, p: LatLng): GridPoint {
  const x = ((p.lng - bounds.west) / (bounds.east - bounds.west)) * (w - 1);
  const y = ((bounds.north - p.lat) / (bounds.north - bounds.south)) * (h - 1);
  return { x, y };
}

export function pixelToLatLng(bounds: BBox, w: number, h: number, x: number, y: number): LatLng {
  const lng = bounds.west + (x / (w - 1)) * (bounds.east - bounds.west);
  const lat = bounds.north - (y / (h - 1)) * (bounds.north - bounds.south);
  return { lat, lng };
}

// ---------------------------------------------------------------------------
// A* least-cost routing
// ---------------------------------------------------------------------------

export interface RouteOptions {
  waypoints: LatLng[];
  allowWaterCrossing?: boolean;
  ignoreLimits?: boolean;
  /** 0..1 preference: 1 = strictly least-cost, 0 = fastest/shortest. */
  caution?: number;
}

export interface RouteResult {
  ok: true;
  coordinates: LatLng[];
  waypointHits: number;
  distanceM: number;
  durationMin: number;
  avgScore: number;
  minScore: number;
  maxSlopeDeg: number;
  maxGradePct: number;
  ascentM: number;
  descentM: number;
  waterCrossingsM: number;
  forestM: number;
  builtupM: number;
  fuelL: number;
  segments: RouteSegment[];
  scoreProfile: { atM: number; score: number; slopeDeg: number }[];
  warnings: string[];
}

export interface RouteSegment {
  from: LatLng;
  to: LatLng;
  distanceM: number;
  score: number;
  slopeDeg: number;
  class: MobilityClass;
  terrain: string;
}

const DIRS = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export function findRoute(
  layers: TerrainLayers,
  suit: SuitabilityResult,
  vehicle: VehicleProfile,
  opts: RouteOptions
): RouteResult | { ok: false; error: string } {
  const { w, h } = suit;
  const n = w * h;
  if (opts.waypoints.length < 2) return { ok: false, error: 'At least two waypoints are required.' };
  for (const wp of opts.waypoints) {
    if (wp.lat > layers.bounds.north || wp.lat < layers.bounds.south || wp.lng < layers.bounds.west || wp.lng > layers.bounds.east) {
      return { ok: false, error: 'Waypoint outside analysed area. Move it inside the box and re-run.' };
    }
  }

  const caution = clamp(opts.caution ?? 0.7, 0, 1);
  const ignore = opts.ignoreLimits ?? false;
  const allowWater = opts.allowWaterCrossing ?? true;
  const res = suit.resolutionM;

  // Traversal cost field.
  const cost = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = suit.score[i] / 100;
    cost[i] = 1 + 22 * Math.pow(1 - s, 2.2) * (0.4 + caution);
    if (suit.mobilityClass[i] === 0) cost[i] = ignore ? cost[i] * 3 : Infinity;
    if (ignore && layers.water[i] > 0.5 && !allowWater) cost[i] = Infinity;
  }

  const pts = opts.waypoints.map((p) => latLngToPixel(layers.bounds, w, h, p));
  const path: GridPoint[] = [];
  let warnings: string[] = [];
  let totalCost = 0;

  let snappedAny = false;
  for (let k = 0; k < pts.length - 1; k++) {
    const start = snapToTraversable(pts[k], cost, w, h);
    const goal = snapToTraversable(pts[k + 1], cost, w, h);
    if (!start || !goal) return { ok: false, error: 'No traversable start/end cell within the analysed area for this vehicle.' };
    if (Math.hypot(start.x - pts[k].x, start.y - pts[k].y) > 1.5 || Math.hypot(goal.x - pts[k + 1].x, goal.y - pts[k + 1].y) > 1.5) {
      snappedAny = true;
    }
    const leg = astar(start, goal, cost, layers.elevation, w, h, res, vehicle, ignore);
    if (!leg) return { ok: false, error: 'No continuous route exists for this vehicle with the current constraints. Try allowing water crossings or limits override.' };
    totalCost += leg.cost;
    if (k > 0) leg.points.shift();
    path.push(...leg.points);
  }

  const smoothed = smoothPath(path, w, h, 2);
  const coordinates = smoothed.map((p) => pixelToLatLng(layers.bounds, w, h, p.x, p.y));

  // --- Metrics --------------------------------------------------------------
  let distanceM = 0;
  let ascent = 0;
  let descent = 0;
  let waterM = 0;
  let forestM = 0;
  let builtM = 0;
  let maxSlope = 0;
  let scoreSum = 0;
  let scoreWeight = 0;
  let minScore = 100;
  const segments: RouteSegment[] = [];
  const scoreProfile: { atM: number; score: number; slopeDeg: number }[] = [];
  let durationMin = 0;
  let fuelL = 0;

  for (let i = 1; i < smoothed.length; i++) {
    const a = smoothed[i - 1];
    const b = smoothed[i];
    const segLen = hypotPx(a, b) * res;
    if (segLen < 0.01) continue;
    const ia = indexOf(a, w);
    const ib = indexOf(b, w);
    const sc = suit.score[ib] / 100;
    const elevA = layers.elevation[ia];
    const elevB = layers.elevation[ib];
    const grade = (elevB - elevA) / segLen;
    const slopeDeg = (Math.atan(Math.abs(grade)) * 180) / Math.PI;
    maxSlope = Math.max(maxSlope, slopeDeg);
    if (elevB > elevA) ascent += elevB - elevA;
    else descent += elevA - elevB;
    distanceM += segLen;
    scoreSum += sc * segLen;
    scoreWeight += segLen;
    minScore = Math.min(minScore, Math.round(sc * 100));

    const cls = suit.mobilityClass[ib] as MobilityClass;
    const terrain = terrainLabel(layers.classes[ib]);
    if (layers.water[ib] > 0.4) waterM += segLen;
    if (layers.classes[ib] === 1) forestM += segLen;
    if (layers.classes[ib] === 6) builtM += segLen;

    const speed = effectiveSpeed(vehicle, sc, slopeDeg, layers.classes[ib]);
    durationMin += (segLen / 1000 / Math.max(1, speed)) * 60;
    fuelL += (segLen / 1000) * (vehicle.fuelPer100Km / 100) * (1 + (1 - sc) * 0.6);

    segments.push({
      from: coordinates[i - 1],
      to: coordinates[i],
      distanceM: Math.round(segLen),
      score: Math.round(sc * 100),
      slopeDeg: Math.round(slopeDeg * 10) / 10,
      class: cls,
      terrain,
    });
    if (i % 5 === 0) scoreProfile.push({ atM: Math.round(distanceM), score: Math.round(sc * 100), slopeDeg: Math.round(slopeDeg * 10) / 10 });
  }
  scoreProfile.push({ atM: Math.round(distanceM), score: Math.round((scoreSum / Math.max(1, scoreWeight)) * 100), slopeDeg: Math.round(maxSlope * 10) / 10 });

  if (maxSlope > gradePctToDeg(vehicle.maxGradePct) * 0.9) {
    warnings.push('Route includes grades near the vehicle limit.');
  }
  if (waterM > 0) warnings.push(`Route crosses ~${Math.round(waterM)} m of water.`);
  if (minScore < 45) warnings.push('Route passes through low-suitability terrain.');
  if (snappedAny) warnings.push('A waypoint fell on untraversable ground; it was moved to the nearest usable cell.');
  const avgScore = scoreSum / Math.max(1, scoreWeight);
  if (avgScore < 0.6) warnings.push('Average suitability is marginal — consider an alternate axis.');
  if (ignore) warnings.push('Vehicle limits override is ON: results may be unsafe.');

  return {
    ok: true,
    coordinates,
    waypointHits: pts.length,
    distanceM: Math.round(distanceM),
    durationMin: Math.round(durationMin),
    avgScore: Math.round(avgScore * 1000) / 10,
    minScore,
    maxSlopeDeg: Math.round(maxSlope * 10) / 10,
    maxGradePct: Math.round(Math.tan((maxSlope * Math.PI) / 180) * 100),
    ascentM: Math.round(ascent),
    descentM: Math.round(descent),
    waterCrossingsM: Math.round(waterM),
    forestM: Math.round(forestM),
    builtupM: Math.round(builtM),
    fuelL: Math.round(fuelL * 10) / 10,
    segments: decimateSegments(segments),
    scoreProfile,
    warnings,
  };
}

function indexOf(p: GridPoint, w: number): number {
  return Math.round(p.y) * w + Math.round(p.x);
}

function hypotPx(a: GridPoint, b: GridPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function terrainLabel(cls: number): string {
  return ['Water', 'Dense vegetation', 'Sparse vegetation', 'Cropland/open', 'Bare soil', 'Rock', 'Built-up'][cls] ?? 'Unknown';
}

export function effectiveSpeed(vehicle: VehicleProfile, score: number, slopeDeg: number, cls: number): number {
  let base: number;
  if (cls === 6) base = vehicle.speedKph.secondary;
  else if (cls === 2 || cls === 3) base = vehicle.speedKph.offroad;
  else if (cls === 1 || cls === 5) base = vehicle.speedKph.severe;
  else base = vehicle.speedKph.offroad;
  base = vehicle.speedKph.severe + (base - vehicle.speedKph.severe) * clamp(score / 0.85, 0, 1);
  const slopeFactor = clamp(1 - slopeDeg / Math.max(8, gradePctToDeg(vehicle.maxGradePct)) * 0.75, 0.12, 1);
  return Math.max(2, base * slopeFactor);
}

function snapToTraversable(p: GridPoint, cost: Float32Array, w: number, h: number): GridPoint | null {
  const x0 = Math.round(clamp(p.x, 0, w - 1));
  const y0 = Math.round(clamp(p.y, 0, h - 1));
  if (Number.isFinite(cost[y0 * w + x0])) return { x: x0, y: y0 };
  const maxR = Math.max(12, Math.round(Math.min(w, h) * 0.12));
  for (let r = 1; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
        const x = x0 + dx;
        const y = y0 + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (Number.isFinite(cost[y * w + x])) return { x, y };
      }
    }
  }
  return null;
}

function astar(
  start: GridPoint,
  goal: GridPoint,
  cost: Float32Array,
  elevation: Float32Array,
  w: number,
  h: number,
  res: number,
  vehicle: VehicleProfile,
  ignore: boolean
): { points: GridPoint[]; cost: number } | null {
  const n = w * h;
  const gScore = new Float32Array(n).fill(Infinity);
  const cameFrom = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const openSet = new Uint8Array(n);
  const heap = new MinHeap();

  const si = start.y * w + start.x;
  const gi = goal.y * w + goal.x;
  gScore[si] = 0;
  heap.push(si, 0);
  openSet[si] = 1;

  const limitGrade = vehicle.maxGradePct / 100;
  const heuristic = (i: number) => {
    const x = i % w;
    const y = (i / w) | 0;
    return Math.hypot(x - goal.x, y - goal.y) * res;
  };

  let iterations = 0;
  const maxIterations = Math.min(n * 4, 3_000_000);

  while (heap.size > 0) {
    if (++iterations > maxIterations) return null;
    const current = heap.pop();
    if (current < 0) break;
    openSet[current] = 0;
    if (current === gi) break;
    if (closed[current]) continue;
    closed[current] = 1;

    const cx = current % w;
    const cy = (current / w) | 0;
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const ni = ny * w + nx;
      if (closed[ni]) continue;

      const base = cost[ni];
      if (!Number.isFinite(base)) continue;

      // Slope along the move relative to vehicle limit.
      const distM = (dx !== 0 && dy !== 0 ? Math.SQRT2 : 1) * res;
      const grade = (elevation[ni] - elevation[current]) / distM;
      const gradeAbs = Math.abs(grade);
      let slopePenalty: number;
      if (gradeAbs > limitGrade) {
        if (!ignore) continue;
        slopePenalty = 6;
      } else {
        slopePenalty = Math.pow(gradeAbs / limitGrade, 2) * 2.4 + (grade > 0 ? 0.25 : 0);
      }

      const step = distM * (base + slopePenalty);
      const tentative = gScore[current] + step;
      if (tentative < gScore[ni]) {
        gScore[ni] = tentative;
        cameFrom[ni] = current;
        heap.push(ni, tentative + heuristic(ni));
        openSet[ni] = 1;
      }
    }
  }

  if (cameFrom[gi] === -1 && gi !== si) return null;
  const points: GridPoint[] = [];
  let cur = gi;
  let guard = 0;
  while (cur !== -1 && guard++ < n) {
    points.push({ x: cur % w, y: (cur / w) | 0 });
    if (cur === si) break;
    cur = cameFrom[cur];
  }
  if (points.length === 0) return null;
  points.reverse();
  return { points, cost: gScore[gi] };
}

function layersNoGo(cost: Float32Array, i: number): boolean {
  return !Number.isFinite(cost[i]);
}

/** Binary min-heap over grid indices, keyed by f-score. */
class MinHeap {
  private idx: number[] = [];
  private keys: number[] = [];
  get size(): number {
    return this.idx.length;
  }
  push(index: number, key: number) {
    this.idx.push(index);
    this.keys.push(key);
    let i = this.idx.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p] <= this.keys[i]) break;
      this.swap(p, i);
      i = p;
    }
  }
  pop(): number {
    if (this.idx.length === 0) return -1;
    const top = this.idx[0];
    const lastIdx = this.idx.pop() as number;
    const lastKey = this.keys.pop() as number;
    if (this.idx.length > 0) {
      this.idx[0] = lastIdx;
      this.keys[0] = lastKey;
      let i = 0;
      const n = this.idx.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && this.keys[l] < this.keys[smallest]) smallest = l;
        if (r < n && this.keys[r] < this.keys[smallest]) smallest = r;
        if (smallest === i) break;
        this.swap(i, smallest);
        i = smallest;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    const ti = this.idx[a];
    this.idx[a] = this.idx[b];
    this.idx[b] = ti;
    const tk = this.keys[a];
    this.keys[a] = this.keys[b];
    this.keys[b] = tk;
  }
}

function smoothPath(path: GridPoint[], w: number, h: number, passes: number): GridPoint[] {
  let pts = path.slice();
  for (let p = 0; p < passes; p++) {
    const next: GridPoint[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      next.push({
        x: (pts[i - 1].x + 2 * pts[i].x + pts[i + 1].x) / 4,
        y: (pts[i - 1].y + 2 * pts[i].y + pts[i + 1].y) / 4,
      });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  // Light decimation: keep points at least ~1.2 px apart.
  const out: GridPoint[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (hypotPx(out[out.length - 1], pts[i]) >= 1.2 || i === pts.length - 1) out.push(pts[i]);
  }
  return out;
}

function decimateSegments(segments: RouteSegment[]): RouteSegment[] {
  if (segments.length <= 400) return segments;
  const step = Math.ceil(segments.length / 400);
  return segments.filter((_, i) => i % step === 0);
}

// ---------------------------------------------------------------------------
// Deployment area search
// ---------------------------------------------------------------------------

export interface ZoneOptions {
  vehicleIds: string[];
  /** Desired element size, e.g. "company" affects capacity estimate. */
  elementSize?: 'team' | 'platoon' | 'company' | 'battalion';
  minAreaHa?: number;
  /** 0..1 trade-off between concealment and mobility. */
  concealmentWeight?: number;
  /** Search radius in metres used to score site compactness. */
  siteRadiusM?: number;
  maxZones?: number;
}

export interface DeploymentZone {
  id: string;
  centroid: LatLng;
  radiusM: number;
  areaHa: number;
  usableHa: number;
  polygon: LatLng[];
  meanScore: number;
  meanSlopeDeg: number;
  maxSideSlopeDeg: number;
  concealment: number;
  coverFromAir: number;
  softGroundPct: number;
  waterDistM: number;
  roadDistM: number;
  capacity: number;
  capacityLabel: string;
  routeInScore: number;
  confidence: number;
  rank: number;
  reasons: string[];
}

const ELEMENT_SIZES: Record<string, { label: string; vehicles: number; spacingM: number }> = {
  team: { label: 'Team (4 vehicles)', vehicles: 4, spacingM: 55 },
  platoon: { label: 'Platoon (10 vehicles)', vehicles: 10, spacingM: 70 },
  company: { label: 'Company (36 vehicles)', vehicles: 36, spacingM: 85 },
  battalion: { label: 'Battalion (110 vehicles)', vehicles: 110, spacingM: 110 },
};

export function findDeploymentZones(
  layers: TerrainLayers,
  suit: SuitabilityResult,
  vehicles: VehicleProfile[],
  opts: ZoneOptions
): { zones: DeploymentZone[]; grid: { w: number; h: number; score: Float32Array } } {
  const { w, h } = layers;
  const n = w * h;
  const res = layers.resolutionM;
  const radiusM = opts.siteRadiusM ?? 300;
  const radiusPx = Math.max(1, Math.round(radiusM / res));
  const concealWeight = clamp(opts.concealmentWeight ?? 0.45, 0, 1);
  const element = ELEMENT_SIZES[opts.elementSize ?? 'platoon'] ?? ELEMENT_SIZES.platoon;

  // Site score per pixel: mobility + concealment + flatness + water proximity.
  const site = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const mobility = suit.score[i] / 100;
    const conceal = clamp(layers.vegetation[i] * 0.75 + layers.roughness[i] * 0.25);
    const openness = 1 - clamp(layers.builtup[i] * 1.2);
    const flat = 1 - clamp(layers.slopeDeg[i] / 12);
    const coverFromAir = clamp(layers.vegetation[i] * 0.6 + (1 - layers.builtup[i]) * 0.2 + (1 - flat) * 0.2);
    const wetPenalty = clamp(1 - layers.soilSoftness[i] * 0.8);
    site[i] = clamp(
      mobility * (1 - concealWeight * 0.55) +
        conceal * concealWeight * 0.55 +
        flat * 0.12 +
        openness * 0.05 +
        coverFromAir * 0.05
    ) * wetPenalty;
  }
  const siteBlur = boxAverage(site, w, h, radiusPx);

  // Candidate peaks: rank all sampled positions, then greedily accept them if
  // they are at least one separation distance from already-accepted sites.
  const stepPx = Math.max(2, Math.round(radiusPx * 0.5));
  const ranked: { x: number; y: number; score: number }[] = [];
  for (let y = radiusPx; y < h - radiusPx; y += stepPx) {
    for (let x = radiusPx; x < w - radiusPx; x += stepPx) {
      const i = y * w + x;
      // Exclude cells whose immediate 3x3 neighbourhood is clearly better.
      const s0 = siteBlur[i];
      if (!Number.isFinite(s0) || s0 < 0.25) continue;
      let localBest = true;
      for (let dy = -stepPx; dy <= stepPx && localBest; dy += Math.max(1, Math.round(stepPx / 2))) {
        for (let dx = -stepPx; dx <= stepPx; dx += Math.max(1, Math.round(stepPx / 2))) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          if (siteBlur[yy * w + xx] > s0 + 1e-9) {
            localBest = false;
            break;
          }
        }
      }
      ranked.push({ x, y, score: s0 + (localBest ? 0.02 : 0) });
    }
  }
  ranked.sort((a, b) => b.score - a.score);

  const chosen: { x: number; y: number; score: number }[] = [];
  const minSepPx = Math.max(2, radiusPx * 1.6);
  for (const c of ranked) {
    if (c.score < 0.3) break;
    if (chosen.some((o) => Math.hypot(o.x - c.x, o.y - c.y) < minSepPx)) continue;
    chosen.push(c);
    if (chosen.length >= (opts.maxZones ?? 5) * 2) break;
  }

  const minAreaHa = opts.minAreaHa ?? 2;
  const zones: DeploymentZone[] = [];
  for (const c of chosen) {
    const zone = describeZone(layers, suit, c.x, c.y, radiusPx, radiusM, element, concealWeight);
    if (zone.usableHa >= minAreaHa) zones.push(zone);
    if (zones.length >= 12) break;
  }
  zones.sort((a, b) => b.meanScore + b.concealment * 10 - (a.meanScore + a.concealment * 10));
  zones.forEach((z, i) => {
    z.rank = i + 1;
  });

  return { zones: zones.slice(0, opts.maxZones ?? 5), grid: { w, h, score: siteBlur } };
}

function describeZone(
  layers: TerrainLayers,
  suit: SuitabilityResult,
  cx: number,
  cy: number,
  radiusPx: number,
  radiusM: number,
  element: { label: string; vehicles: number; spacingM: number },
  concealWeight: number
): DeploymentZone {
  const { w, h } = layers;
  const res = layers.resolutionM;
  let count = 0;
  let scoreSum = 0;
  let slopeSum = 0;
  let sideSlopeMax = 0;
  let usable = 0;
  let waterDist = Infinity;
  let roadDist = Infinity;
  let vegSum = 0;
  let softSum = 0;
  let mobilitySum = 0;
  let noGo = 0;

  for (let y = Math.max(0, cy - radiusPx); y <= Math.min(h - 1, cy + radiusPx); y++) {
    for (let x = Math.max(0, cx - radiusPx); x <= Math.min(w - 1, cx + radiusPx); x++) {
      if (Math.hypot(x - cx, y - cy) > radiusPx) continue;
      const i = y * w + x;
      count++;
      scoreSum += suit.score[i];
      mobilitySum += suit.score[i];
      slopeSum += layers.slopeDeg[i];
      sideSlopeMax = Math.max(sideSlopeMax, layers.slopeDeg[i]);
      vegSum += layers.vegetation[i];
      softSum += layers.soilSoftness[i];
      waterDist = Math.min(waterDist, layers.distToWaterM[i]);
      roadDist = Math.min(roadDist, layers.distToHardM[i]);
      if (suit.mobilityClass[i] === 2) usable++;
      if (suit.mobilityClass[i] === 0) noGo++;
    }
  }
  count = Math.max(1, count);
  const areaHa = (count * res * res) / 10000;
  const usableHa = (usable * res * res) / 10000;
  const meanSlope = slopeSum / count;
  const meanScore = mobilitySum / count;
  const concealment = clamp(vegSum / count * 1.15 - layers.builtup[cy * w + cx] * 0.3);
  const coverFromAir = clamp(concealment * 0.7 + (1 - meanScore / 100) * 0.1 + 0.15);
  const softPct = (softSum / count) * 100;
  const usableM2 = usableHa * 10000;
  const perVehicle = element.spacingM * element.spacingM;
  const capacity = Math.max(0, Math.floor(usableM2 / perVehicle));
  const capacityLabel =
    capacity >= 110 ? 'Battalion+' : capacity >= 36 ? 'Company' : capacity >= 10 ? 'Platoon' : capacity >= 4 ? 'Team' : 'Too small';
  const waterDistM = Math.round(Math.min(waterDist, 2000));
  const roadDistM = Number.isFinite(roadDist) ? Math.round(roadDist) : -1;

  const reasons: string[] = [];
  if (meanScore >= 72) reasons.push('High trafficability across the site');
  if (meanSlope <= 4) reasons.push('Level ground, low side-slope risk');
  if (concealment >= 0.45) reasons.push('Good vegetation cover from aerial observation');
  if (waterDistM >= 60 && waterDistM <= 500) reasons.push('Water source in close proximity');
  else if (waterDistM < 60) reasons.push('Waterlogged / flood-prone ground nearby');
  if (roadDistM >= 0 && roadDistM <= 800) reasons.push('Close to a hard-surface access route');
  if (softPct > 45) reasons.push('Soft ground — risk of vehicle bogging');
  if (noGo / count > 0.15) reasons.push('Significant no-go cells within the perimeter');

  // Polygon (circle in pixel space).
  const polygon: LatLng[] = [];
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    const px = cx + Math.cos(a) * radiusPx * 0.92;
    const py = cy + Math.sin(a) * radiusPx * 0.92;
    polygon.push(pixelToLatLng(layers.bounds, w, h, px, py));
  }

  return {
    id: `Z${cx}-${cy}`,
    centroid: pixelToLatLng(layers.bounds, w, h, cx, cy),
    radiusM: Math.round(radiusM),
    areaHa: Math.round(areaHa * 10) / 10,
    usableHa: Math.round(usableHa * 10) / 10,
    polygon,
    meanScore: Math.round(meanScore * 10) / 10,
    meanSlopeDeg: Math.round(meanSlope * 10) / 10,
    maxSideSlopeDeg: Math.round(sideSlopeMax * 10) / 10,
    concealment: Math.round(concealment * 100) / 100,
    coverFromAir: Math.round(coverFromAir * 100) / 100,
    softGroundPct: Math.round(softPct * 10) / 10,
    waterDistM,
    roadDistM,
    capacity,
    capacityLabel,
    routeInScore: 0,
    confidence: Math.round(
      clamp(
        0.28 +
          (meanScore / 100) * 0.34 +
          clamp(usableHa / Math.max(1, areaHa)) * 0.2 +
          concealment * 0.12 +
          (softPct < 25 ? 0.08 : 0) +
          (noGo / count < 0.1 ? 0.06 : 0)
      ) * 100
    ),
    reasons,
    rank: 0,
  };
}

function boxAverage(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = radius * 2 + 1;
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = -radius; x <= radius; x++) sum += src[y * w + clamp(x, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / win;
      sum += src[y * w + clamp(x + radius + 1, 0, w - 1)] - src[y * w + clamp(x - radius, 0, w - 1)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -radius; y <= radius; y++) sum += tmp[clamp(y, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      sum += tmp[clamp(y + radius + 1, 0, h - 1) * w + x] - tmp[clamp(y - radius, 0, h - 1) * w + x];
    }
  }
  return out;
}

export function routeDistanceTo(a: LatLng, b: LatLng): number {
  return haversine(a, b);
}

export { bearing, mapRange };
