// Vehicle technical profiles and trafficability tolerances.
// Specs are representative open-source figures for planning/analysis use.

export interface SpeedProfile {
  primary: number; // paved highway, kph
  secondary: number; // improved surface
  offroad: number; // cross-country, light terrain
  severe: number; // constrained/rough terrain
}

export interface Tolerances {
  /** How quickly mobility degrades with grade, 0..1 (1 = very sensitive). */
  slope: number;
  /** Sensitivity to surface roughness / micro-relief. */
  roughness: number;
  /** Sensitivity to vegetation density and stem spacing. */
  vegetation: number;
  /** Sensitivity to soft ground / bearing capacity. */
  soil: number;
  /** Sensitivity to discrete obstacles (ditches, walls, boulders). */
  obstacle: number;
  /** Relative importance of concealment when scoring deployment areas. */
  concealment: number;
}

export type Traction = 'tracked' | 'wheeled';
export type Category = 'armor' | 'tactical' | 'logistics' | 'recon' | 'engineering';

export interface VehicleProfile {
  id: string;
  name: string;
  shortName: string;
  category: Category;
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
}

export function gradePctToDeg(pct: number): number {
  return (Math.atan(pct / 100) * 180) / Math.PI;
}

export const VEHICLES: VehicleProfile[] = [
  {
    id: 'mbt-60',
    name: 'Main Battle Tank (60 t class)',
    shortName: 'MBT 60t',
    category: 'armor',
    origin: 'Generic 3rd-gen MBT',
    traction: 'tracked',
    combatWeightT: 62,
    payloadT: 0,
    lengthM: 9.8,
    widthM: 3.7,
    heightM: 2.8,
    groundClearanceM: 0.47,
    groundPressureKpa: 92,
    maxGradePct: 60,
    maxSideSlopePct: 30,
    wadingDepthM: 1.2,
    trenchCrossingM: 2.8,
    turningRadiusM: 5,
    speedKph: { primary: 60, secondary: 45, offroad: 30, severe: 14 },
    fuelPer100Km: 400,
    fuelCapacityL: 1200,
    crew: 3,
    tolerances: { slope: 0.65, roughness: 0.45, vegetation: 0.6, soil: 0.55, obstacle: 0.35, concealment: 0.7 },
    notes: 'Tracked, high ground pressure; strong grade capability, poor on soft/organic ground.',
  },
  {
    id: 'ifv-tracked',
    name: 'Tracked IFV (25-30 t)',
    shortName: 'IFV Tracked',
    category: 'armor',
    origin: 'Generic tracked IFV',
    traction: 'tracked',
    combatWeightT: 28,
    payloadT: 0,
    lengthM: 7.2,
    widthM: 3.4,
    heightM: 2.7,
    groundClearanceM: 0.45,
    groundPressureKpa: 62,
    maxGradePct: 60,
    maxSideSlopePct: 30,
    wadingDepthM: 1.0,
    trenchCrossingM: 2.4,
    turningRadiusM: 4,
    speedKph: { primary: 65, secondary: 50, offroad: 35, severe: 16 },
    fuelPer100Km: 220,
    fuelCapacityL: 640,
    crew: 3,
    tolerances: { slope: 0.6, roughness: 0.45, vegetation: 0.6, soil: 0.5, obstacle: 0.35, concealment: 0.7 },
    notes: 'Balanced tracked mobility; can cross soft ground better than MBT.',
  },
  {
    id: 'apc-8x8',
    name: 'Wheeled APC (8x8, 24-26 t)',
    shortName: 'APC 8x8',
    category: 'armor',
    origin: 'Generic 8x8 armored personnel carrier',
    traction: 'wheeled',
    wheels: '8x8',
    combatWeightT: 25,
    payloadT: 2,
    lengthM: 7.9,
    widthM: 2.9,
    heightM: 2.6,
    groundClearanceM: 0.42,
    groundPressureKpa: 190,
    maxGradePct: 60,
    maxSideSlopePct: 30,
    wadingDepthM: 1.5,
    trenchCrossingM: 1.5,
    turningRadiusM: 9,
    speedKph: { primary: 90, secondary: 60, offroad: 32, severe: 14 },
    fuelPer100Km: 90,
    fuelCapacityL: 340,
    crew: 3,
    tolerances: { slope: 0.6, roughness: 0.65, vegetation: 0.7, soil: 0.75, obstacle: 0.7, concealment: 0.55 },
    notes: 'Fast on roads, sensitive to soft ground and micro-relief; limited obstacle crossing.',
  },
  {
    id: 'mrap-4x4',
    name: 'MRAP (4x4, 16-20 t)',
    shortName: 'MRAP 4x4',
    category: 'tactical',
    origin: 'Generic mine-resistant ambush-protected vehicle',
    traction: 'wheeled',
    wheels: '4x4',
    combatWeightT: 18,
    payloadT: 2.5,
    lengthM: 6.8,
    widthM: 2.6,
    heightM: 3.1,
    groundClearanceM: 0.53,
    groundPressureKpa: 240,
    maxGradePct: 50,
    maxSideSlopePct: 22,
    wadingDepthM: 0.9,
    trenchCrossingM: 1.0,
    turningRadiusM: 10,
    speedKph: { primary: 90, secondary: 55, offroad: 28, severe: 11 },
    fuelPer100Km: 60,
    fuelCapacityL: 250,
    crew: 4,
    tolerances: { slope: 0.75, roughness: 0.75, vegetation: 0.7, soil: 0.85, obstacle: 0.75, concealment: 0.5 },
    notes: 'Top-heavy; low side-slope tolerance and high sensitivity to soft ground.',
  },
  {
    id: 'light-4x4',
    name: 'Light Tactical Vehicle (4x4, 4-6 t)',
    shortName: 'LTV 4x4',
    category: 'recon',
    origin: 'Generic up-armored light utility vehicle',
    traction: 'wheeled',
    wheels: '4x4',
    combatWeightT: 5,
    payloadT: 1.5,
    lengthM: 5.0,
    widthM: 2.2,
    heightM: 2.1,
    groundClearanceM: 0.45,
    groundPressureKpa: 150,
    maxGradePct: 60,
    maxSideSlopePct: 30,
    wadingDepthM: 0.75,
    trenchCrossingM: 0.8,
    turningRadiusM: 7,
    speedKph: { primary: 110, secondary: 65, offroad: 38, severe: 16 },
    fuelPer100Km: 22,
    fuelCapacityL: 95,
    crew: 4,
    tolerances: { slope: 0.55, roughness: 0.6, vegetation: 0.55, soil: 0.6, obstacle: 0.6, concealment: 0.6 },
    notes: 'Best general-purpose mobility; narrow enough for forest tracks and village streets.',
  },
  {
    id: 'truck-6x6',
    name: 'Logistics Truck (6x6, 12-16 t)',
    shortName: 'Truck 6x6',
    category: 'logistics',
    origin: 'Generic military cargo truck',
    traction: 'wheeled',
    wheels: '6x6',
    combatWeightT: 15,
    payloadT: 8,
    lengthM: 9.3,
    widthM: 2.5,
    heightM: 3.3,
    groundClearanceM: 0.4,
    groundPressureKpa: 320,
    maxGradePct: 35,
    maxSideSlopePct: 18,
    wadingDepthM: 0.8,
    trenchCrossingM: 0.9,
    turningRadiusM: 13,
    speedKph: { primary: 85, secondary: 50, offroad: 22, severe: 8 },
    fuelPer100Km: 35,
    fuelCapacityL: 300,
    crew: 3,
    tolerances: { slope: 0.9, roughness: 0.8, vegetation: 0.75, soil: 0.95, obstacle: 0.9, concealment: 0.35 },
    notes: 'Convoy backbone; restricts the route more than any other profile. Needs firm, wide tracks.',
  },
  {
    id: 'mrap-heavy',
    name: 'Heavy Wrecker / Recovery (8x8, 30 t)',
    shortName: 'Recovery 8x8',
    category: 'engineering',
    origin: 'Generic armored recovery vehicle',
    traction: 'wheeled',
    wheels: '8x8',
    combatWeightT: 32,
    payloadT: 10,
    lengthM: 10.5,
    widthM: 3.0,
    heightM: 3.4,
    groundClearanceM: 0.45,
    groundPressureKpa: 380,
    maxGradePct: 40,
    maxSideSlopePct: 20,
    wadingDepthM: 1.0,
    trenchCrossingM: 1.2,
    turningRadiusM: 15,
    speedKph: { primary: 70, secondary: 40, offroad: 18, severe: 6 },
    fuelPer100Km: 80,
    fuelCapacityL: 500,
    crew: 4,
    tolerances: { slope: 0.95, roughness: 0.85, vegetation: 0.8, soil: 1.0, obstacle: 0.95, concealment: 0.3 },
    notes: 'Worst-case mobility; use as a convoy constraint check.',
  },
];

export function getVehicle(id: string): VehicleProfile | undefined {
  return VEHICLES.find((v) => v.id === id);
}

export function vehicleFootprintM2(v: VehicleProfile): number {
  return v.lengthM * v.widthM;
}

/** Approximate static ground pressure over the footprint, kPa. */
export function footprintPressureKpa(v: VehicleProfile): number {
  return Math.round((v.combatWeightT * 1000 * 9.81) / 1000 / vehicleFootprintM2(v));
}
