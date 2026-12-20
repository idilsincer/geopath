import { PointAssessment, VehicleProfile } from '../api';
import { classLabel, scoreColor } from '../lib';
import { Crosshair, Info } from 'lucide-react';

interface Props {
  point: PointAssessment | null;
  loading: boolean;
  onPickOnMap: () => void;
  tool: string;
  vehicles: VehicleProfile[];
  pointError: string | null;
}

const COMPONENT_LABELS: Record<string, string> = {
  slope: 'Slope / grade',
  roughness: 'Surface roughness',
  water: 'Water',
  vegetation: 'Vegetation',
  soil: 'Soft ground',
  obstacle: 'Obstacles',
};

export default function IntelPanel({ point, loading, onPickOnMap, tool, pointError }: Props) {
  return (
    <div style={{ padding: 14 }}>
      <button className={`btn ${tool === 'intel' ? 'primary' : ''}`} onClick={onPickOnMap}>
        <Crosshair size={12} />
        {tool === 'intel' ? 'Click map to inspect…' : 'Inspect a point on map'}
      </button>

      {pointError && (
        <div style={{ marginTop: 10, color: 'var(--red)', fontSize: 10.5 }}>{pointError}</div>
      )}

      {!point && !loading && (
        <div className="empty">
          <div className="icon">
            <Info size={20} style={{ color: 'var(--line-strong)' }} />
          </div>
          Click any location inside the analysed area for a full terrain and mobility readout.
        </div>
      )}

      {loading && (
        <div className="empty">
          <span className="spinner" style={{ display: 'inline-block' }} />
          <div style={{ marginTop: 8 }}>Sampling terrain…</div>
        </div>
      )}

      {point && (
        <>
          <div className="card" style={{ marginTop: 10 }}>
            <div className="card-head">
              <span className="mono" style={{ fontSize: 10, color: 'var(--text-1)' }}>
                {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
              </span>
              <span className="badge neutral">{point.terrainClass.replace(/_/g, ' ')}</span>
            </div>
            <div className="metric-grid">
              <div className="metric">
                <div className="metric-label">Elevation</div>
                <div className="metric-value">{point.elevationM} m</div>
              </div>
              <div className="metric">
                <div className="metric-label">Slope</div>
                <div className="metric-value">{point.slopeDeg}°</div>
              </div>
              <div className="metric">
                <div className="metric-label">Aspect</div>
                <div className="metric-value">{point.aspectDeg}°</div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">Surface indices</div>
            {[
              ['Vegetation', point.layers.vegetation],
              ['Water likelihood', point.layers.water],
              ['Surface roughness', point.layers.roughness],
              ['Soft ground', point.layers.softGround],
              ['Built-up', point.layers.builtup],
              ['Rockiness', point.layers.rockiness],
            ].map(([label, v]) => (
              <div className="factor-row" key={label as string}>
                <div className="factor-name">{label}</div>
                <div className="factor-track">
                  <div
                    className="factor-fill"
                    style={{
                      width: `${Math.round((v as number) * 100)}%`,
                      background:
                        (label as string) === 'Soft ground' || (label as string) === 'Water likelihood'
                          ? '#4a9fe0'
                          : '#37d6c4',
                    }}
                  />
                </div>
                <div className="factor-val">{Math.round((v as number) * 100)}</div>
              </div>
            ))}
            <div className="tiny" style={{ marginTop: 6 }}>
              Distance to water: {point.layers.distToWaterM} m · distance to dry land: {point.layers.distToLandM} m
            </div>
          </div>

          <div className="label" style={{ marginBottom: 7 }}>
            Vehicle assessments here
          </div>
          {point.assessments.map((a) => {
            const cl = classLabel(a.class);
            return (
              <div className="card" key={a.vehicleId}>
                <div className="card-head">
                  <span style={{ fontSize: 11.5 }}>{a.vehicleName}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`badge ${cl.cls}`}>{cl.label}</span>
                    <span className="mono" style={{ fontSize: 14, color: scoreColor(a.score) }}>
                      {a.score}
                    </span>
                  </div>
                </div>
                {Object.entries(a.components).map(([key, v]) => (
                  <div className="factor-row" key={key}>
                    <div className="factor-name">{COMPONENT_LABELS[key] ?? key}</div>
                    <div className="factor-track">
                      <div
                        className="factor-fill"
                        style={{ width: `${Math.round(v * 100)}%`, background: scoreColor(v * 100) }}
                      />
                    </div>
                    <div className="factor-val">{Math.round(v * 100)}</div>
                  </div>
                ))}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}
