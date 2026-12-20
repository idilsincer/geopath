import { AnalysisResponse, DeploymentZone, RouteResult } from './api';

function download(filename: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const round = (n: number, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

export function exportGeoJson(
  analysis: AnalysisResponse,
  zones: DeploymentZone[],
  route: RouteResult | null
) {
  const features: unknown[] = [];
  const b = analysis.bounds;

  features.push({
    type: 'Feature',
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [b.west, b.south],
          [b.east, b.south],
          [b.east, b.north],
          [b.west, b.north],
          [b.west, b.south],
        ],
      ],
    },
    properties: {
      kind: 'aoi',
      areaKm2: analysis.areaKm2,
      resolutionM: analysis.resolutionM,
      meanMobility: analysis.combined.meanScore,
      goPct: analysis.combined.goPct,
      restrictedPct: analysis.combined.restrictedPct,
      nogoPct: analysis.combined.nogoPct,
      vehicles: analysis.query.vehicles.map((v) => v.id).join(','),
      missionProfile: analysis.query.missionProfile,
    },
  });

  for (const z of zones) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Polygon',
        coordinates: [[...z.polygon.map((p) => [round(p.lng), round(p.lat)]), [round(z.polygon[0].lng), round(z.polygon[0].lat)]]],
      },
      properties: {
        kind: 'deployment_zone',
        rank: z.rank,
        capacity: z.capacityLabel,
        vehicles: z.capacity,
        usableHa: z.usableHa,
        meanMobility: z.meanScore,
        concealment: z.concealment,
        coverFromAir: z.coverFromAir,
        meanSlopeDeg: z.meanSlopeDeg,
        maxSideSlopeDeg: z.maxSideSlopeDeg,
        softGroundPct: z.softGroundPct,
        waterDistM: z.waterDistM,
        accessDistM: z.roadDistM,
        confidence: z.confidence,
        reasons: z.reasons.join(' | '),
      },
    });
  }

  if (route) {
    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: route.coordinates.map((c) => [round(c.lng), round(c.lat)]),
      },
      properties: {
        kind: 'route',
        distanceM: route.distanceM,
        durationMin: route.durationMin,
        avgScore: route.avgScore,
        minScore: route.minScore,
        maxGradePct: route.maxGradePct,
        ascentM: route.ascentM,
        descentM: route.descentM,
        waterCrossingsM: route.waterCrossingsM,
        fuelL: route.fuelL,
        warnings: route.warnings.join(' | '),
      },
    });
  }

  download(
    `geopath-${analysis.id}.geojson`,
    'application/geo+json',
    JSON.stringify({ type: 'FeatureCollection', features }, null, 2)
  );
}

export function exportReport(
  analysis: AnalysisResponse,
  zones: DeploymentZone[],
  route: RouteResult | null
) {
  const lines: string[] = [];
  const b = analysis.bounds;
  const stamp = new Date().toISOString();

  lines.push('GEOPATH — TERRAIN MOBILITY ASSESSMENT');
  lines.push('='.repeat(64));
  lines.push(`Generated      : ${stamp}`);
  lines.push(`Analysis ID    : ${analysis.id}`);
  lines.push(`AOI            : N ${b.north.toFixed(5)}  S ${b.south.toFixed(5)}  E ${b.east.toFixed(5)}  W ${b.west.toFixed(5)}`);
  lines.push(`Area           : ${analysis.areaKm2} km²   Raster: ${analysis.size.w}×${analysis.size.h} px @ ${analysis.resolutionM} m/px`);
  lines.push(`Imagery        : ${analysis.imagery.source} z${analysis.imagery.zoom} (${analysis.imagery.attribution})`);
  lines.push(`Elevation      : ${analysis.elevation.attribution}`);
  lines.push(`Mission profile: ${analysis.query.missionProfile}`);
  lines.push(`Vehicles       : ${analysis.query.vehicles.map((v) => v.name).join('; ')}`);
  lines.push(`Water crossing : ${analysis.query.allowWaterCrossing ? 'permitted' : 'prohibited'}   Limits override: ${analysis.query.ignoreLimits ? 'ON' : 'off'}`);
  lines.push('');
  lines.push('1. TERRAIN');
  lines.push('-'.repeat(64));
  lines.push(`Elevation ${analysis.stats.elevationMin}–${analysis.stats.elevationMax} m (mean ${analysis.stats.elevationMean} m, relief ${analysis.stats.reliefM} m)`);
  lines.push(`Mean slope ${analysis.stats.slopeMeanDeg}°, P95 ${analysis.stats.slopeP95Deg}°`);
  lines.push(`Water ${analysis.stats.waterPct}%  Vegetation ${analysis.stats.vegetationPct}%  Built-up ${analysis.stats.builtupPct}%  Rough ${analysis.stats.roughPct}%`);
  lines.push('Class shares: ' + Object.entries(analysis.classShares).map(([k, v]) => `${k} ${v}%`).join(', '));
  lines.push('');
  lines.push('2. MOBILITY — CONVOY');
  lines.push('-'.repeat(64));
  const c = analysis.combined;
  lines.push(`Mean score ${c.meanScore}/100 · GO ${c.goPct}% · RESTRICTED ${c.restrictedPct}% · NO-GO ${c.nogoPct}%`);
  lines.push('Limiting factors: ' + c.limitingFactors.map((f) => `${f.label} ${f.sharePct}%`).join(', '));
  if (c.worstVehicleShare) lines.push('Constrained by: ' + c.worstVehicleShare.map((w) => `${w.label} ${w.sharePct}%`).join(', '));
  lines.push('');
  for (const p of analysis.perVehicle) {
    lines.push(`  ${p.vehicleName}`);
    lines.push(`    score ${p.meanScore} · GO ${p.goPct}% · RESTR ${p.restrictedPct}% · NO-GO ${p.nogoPct}%`);
    lines.push(`    grade limit ${p.gradeLimitDeg}° · wading ${p.wadingDepthM} m`);
    if (p.limitingFactors.length) lines.push('    constraints: ' + p.limitingFactors.map((f) => `${f.label} ${f.sharePct}%`).join(', '));
  }
  lines.push('');
  lines.push('3. DEPLOYMENT AREAS');
  lines.push('-'.repeat(64));
  if (zones.length === 0) lines.push('  No qualifying sites.');
  for (const z of zones) {
    lines.push(`  #${z.rank} ${z.capacityLabel} — ${z.centroid.lat.toFixed(5)}, ${z.centroid.lng.toFixed(5)} (r ${z.radiusM} m)`);
    lines.push(`     mobility ${z.meanScore} · concealment ${Math.round(z.concealment * 100)}% · usable ${z.usableHa} ha · slope ${z.meanSlopeDeg}°`);
    lines.push(`     water ${z.waterDistM} m · access ${z.roadDistM >= 0 ? z.roadDistM + ' m' : 'n/a'} · soft ground ${z.softGroundPct}% · capacity ~${z.capacity} veh · confidence ${z.confidence}%`);
    for (const r of z.reasons) lines.push(`     - ${r}`);
  }
  lines.push('');
  lines.push('4. ROUTE');
  lines.push('-'.repeat(64));
  if (!route) lines.push('  No route computed.');
  else {
    lines.push(`  Distance ${(route.distanceM / 1000).toFixed(2)} km · duration ${Math.round(route.durationMin)} min · fuel ${route.fuelL} L`);
    lines.push(`  Mean score ${route.avgScore} · minimum ${route.minScore} · max grade ${route.maxGradePct}% (${route.maxSlopeDeg}°)`);
    lines.push(`  Ascent ${route.ascentM} m · descent ${route.descentM} m · water ${route.waterCrossingsM} m`);
    lines.push(`  Waypoints: ${route.waypointHits}`);
    for (const w of route.warnings) lines.push(`  ! ${w}`);
  }
  lines.push('');
  lines.push('5. NOTES');
  lines.push('-'.repeat(64));
  lines.push('Scores derive from optical imagery indices and DEM derivatives;');
  lines.push('they are planning estimates, not verified trafficability. Ground');
  lines.push('reconnaissance is required before movement or occupation.');
  lines.push('');
  lines.push(`Processed in ${analysis.timingMs} ms · ${analysis.imagery.tileCount + analysis.elevation.tileCount} tiles.`);

  download(`geopath-report-${analysis.id}.txt`, 'text/plain', lines.join('\n'));
}
