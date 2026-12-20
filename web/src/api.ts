export interface LatLng {
  lat: number;
  lng: number;
}

export interface BBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export type Traction = 'tracked' | 'wheeled';

export interface SpeedProfile {
  primary: number;
  secondary: number;
  offroad: number;
  severe: number;
}

export interface Tolerances {
  slope: number;
  roughness: number;
  vegetation: number;
  soil: number;
  obstacle: number;
  concealment: number;
}

export interface VehicleProfile {
  id: string;
  name: string;
  shortName: string;
  category: string;
  origin: string;
  traction: Traction;
  wheels?: string;
  combatWeightT: number;
  payloadT: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  groundClearanceM: number;
  groundPressureKpa: number;
  maxGradePct: number;
  maxSideSlopePct: number;
  wadingDepthM: number;
  trenchCrossingM: number;
  turningRadiusM: number;
  speedKph: SpeedProfile;
  fuelPer100Km: number;
  fuelCapacityL: number;
  crew: number;
  tolerances: Tolerances;
  notes: string;
  footprintM2: number;
  dynamicPressureKpa: number;
  gradeLimitDeg: number;
}

export interface LayerDef {
  key: string;
  label: string;
  ramp: string;
  unit: string;
  domain: [number, number];
  description: string;
  url: string;
  legend: string[];
}

export interface SuitabilitySummary {
  vehicleId: string;
  vehicleName: string;
  goPct: number;
  restrictedPct: number;
  nogoPct: number;
  meanScore: number;
  medianScore: number;
  histogram: number[];
  limitingFactors: { factor: string; label: string; sharePct: number }[];
  worstVehicleShare?: { label: string; sharePct: number }[];
  maxSlopeDeg: number;
  gradeLimitDeg: number;
  wadingDepthM: number;
}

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
  confidence: number;
  rank: number;
  reasons: string[];
}

export interface AnalysisResponse {
  id: string;
  bounds: BBox;
  size: { w: number; h: number };
  resolutionM: number;
  areaKm2: number;
  imagery: { zoom: number; source: string; attribution: string; tileCount: number };
  elevation: { zoom: number; attribution: string; tileCount: number };
  stats: TerrainStats;
  classShares: Record<string, number>;
  classes: string[];
  perVehicle: SuitabilitySummary[];
  combined: SuitabilitySummary;
  layers: LayerDef[];
  query: {
    vehicles: { id: string; name: string; shortName: string }[];
    missionProfile: string;
    allowWaterCrossing: boolean;
    ignoreLimits: boolean;
  };
  zones: DeploymentZone[];
  timingMs: number;
}

export interface RouteSegment {
  from: LatLng;
  to: LatLng;
  distanceM: number;
  score: number;
  slopeDeg: number;
  class: number;
  terrain: string;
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

export interface PointAssessment {
  lat: number;
  lng: number;
  terrainClass: string;
  elevationM: number;
  slopeDeg: number;
  aspectDeg: number;
  layers: {
    vegetation: number;
    water: number;
    roughness: number;
    softGround: number;
    builtup: number;
    rockiness: number;
    distToWaterM: number;
    distToLandM: number;
  };
  assessments: {
    vehicleId: string;
    vehicleName: string;
    score: number;
    class: number;
    components: Record<string, number>;
  }[];
}

const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      message = body.error ?? body.detail ?? message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  vehicles: () => request<{ vehicles: VehicleProfile[] }>('/vehicles'),
  analyze: (payload: unknown) => request<AnalysisResponse>('/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  route: (payload: unknown) => request<RouteResult>('/route', { method: 'POST', body: JSON.stringify(payload) }),
  zones: (payload: unknown) => request<{ zones: DeploymentZone[] }>('/zones', { method: 'POST', body: JSON.stringify(payload) }),
  point: (payload: unknown) => request<PointAssessment>('/point', { method: 'POST', body: JSON.stringify(payload) }),
  health: () => request<{ ok: boolean }>('/health'),
};
