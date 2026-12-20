// In-memory analysis session store with TTL eviction.

import { TerrainLayers } from './analysis.js';
import { DeploymentZone, SuitabilityResult } from './mobility.js';
import { ImageryMosaic } from './tiles.js';

export interface AnalysisRecord {
  id: string;
  createdAt: number;
  layers: TerrainLayers;
  imagery: ImageryMosaic;
  suitByVehicle: Map<string, SuitabilityResult>;
  combined: SuitabilityResult;
  zones: DeploymentZone[];
  options: Record<string, unknown>;
}

const TTL_MS = 1000 * 60 * 60 * 3;
const MAX_SESSIONS = 12;
const store = new Map<string, AnalysisRecord>();

export function saveAnalysis(rec: AnalysisRecord) {
  store.set(rec.id, rec);
  prune();
}

export function getAnalysis(id: string): AnalysisRecord | undefined {
  return store.get(id);
}

function prune() {
  const now = Date.now();
  for (const [id, rec] of store) {
    if (now - rec.createdAt > TTL_MS) store.delete(id);
  }
  while (store.size > MAX_SESSIONS) {
    const oldest = [...store.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt)[0];
    if (!oldest) break;
    store.delete(oldest[0]);
  }
}

export function listAnalyses() {
  return [...store.values()].map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    bounds: r.layers.bounds,
    size: { w: r.layers.w, h: r.layers.h },
    resolutionM: r.layers.resolutionM,
  }));
}
