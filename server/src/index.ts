// GEOPATH API — terrain intelligence, mobility scoring, routing, deployment search.

import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { buildTerrainLayers, TERRAIN_CLASSES, sampleLayer } from './analysis.js';
import { fetchDem, fetchImagery } from './tiles.js';
import {
  computeSuitability,
  computeVehicleSuitability,
  findDeploymentZones,
  findRoute,
  latLngToPixel,
  SuitabilityResult,
} from './mobility.js';
import { getVehicle, VEHICLES, footprintPressureKpa, vehicleFootprintM2, gradePctToDeg } from './vehicles.js';
import { getAnalysis, listAnalyses, saveAnalysis } from './sessions.js';
import { hillshade, rampLegend, renderLayerPng, renderSuitabilityPng, RampName } from './overlay.js';
import { bboxSpanMeters } from './geo.js';

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const PORT = Number(process.env.PORT ?? 8787);

const BBoxSchema = z.object({
  west: z.number().min(-180).max(180),
  south: z.number().min(-85).max(85),
  east: z.number().min(-180).max(180),
  north: z.number().min(-85).max(85),
});

const AnalysisSchema = z.object({
  bbox: BBoxSchema,
  vehicleIds: z.array(z.string()).min(1).max(8),
  imagery: z.enum(['esri', 'osm']).optional(),
  missionProfile: z.enum(['balanced', 'speed', 'stealth', 'heavy']).optional(),
  allowWaterCrossing: z.boolean().optional(),
  ignoreLimits: z.boolean().optional(),
  waterSensitivity: z.number().min(0.2).max(2.5).optional(),
  vegetationSensitivity: z.number().min(0.2).max(2.5).optional(),
  siteRadiusM: z.number().min(80).max(2000).optional(),
  concealmentWeight: z.number().min(0).max(1).optional(),
  elementSize: z.enum(['team', 'platoon', 'company', 'battalion']).optional(),
  maxZones: z.number().min(1).max(8).optional(),
});

const RouteSchema = z.object({
  analysisId: z.string().min(4),
  vehicleIds: z.array(z.string()).min(1).max(8),
  waypoints: z.array(z.object({ lat: z.number(), lng: z.number() })).min(2).max(8),
  allowWaterCrossing: z.boolean().optional(),
  ignoreLimits: z.boolean().optional(),
  caution: z.number().min(0).max(1).optional(),
});

const ZonesSchema = z.object({
  analysisId: z.string().min(4),
  vehicleIds: z.array(z.string()).min(1).max(8),
  elementSize: z.enum(['team', 'platoon', 'company', 'battalion']).optional(),
  siteRadiusM: z.number().min(80).max(2000).optional(),
  concealmentWeight: z.number().min(0).max(1).optional(),
  minAreaHa: z.number().min(0).max(50).optional(),
  maxZones: z.number().min(1).max(8).optional(),
});

const PointSchema = z.object({
  analysisId: z.string().min(4),
  lat: z.number(),
  lng: z.number(),
  vehicleIds: z.array(z.string()).min(1).max(8).optional(),
});

// ---------------------------------------------------------------------------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'geopath', version: '0.1.0', vehicles: VEHICLES.length });
});

app.get('/api/vehicles', (_req, res) => {
  res.json({
    vehicles: VEHICLES.map((v) => ({
      ...v,
      footprintM2: Math.round(vehicleFootprintM2(v)),
      dynamicPressureKpa: footprintPressureKpa(v),
      gradeLimitDeg: Math.round(gradePctToDeg(v.maxGradePct) * 10) / 10,
    })),
    reference: {
      note: 'Static ground pressure excludes payload and dynamic load transfer.',
      soilBearingKpa: { rock: 500, gravel: 300, firm_soil: 200, wet_soil_risk: 80, mud: 25 },
    },
  });
});

app.get('/api/analyses', (_req, res) => {
  res.json({ analyses: listAnalyses() });
});

app.post('/api/analyze', async (req, res) => {
  const parsed = AnalysisSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  const { bbox } = body;
  if (bbox.east <= bbox.west || bbox.north <= bbox.south) {
    res.status(400).json({ error: 'Invalid bbox: east must exceed west, north must exceed south.' });
    return;
  }
  const vehicles = body.vehicleIds.map((id) => getVehicle(id)).filter(Boolean);
  if (vehicles.length === 0) {
    res.status(400).json({ error: 'No known vehicle profiles selected.' });
    return;
  }
  const span = bboxSpanMeters(bbox);
  if (span.width > 120_000 || span.height > 120_000) {
    res.status(400).json({ error: 'Area too large. Select an area smaller than ~120 km per side.' });
    return;
  }

  const t0 = Date.now();
  try {
    const [imagery, dem] = await Promise.all([
      fetchImagery(bbox, { source: body.imagery ?? 'esri', maxSidePx: 1500 }),
      fetchDem(bbox, {}),
    ]);

    const layers = buildTerrainLayers(imagery, dem, {
      waterSensitivity: body.waterSensitivity,
      vegetationSensitivity: body.vegetationSensitivity,
    });

    const profile = {
      missionProfile: body.missionProfile ?? 'balanced',
      allowWaterCrossing: body.allowWaterCrossing ?? true,
      ignoreLimits: body.ignoreLimits ?? false,
    };

    const suitByVehicle = new Map<string, SuitabilityResult>();
    for (const v of vehicles) {
      if (!v) continue;
      suitByVehicle.set(v.id, computeVehicleSuitability(layers, v, profile));
    }
    const combined = computeSuitability(layers, vehicles.filter((v): v is NonNullable<typeof v> => Boolean(v)), profile);

    const id = createHash('sha1')
      .update(
        JSON.stringify({
          bbox,
          ids: vehicles.map((v) => v!.id),
          profile,
          w: layers.w,
          h: layers.h,
          t: Math.round(t0 / 1000),
        })
      )
      .digest('hex')
      .slice(0, 12);

    const zonesResult = findDeploymentZones(layers, combined, vehicles as any, {
      vehicleIds: vehicles.map((v) => v!.id),
      elementSize: body.elementSize ?? 'platoon',
      siteRadiusM: body.siteRadiusM ?? 300,
      concealmentWeight: body.concealmentWeight ?? 0.45,
      minAreaHa: 1.5,
      maxZones: body.maxZones ?? 5,
    });

    saveAnalysis({
      id,
      createdAt: Date.now(),
      layers,
      imagery,
      suitByVehicle,
      combined,
      zones: zonesResult.zones,
      options: body,
    });

    const layerDefs: { key: string; label: string; ramp: RampName; unit: string; domain: [number, number]; description: string }[] = [
      { key: 'suitability', label: 'Mobility suitability', ramp: 'suitability', unit: 'score', domain: [0, 100], description: 'Vehicle-specific trafficability (0-100).' },
      { key: 'slope', label: 'Slope', ramp: 'slope', unit: 'deg', domain: [0, 25], description: 'Terrain gradient from DEM.' },
      { key: 'relief', label: 'Hillshade', ramp: 'relief', unit: 'shade', domain: [0, 1], description: 'Directional relief shading.' },
      { key: 'vegetation', label: 'Vegetation', ramp: 'vegetation', unit: 'index', domain: [0, 1], description: 'Green biomass / canopy density proxy.' },
      { key: 'water', label: 'Water likelihood', ramp: 'water', unit: 'index', domain: [0, 1], description: 'Open-water and flood-prone surface detection.' },
      { key: 'roughness', label: 'Surface roughness', ramp: 'roughness', unit: 'index', domain: [0, 1], description: 'Texture + micro-relief obstacle proxy.' },
      { key: 'soil', label: 'Soft ground', ramp: 'soil', unit: 'index', domain: [0, 1], description: 'Low bearing capacity / bogging risk.' },
      { key: 'concealment', label: 'Concealment', ramp: 'concealment', unit: 'index', domain: [0, 1], description: 'Cover from aerial and ground observation.' },
    ];

    res.json({
      id,
      bounds: layers.bounds,
      size: { w: layers.w, h: layers.h },
      resolutionM: Math.round(layers.resolutionM * 100) / 100,
      areaKm2: Math.round(((span.width * span.height) / 1e6) * 100) / 100,
      imagery: layers.imagery,
      elevation: layers.elevationSource,
      stats: layers.stats,
      classShares: layers.classShares,
      classes: TERRAIN_CLASSES,
      perVehicle: [...suitByVehicle.values()].map((s) => s.summary),
      combined: combined.summary,
      layers: layerDefs.map((l) => ({
        ...l,
        url: `/api/layer/${id}/${l.key}.png`,
        legend: rampLegend(l.ramp, 9),
      })),
      query: {
        vehicles: vehicles.map((v) => ({ id: v!.id, name: v!.name, shortName: v!.shortName })),
        missionProfile: profile.missionProfile,
        allowWaterCrossing: profile.allowWaterCrossing,
        ignoreLimits: profile.ignoreLimits,
      },
      zones: zonesResult.zones,
      timingMs: Date.now() - t0,
    });
  } catch (err) {
    console.error('[analyze] failed:', err);
    res.status(502).json({ error: 'Analysis failed', detail: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/layer/:id/:file', (req, res) => {
  const rec = getAnalysis(req.params.id);
  if (!rec) {
    res.status(404).json({ error: 'Analysis session expired. Re-run the analysis.' });
    return;
  }
  const layer = req.params.file.replace(/\.png$/i, '');
  const { layers, combined, suitByVehicle } = rec;
  let dataUrl: string | undefined;

  if (layer === 'suitability') {
    dataUrl = renderSuitabilityPng(combined, 0.72);
  } else if (layer === 'slope') {
    dataUrl = renderLayerPng(layers.slopeDeg, layers.w, layers.h, 'slope', { min: 0, max: 25, opacity: 0.85 });
  } else if (layer === 'vegetation') {
    dataUrl = renderLayerPng(layers.vegetation, layers.w, layers.h, 'vegetation', { opacity: 0.85, gamma: 0.85 });
  } else if (layer === 'water') {
    dataUrl = renderLayerPng(layers.water, layers.w, layers.h, 'water', { opacity: 0.9, maskBelow: 0.12 });
  } else if (layer === 'roughness') {
    dataUrl = renderLayerPng(layers.roughness, layers.w, layers.h, 'roughness', { opacity: 0.8 });
  } else if (layer === 'soil') {
    dataUrl = renderLayerPng(layers.soilSoftness, layers.w, layers.h, 'soil', { opacity: 0.75, maskBelow: 0.05 });
  } else if (layer === 'concealment') {
    dataUrl = renderLayerPng(layers.vegetation, layers.w, layers.h, 'concealment', { opacity: 0.8 });
  } else if (layer === 'relief') {
    dataUrl = renderLayerPng(hillshade(layers), layers.w, layers.h, 'relief', { opacity: 0.55 });
  } else if (layer.startsWith('vehicle:')) {
    const vid = layer.slice('vehicle:'.length);
    const suit = suitByVehicle.get(vid);
    if (suit) dataUrl = renderSuitabilityPng(suit, 0.72);
  }

  if (!dataUrl) {
    res.status(404).json({ error: `Unknown layer '${layer}'` });
    return;
  }
  const b64 = dataUrl.split(',')[1];
  const buf = Buffer.from(b64, 'base64');
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.send(buf);
});

app.post('/api/route', (req, res) => {
  const parsed = RouteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  const rec = getAnalysis(body.analysisId);
  if (!rec) {
    res.status(404).json({ error: 'Analysis session expired. Re-run the analysis.' });
    return;
  }
  const vehicles = body.vehicleIds.map((id) => getVehicle(id)).filter(Boolean);
  if (vehicles.length === 0) {
    res.status(400).json({ error: 'No known vehicle profiles selected.' });
    return;
  }
  const suit = vehicles.length === 1 ? rec.suitByVehicle.get(vehicles[0]!.id)! : rec.combined;
  const primary = vehicles.length === 1 ? vehicles[0]! : vehicles[0]!;

  const result = findRoute(rec.layers, suit, primary, {
    waypoints: body.waypoints,
    allowWaterCrossing: body.allowWaterCrossing,
    ignoreLimits: body.ignoreLimits,
    caution: body.caution,
  });
  if (!result.ok) {
    res.status(422).json(result);
    return;
  }
  res.json(result);
});

app.post('/api/zones', (req, res) => {
  const parsed = ZonesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  const rec = getAnalysis(body.analysisId);
  if (!rec) {
    res.status(404).json({ error: 'Analysis session expired. Re-run the analysis.' });
    return;
  }
  const vehicles = body.vehicleIds.map((id) => getVehicle(id)).filter(Boolean);
  if (vehicles.length === 0) {
    res.status(400).json({ error: 'No known vehicle profiles selected.' });
    return;
  }
  const suit = vehicles.length === 1 ? rec.suitByVehicle.get(vehicles[0]!.id)! : rec.combined;
  const result = findDeploymentZones(rec.layers, suit, vehicles as any, {
    vehicleIds: vehicles.map((v) => v!.id),
    elementSize: body.elementSize ?? 'platoon',
    siteRadiusM: body.siteRadiusM ?? 300,
    concealmentWeight: body.concealmentWeight ?? 0.45,
    minAreaHa: body.minAreaHa ?? 1.5,
    maxZones: body.maxZones ?? 5,
  });
  rec.zones = result.zones;
  res.json({ zones: result.zones });
});

app.post('/api/point', (req, res) => {
  const parsed = PointSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid request', details: parsed.error.flatten() });
    return;
  }
  const body = parsed.data;
  const rec = getAnalysis(body.analysisId);
  if (!rec) {
    res.status(404).json({ error: 'Analysis session expired. Re-run the analysis.' });
    return;
  }
  const { layers } = rec;
  const px = latLngToPixel(layers.bounds, layers.w, layers.h, { lat: body.lat, lng: body.lng });
  if (px.x < 0 || px.y < 0 || px.x >= layers.w || px.y >= layers.h) {
    res.status(422).json({ error: 'Point is outside the analysed area.' });
    return;
  }
  const i = Math.round(px.y) * layers.w + Math.round(px.x);
  const cls = TERRAIN_CLASSES[layers.classes[i]];
  const sample = (layer: Float32Array) => Math.round(sampleLayer(layer, layers.w, layers.h, px.x, px.y) * 100) / 100;
  const ids = body.vehicleIds ?? [...rec.suitByVehicle.keys()];
  const assessments = ids
    .map((id) => {
      const suit = rec.suitByVehicle.get(id);
      const v = getVehicle(id);
      if (!suit || !v) return null;
      return {
        vehicleId: id,
        vehicleName: v.shortName,
        score: suit.score[i],
        class: suit.mobilityClass[i],
        components: Object.fromEntries(
          Object.entries(suit.components).map(([k, arr]) => [k, Math.round(arr[i] * 100) / 100])
        ),
      };
    })
    .filter(Boolean);

  res.json({
    lat: body.lat,
    lng: body.lng,
    terrainClass: cls,
    elevationM: Math.round(layers.elevation[i]),
    slopeDeg: Math.round(layers.slopeDeg[i] * 10) / 10,
    aspectDeg: Math.round(layers.aspectDeg[i]),
    layers: {
      vegetation: sample(layers.vegetation),
      water: sample(layers.water),
      roughness: sample(layers.roughness),
      softGround: sample(layers.soilSoftness),
      builtup: sample(layers.builtup),
      rockiness: sample(layers.rockiness),
      distToWaterM: Math.round(layers.distToWaterM[i]),
      distToLandM: Math.round(layers.distToLandM[i]),
    },
    assessments,
  });
});

// Serve the built web app when available (single-process production mode).
const here = path.dirname(fileURLToPath(import.meta.url));
const webDist = process.env.GEOPATH_WEB_DIST ?? path.resolve(here, '../../web/dist');
if (fs.existsSync(path.join(webDist, 'index.html'))) {
  app.use(express.static(webDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(webDist, 'index.html'));
  });
  console.log(`Serving web build from ${webDist}`);
}

app.listen(PORT, () => {
  console.log(`GEOPATH API listening on http://localhost:${PORT}`);
});
