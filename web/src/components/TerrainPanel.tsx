import { AnalysisResponse } from '../api';
import { formatNumber } from '../lib';
import { Layers, Mountain, Droplets, Trees, Building2, Waves } from 'lucide-react';

interface Props {
  analysis: AnalysisResponse;
  activeLayer: string | null;
  onSelectLayer: (key: string | null) => void;
  layerOpacity: number;
  onOpacity: (v: number) => void;
}

const CLASS_COLORS: Record<string, string> = {
  water: '#3b82c4',
  dense_vegetation: '#1f7a34',
  sparse_vegetation: '#5ea34a',
  cropland: '#a3a83f',
  bare_soil: '#a8825a',
  rock: '#9aa0a6',
  builtup: '#c25c5c',
};

const CLASS_LABELS: Record<string, string> = {
  water: 'Water',
  dense_vegetation: 'Dense vegetation',
  sparse_vegetation: 'Sparse vegetation',
  cropland: 'Cropland / open',
  bare_soil: 'Bare soil / sand',
  rock: 'Rock / scree',
  builtup: 'Built-up / hard surface',
};

export default function TerrainPanel({ analysis, activeLayer, onSelectLayer, layerOpacity, onOpacity }: Props) {
  const s = analysis.stats;
  return (
    <div style={{ padding: 14 }}>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-label">Elevation range</div>
          <div className="kpi-value">
            {formatNumber(s.elevationMin)}–{formatNumber(s.elevationMax)}
            <small>m</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Relief</div>
          <div className="kpi-value">
            {formatNumber(s.reliefM)}
            <small>m</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Mean slope</div>
          <div className="kpi-value">
            {s.slopeMeanDeg}
            <small>°</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Slope P95</div>
          <div className="kpi-value" style={{ color: s.slopeP95Deg > 20 ? 'var(--amber)' : undefined }}>
            {s.slopeP95Deg}
            <small>°</small>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-head">
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-1)' }}>
            Terrain composition
          </div>
          <span className="mono" style={{ fontSize: 9.5, color: 'var(--text-2)' }}>
            {analysis.imagery.source === 'esri' ? 'OPTICAL SAT' : 'STREET'}
          </span>
        </div>
        {Object.entries(analysis.classShares).map(([key, pct]) => (
          <div className="factor-row" key={key}>
            <span
              className="legend-swatch"
              style={{ background: CLASS_COLORS[key] ?? '#777', width: 8, height: 8 }}
            />
            <div className="factor-name" style={{ width: 130 }}>
              {CLASS_LABELS[key] ?? key}
            </div>
            <div className="factor-track">
              <div
                className="factor-fill"
                style={{ width: `${pct}%`, background: CLASS_COLORS[key] ?? '#777' }}
              />
            </div>
            <div className="factor-val">{pct}%</div>
          </div>
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-1)' }}>
            Analysis layers
          </div>
          <Layers size={12} style={{ color: 'var(--text-2)' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button
            className={`chip ${activeLayer === null ? 'active' : ''}`}
            style={{ justifyContent: 'flex-start', textAlign: 'left', borderRadius: 3, padding: '6px 9px' }}
            onClick={() => onSelectLayer(null)}
          >
            Imagery only
          </button>
          {analysis.layers.map((l) => {
            const active = activeLayer === l.key;
            return (
              <button
                key={l.key}
                className={`chip ${active ? 'active' : ''}`}
                onClick={() => onSelectLayer(active ? null : l.key)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  borderRadius: 3,
                  padding: '5px 8px',
                  textAlign: 'left',
                  justifyContent: 'flex-start',
                }}
                title={l.description}
              >
                <span
                  style={{
                    width: 26,
                    height: 12,
                    borderRadius: 2,
                    flexShrink: 0,
                    background: `linear-gradient(90deg, ${l.legend.join(',')})`,
                  }}
                />
                <span style={{ flex: 1, fontSize: 10.5 }}>{l.label}</span>
                <span className="mono" style={{ fontSize: 8.5, color: 'var(--text-2)' }}>
                  {l.unit}
                </span>
              </button>
            );
          })}
        </div>
        <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
          <div className="label">
            Overlay opacity <span className="val">{Math.round(layerOpacity * 100)}%</span>
          </div>
          <input
            type="range"
            min={0.15}
            max={1}
            step={0.05}
            value={layerOpacity}
            onChange={(e) => onOpacity(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">Detection indices</div>
        <div className="metric-grid">
          <div className="metric">
            <div className="metric-label"><Droplets size={9} /> Water</div>
            <div className="metric-value">{s.waterPct}%</div>
          </div>
          <div className="metric">
            <div className="metric-label"><Trees size={9} /> Vegetation</div>
            <div className="metric-value">{s.vegetationPct}%</div>
          </div>
          <div className="metric">
            <div className="metric-label"><Building2 size={9} /> Built-up</div>
            <div className="metric-value">{s.builtupPct}%</div>
          </div>
          <div className="metric">
            <div className="metric-label"><Mountain size={9} /> Rough</div>
            <div className="metric-value">{s.roughPct}%</div>
          </div>
          <div className="metric">
            <div className="metric-label"><Waves size={9} /> Res.</div>
            <div className="metric-value">{analysis.resolutionM} m</div>
          </div>
          <div className="metric">
            <div className="metric-label">Zoom</div>
            <div className="metric-value">z{analysis.imagery.zoom}</div>
          </div>
        </div>
      </div>

      <div className="tiny" style={{ lineHeight: 1.6 }}>
        {analysis.imagery.attribution}
        <br />
        {analysis.elevation.attribution}
        <br />
        Processed {analysis.size.w}×{analysis.size.h} px in {analysis.timingMs} ms ·{' '}
        {analysis.imagery.tileCount + analysis.elevation.tileCount} tiles
      </div>
    </div>
  );
}
