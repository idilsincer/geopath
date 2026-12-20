import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Crosshair,
  Eye,
  Layers3,
  MousePointer2,
  Radar,
  Route as RouteIcon,
  ScanLine,
  Satellite,
  ShieldAlert,
  X,
  Download,
  BookOpen,
  FileJson,
  FileText,
} from 'lucide-react';
import AnalysisPanel, { AnalysisOptions } from './components/AnalysisPanel';
import MapView, { Tool } from './components/MapView';
import SuitabilityPanel from './components/SuitabilityPanel';
import TerrainPanel from './components/TerrainPanel';
import RoutePanel from './components/RoutePanel';
import ZonesPanel from './components/ZonesPanel';
import IntelPanel from './components/IntelPanel';
import MethodModal from './components/MethodModal';
import { exportGeoJson, exportReport } from './export';
import {
  api,
  AnalysisResponse,
  BBox,
  DeploymentZone,
  LatLng,
  PointAssessment,
  RouteResult,
  VehicleProfile,
} from './api';
import { PRESETS, formatNumber } from './lib';

type Tab = 'overview' | 'terrain' | 'route' | 'basing' | 'intel';

const DEFAULT_OPTIONS: AnalysisOptions = {
  missionProfile: 'balanced',
  imagery: 'esri',
  allowWaterCrossing: true,
  ignoreLimits: false,
  waterSensitivity: 1,
  vegetationSensitivity: 1,
  elementSize: 'platoon',
  siteRadiusM: 300,
  concealmentWeight: 0.45,
};

export default function App() {
  const [vehicles, setVehicles] = useState<VehicleProfile[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>(['truck-6x6']);
  const [aoi, setAoi] = useState<BBox | null>(PRESETS[0].bbox);
  const [options, setOptions] = useState<AnalysisOptions>(DEFAULT_OPTIONS);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiOnline, setApiOnline] = useState<boolean | null>(null);

  const [tool, setTool] = useState<Tool>('pan');
  const [activeLayer, setActiveLayer] = useState<string | null>('suitability');
  const [layerOpacity, setLayerOpacity] = useState(0.72);
  const [showLabels, setShowLabels] = useState(true);
  const [showZones, setShowZones] = useState(true);
  const [showRoute, setShowRoute] = useState(true);
  const [tab, setTab] = useState<Tab>('overview');

  const [waypoints, setWaypoints] = useState<LatLng[]>([]);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [computingRoute, setComputingRoute] = useState(false);
  const [caution, setCaution] = useState(0.65);

  const [zones, setZones] = useState<DeploymentZone[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [computingZones, setComputingZones] = useState(false);

  const [showMethod, setShowMethod] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const [point, setPoint] = useState<PointAssessment | null>(null);
  const [pointError, setPointError] = useState<string | null>(null);
  const [loadingPoint, setLoadingPoint] = useState(false);
  const toastTimer = useRef<number | null>(null);

  // --- bootstrap ---------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [v, h] = await Promise.all([api.vehicles(), api.health()]);
        if (cancelled) return;
        setVehicles(v.vehicles);
        setApiOnline(h.ok);
      } catch {
        if (!cancelled) setApiOnline(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const flashError = useCallback((msg: string) => {
    setError(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setError(null), 7000);
  }, []);

  const toggleVehicle = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // --- analysis ----------------------------------------------------------
  const runAnalysis = async () => {
    if (!aoi || selectedIds.length === 0) return;
    setAnalyzing(true);
    setError(null);
    try {
      const res = await api.analyze({
        bbox: aoi,
        vehicleIds: selectedIds,
        imagery: options.imagery,
        missionProfile: options.missionProfile,
        allowWaterCrossing: options.allowWaterCrossing,
        ignoreLimits: options.ignoreLimits,
        waterSensitivity: options.waterSensitivity,
        vegetationSensitivity: options.vegetationSensitivity,
        siteRadiusM: options.siteRadiusM,
        concealmentWeight: options.concealmentWeight,
        elementSize: options.elementSize,
        maxZones: 5,
      });
      setAnalysis(res);
      setZones(res.zones);
      setSelectedZoneId(null);
      setWaypoints([]);
      setRoute(null);
      setPoint(null);
      setActiveLayer('suitability');
      setTab('overview');
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Analysis failed');
    } finally {
      setAnalyzing(false);
    }
  };

  // --- route -------------------------------------------------------------
  const addWaypoint = useCallback((p: LatLng) => {
    setWaypoints((prev) => (prev.length >= 8 ? prev : [...prev, p]));
    setRouteError(null);
  }, []);

  const computeRoute = async () => {
    if (!analysis || waypoints.length < 2) return;
    setComputingRoute(true);
    setRouteError(null);
    try {
      const res = await api.route({
        analysisId: analysis.id,
        vehicleIds: selectedIds,
        waypoints,
        allowWaterCrossing: options.allowWaterCrossing,
        ignoreLimits: options.ignoreLimits,
        caution,
      });
      setRoute(res);
      setShowRoute(true);
    } catch (e) {
      setRoute(null);
      setRouteError(e instanceof Error ? e.message : 'Routing failed');
    } finally {
      setComputingRoute(false);
    }
  };

  // --- zones -------------------------------------------------------------
  const recomputeZones = async () => {
    if (!analysis) return;
    setComputingZones(true);
    try {
      const res = await api.zones({
        analysisId: analysis.id,
        vehicleIds: selectedIds,
        elementSize: options.elementSize,
        siteRadiusM: options.siteRadiusM,
        concealmentWeight: options.concealmentWeight,
        maxZones: 5,
      });
      setZones(res.zones);
      setSelectedZoneId(null);
    } catch (e) {
      flashError(e instanceof Error ? e.message : 'Zone search failed');
    } finally {
      setComputingZones(false);
    }
  };

  // --- point intel -------------------------------------------------------
  const inspectPoint = async (p: LatLng) => {
    if (!analysis) return;
    setLoadingPoint(true);
    setPointError(null);
    setTab('intel');
    try {
      const res = await api.point({ analysisId: analysis.id, ...p, vehicleIds: selectedIds });
      setPoint(res);
    } catch (e) {
      setPoint(null);
      setPointError(e instanceof Error ? e.message : 'Point query failed');
    } finally {
      setLoadingPoint(false);
    }
  };

  // --- layer / map helpers ----------------------------------------------
  const layerDef = analysis?.layers.find((layer) => layer.key === activeLayer) ?? null;

  const switchTool = (t: Tool) => {
    if ((t === 'route' || t === 'intel') && !analysis) {
      flashError('Run a terrain analysis first.');
      return;
    }
    setTool(t);
    if (t === 'route') setTab('route');
    if (t === 'intel') setTab('intel');
  };

  const headlineStats = analysis
    ? [
        { label: 'AOI', value: `${analysis.areaKm2} km²` },
        { label: 'Terrain cell', value: `${analysis.resolutionM} m` },
        { label: 'Mobility', value: `${analysis.combined.meanScore}/100` },
        { label: 'Traversable', value: `${(analysis.combined.goPct + analysis.combined.restrictedPct).toFixed(1)}%` },
        { label: 'Relief', value: `${formatNumber(analysis.stats.reliefM)} m` },
        { label: 'Sites', value: `${zones.length}` },
      ]
    : [
        { label: 'AOI', value: aoi ? 'selected' : 'none' },
        { label: 'Status', value: apiOnline === null ? 'connecting' : apiOnline ? 'ready' : 'offline' },
        { label: 'Vehicle profiles', value: `${vehicles.length}` },
      ];

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Radar size={15} />
          </div>
          <div>
            <div className="brand-title">GEOPATH</div>
            <div className="brand-sub">Terrain intelligence · mobility</div>
          </div>
        </div>

        <div className="topbar-stats">
          {headlineStats.map((s) => (
            <div className="stat" key={s.label}>
              <span className="stat-label">{s.label}</span>
              <span className="stat-value">{s.value}</span>
            </div>
          ))}
        </div>

        {analysis && (
          <div style={{ position: 'relative', display: 'flex', gap: 6 }}>
            <button
              className="btn ghost"
              style={{ width: 'auto', padding: '6px 10px', fontSize: 9.5 }}
              onClick={() => setExportOpen((v) => !v)}
            >
              <Download size={11} /> Export
            </button>
            {exportOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 32,
                  right: 0,
                  width: 208,
                  background: 'var(--bg-1)',
                  border: '1px solid var(--line-strong)',
                  borderRadius: 5,
                  padding: 4,
                  zIndex: 2000,
                  boxShadow: '0 12px 34px rgba(0,0,0,0.6)',
                }}
              >
                <button
                  className="btn ghost"
                  style={{ border: 'none', justifyContent: 'flex-start', fontSize: 10 }}
                  onClick={() => {
                    exportGeoJson(analysis, zones, route);
                    setExportOpen(false);
                  }}
                >
                  <FileJson size={11} /> GeoJSON (AOI, sites, route)
                </button>
                <button
                  className="btn ghost"
                  style={{ border: 'none', justifyContent: 'flex-start', fontSize: 10 }}
                  onClick={() => {
                    exportReport(analysis, zones, route);
                    setExportOpen(false);
                  }}
                >
                  <FileText size={11} /> Text assessment report
                </button>
              </div>
            )}
          </div>
        )}

        <button
          className="btn ghost"
          style={{ width: 'auto', padding: '6px 10px', fontSize: 9.5 }}
          onClick={() => setShowMethod(true)}
        >
          <BookOpen size={11} /> Method
        </button>

        <div className="status-pill">
          <span
            className={`dot ${apiOnline === false ? 'err' : apiOnline === null ? 'warn' : ''} ${analyzing ? 'pulse' : ''}`}
          />
          {analyzing ? 'ANALYSING' : apiOnline === false ? 'API OFFLINE' : analysis ? 'LIVE' : 'STANDBY'}
        </div>
      </header>

      <div className="main">
        <aside className="sidebar">
          <div className="sidebar-scroll">
            <AnalysisPanel
              vehicles={vehicles}
              selectedVehicleIds={selectedIds}
              onToggleVehicle={toggleVehicle}
              aoi={aoi}
              onAoiChange={(b) => {
                setAoi(b);
                setAnalysis(null);
                setRoute(null);
                setWaypoints([]);
                setPoint(null);
              }}
              options={options}
              onOptionsChange={setOptions}
              onAnalyze={runAnalysis}
              analyzing={analyzing}
              hasAnalysis={Boolean(analysis)}
              tool={tool}
              onSwitchTool={() => setTool(tool === 'aoi' ? 'pan' : 'aoi')}
            />
          </div>
        </aside>

        <main className="map-wrap">
          <MapView
            analysis={analysis}
            aoi={aoi}
            activeLayer={activeLayer}
            layerOpacity={layerOpacity}
            showLabels={showLabels}
            showZones={showZones}
            showRoute={showRoute}
            zones={zones}
            selectedZoneId={selectedZoneId}
            route={route}
            routeWaypoints={waypoints}
            point={point}
            tool={tool}
            onAoiChange={setAoi}
            onAddWaypoint={addWaypoint}
            onInspectPoint={inspectPoint}
            onSelectZone={(z) => {
              setSelectedZoneId(z?.id ?? null);
              if (z) setTab('basing');
            }}
            onToolChange={setTool}
          />

          <div className="map-overlay map-toolbar">
            {(
              [
                ['pan', 'Pan', <MousePointer2 size={12} />],
                ['aoi', 'AOI', <ScanLine size={12} />],
                ['route', 'Route', <RouteIcon size={12} />],
                ['intel', 'Inspect', <Crosshair size={12} />],
              ] as const
            ).map(([key, label, icon]) => (
              <button
                key={key}
                className={`tool ${tool === key ? 'active' : ''}`}
                onClick={() => switchTool(key)}
                title={label}
              >
                {icon}
                {label}
              </button>
            ))}
            <div style={{ width: 1, background: 'var(--line)', margin: '3px 2px' }} />
            <button
              className={`tool ${showZones ? 'active' : ''}`}
              onClick={() => setShowZones((v) => !v)}
              title="Toggle basing sites"
            >
              <Eye size={12} />
              Sites
            </button>
            <button
              className={`tool ${showRoute ? 'active' : ''}`}
              onClick={() => setShowRoute((v) => !v)}
              title="Toggle route"
              disabled={!route}
              style={{ opacity: route ? 1 : 0.4 }}
            >
              <RouteIcon size={12} />
              Route
            </button>
            <button
              className={`tool ${showLabels ? 'active' : ''}`}
              onClick={() => setShowLabels((v) => !v)}
              title="Toggle place labels"
            >
              <Satellite size={12} />
              Labels
            </button>
          </div>

          {analysis && activeLayer && layerDef && (
            <div className="map-overlay map-legend">
              <div className="legend-title">{layerDef.label}</div>
              <div
                className="legend-ramp"
                style={{ background: `linear-gradient(90deg, ${layerDef.legend.join(',')})` }}
              />
              <div className="legend-scale">
                <span>{layerDef.key === 'suitability' ? 'NO-GO' : 'LOW'}</span>
                <span>{layerDef.key === 'suitability' ? 'GO' : 'HIGH'}</span>
              </div>
              {layerDef.key === 'suitability' && (
                <div className="legend-items">
                  <div className="legend-item">
                    <span className="legend-swatch" style={{ background: '#56c271' }} /> Go (≥62)
                  </div>
                  <div className="legend-item">
                    <span className="legend-swatch" style={{ background: '#e3b341' }} /> Restricted (38–62)
                  </div>
                  <div className="legend-item">
                    <span className="legend-swatch" style={{ background: '#e25555' }} /> No-go (&lt;38)
                  </div>
                </div>
              )}
              {layerDef.key === 'slope' && (
                <div className="legend-scale" style={{ marginTop: 3 }}>
                  <span>0°</span>
                  <span>25°+</span>
                </div>
              )}
            </div>
          )}

          <div className="map-overlay map-hint">
            {tool === 'aoi' && (
              <>
                <ScanLine size={12} style={{ color: 'var(--accent)' }} /> Drag a rectangle to set the area of interest
              </>
            )}
            {tool === 'route' && (
              <>
                <RouteIcon size={12} style={{ color: 'var(--amber)' }} /> Click to place waypoints · {waypoints.length}/8
              </>
            )}
            {tool === 'intel' && (
              <>
                <Crosshair size={12} style={{ color: 'var(--accent)' }} /> Click a location for a terrain readout
              </>
            )}
            {tool === 'pan' && !analysis && (
              <>
                <Layers3 size={12} style={{ color: 'var(--accent)' }} /> Select an AOI and run the terrain analysis to begin
              </>
            )}
            {tool === 'pan' && analysis && (
              <>
                <Activity size={12} style={{ color: 'var(--accent)' }} /> Scroll to zoom · drag to pan · hover layers in
                the right panel
              </>
            )}
          </div>

          {analysis && (
            <div className="scale-bar">
              <span className="scale-line" />
              {Math.round(analysis.resolutionM * 10)} m ≈ 10 px · z{analysis.imagery.zoom}
            </div>
          )}
        </main>

        <aside className="sidebar right">
          <div className="panel-tabs">
            {(
              [
                ['overview', 'Mobility'],
                ['terrain', 'Terrain'],
                ['route', 'Route'],
                ['basing', 'Basing'],
                ['intel', 'Intel'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`panel-tab ${tab === key ? 'active' : ''}`}
                onClick={() => setTab(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="sidebar-scroll">
            {!analysis ? (
              <div className="empty">
                <div className="icon">
                  <ShieldAlert size={22} style={{ color: 'var(--line-strong)' }} />
                </div>
                <div style={{ marginBottom: 8, color: 'var(--text-1)' }}>No terrain analysis yet</div>
                <div style={{ maxWidth: 240, margin: '0 auto' }}>
                  1. Choose an area of interest
                  <br />
                  2. Select vehicle profiles
                  <br />
                  3. Run the terrain analysis
                  <br />
                  4. Plan routes and basing sites
                </div>
              </div>
            ) : tab === 'overview' ? (
              <SuitabilityPanel
                analysis={analysis}
                vehicles={vehicles}
                selectedVehicleIds={selectedIds}
                activeLayer={activeLayer}
                onSelectLayer={setActiveLayer}
              />
            ) : tab === 'terrain' ? (
              <TerrainPanel
                analysis={analysis}
                activeLayer={activeLayer}
                onSelectLayer={(k) => setActiveLayer(k ?? null)}
                layerOpacity={layerOpacity}
                onOpacity={setLayerOpacity}
              />
            ) : tab === 'route' ? (
              <RoutePanel
                vehicles={vehicles}
                selectedVehicleIds={selectedIds}
                waypoints={waypoints}
                route={route}
                routeError={routeError}
                computing={computingRoute}
                caution={caution}
                onCaution={setCaution}
                onCompute={computeRoute}
                onClear={() => {
                  setWaypoints([]);
                  setRoute(null);
                  setRouteError(null);
                }}
                onRemoveWaypoint={(i) => setWaypoints((prev) => prev.filter((_, idx) => idx !== i))}
                tool={tool}
                onPickOnMap={() => switchTool(tool === 'route' ? 'pan' : 'route')}
                allowWaterCrossing={options.allowWaterCrossing}
                ignoreLimits={options.ignoreLimits}
              />
            ) : tab === 'basing' ? (
              <ZonesPanel
                zones={zones}
                selectedZoneId={selectedZoneId}
                onSelect={(z) => {
                  setSelectedZoneId(z?.id ?? null);
                  if (z) setActiveLayer('suitability');
                }}
                onRecalculate={recomputeZones}
                computing={computingZones}
                elementSize={options.elementSize}
                onElementSize={(s) => setOptions((o) => ({ ...o, elementSize: s }))}
                siteRadiusM={options.siteRadiusM}
                onRadius={(v) => setOptions((o) => ({ ...o, siteRadiusM: v }))}
                concealmentWeight={options.concealmentWeight}
                onConcealment={(v) => setOptions((o) => ({ ...o, concealmentWeight: v }))}
              />
            ) : (
              <IntelPanel
                point={point}
                loading={loadingPoint}
                onPickOnMap={() => switchTool(tool === 'intel' ? 'pan' : 'intel')}
                tool={tool}
                vehicles={vehicles}
                pointError={pointError}
              />
            )}
          </div>
        </aside>
      </div>

      {showMethod && <MethodModal onClose={() => setShowMethod(false)} />}

      {error && (
        <div className="toast">
          <ShieldAlert size={15} style={{ color: 'var(--red)', flexShrink: 0 }} />
          <span style={{ flex: 1 }}>{error}</span>
          <button className="icon-btn" onClick={() => setError(null)}>
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
