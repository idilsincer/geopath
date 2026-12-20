import { AnalysisResponse, SuitabilitySummary, VehicleProfile } from '../api';
import { scoreColor } from '../lib';
import { AlertTriangle, Gauge, Layers3 } from 'lucide-react';

interface Props {
  analysis: AnalysisResponse;
  vehicles: VehicleProfile[];
  selectedVehicleIds: string[];
  activeLayer: string | null;
  onSelectLayer: (key: string | null) => void;
}

function CardHead({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="card-head">
      <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-1)' }}>
        {children}
      </div>
      {right}
    </div>
  );
}

function SummaryBlock({ s, compact = false }: { s: SuitabilitySummary; compact?: boolean }) {
  const total = s.goPct + s.restrictedPct + s.nogoPct || 1;
  return (
    <>
      <div className="bar-stack" title="GO / RESTRICTED / NO-GO share">
        <div style={{ width: `${(s.goPct / total) * 100}%`, background: '#56c271' }} />
        <div style={{ width: `${(s.restrictedPct / total) * 100}%`, background: '#e3b341' }} />
        <div style={{ width: `${(s.nogoPct / total) * 100}%`, background: '#e25555' }} />
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, fontFamily: 'var(--mono)', color: 'var(--text-2)' }}>
        <span style={{ color: '#56c271' }}>GO {s.goPct}%</span>
        <span style={{ color: '#e3b341' }}>RESTR {s.restrictedPct}%</span>
        <span style={{ color: '#e25555' }}>NO-GO {s.nogoPct}%</span>
      </div>
      {!compact && (
        <div className="histogram">
          {s.histogram.map((v, i) => {
            const max = Math.max(...s.histogram, 1);
            return (
              <div
                key={i}
                className="bar"
                style={{
                  height: `${Math.max(2, (v / max) * 100)}%`,
                  background: scoreColor(i * 10 + 5),
                  opacity: 0.85,
                }}
                title={`${i * 10}–${i * 10 + 10}: ${v}`}
              />
            );
          })}
        </div>
      )}
    </>
  );
}

export default function SuitabilityPanel({ analysis, vehicles, selectedVehicleIds, activeLayer, onSelectLayer }: Props) {
  const combined = analysis.combined;
  const topFactors = combined.limitingFactors;
  const mapVehicleKey = activeLayer?.startsWith('vehicle:') ? activeLayer.slice(8) : null;

  return (
    <div style={{ padding: 14 }}>
      <div className="kpi-grid">
        <div className="kpi">
          <div className="kpi-label">Mean mobility</div>
          <div className="kpi-value" style={{ color: scoreColor(combined.meanScore) }}>
            {combined.meanScore}
            <small>/100</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Traversable</div>
          <div className="kpi-value" style={{ color: '#56c271' }}>
            {(combined.goPct + combined.restrictedPct).toFixed(1)}
            <small>%</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Area analysed</div>
          <div className="kpi-value">
            {analysis.areaKm2}
            <small>km²</small>
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">DEM posting</div>
          <div className="kpi-value">
            {analysis.resolutionM}
            <small>m/px</small>
          </div>
        </div>
      </div>

      <div className="card">
        <CardHead right={<span className="badge neutral">convoy</span>}>Overall suitability</CardHead>
        <SummaryBlock s={combined} />
        {combined.worstVehicleShare && combined.worstVehicleShare.length > 0 && (
          <div style={{ marginTop: 9 }}>
            <div className="tiny" style={{ marginBottom: 4 }}>CONSTRAINED BY</div>
            {combined.worstVehicleShare.map((w) => (
              <div className="factor-row" key={w.label}>
                <div className="factor-name">{w.label}</div>
                <div className="factor-track">
                  <div className="factor-fill" style={{ width: `${w.sharePct}%`, background: '#4a9fe0' }} />
                </div>
                <div className="factor-val">{w.sharePct}%</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <CardHead right={<Gauge size={12} style={{ color: 'var(--text-2)' }} />}>Limiting factors</CardHead>
        {topFactors.length === 0 && <div className="tiny">No significant constraints detected.</div>}
        {topFactors.map((f) => (
          <div className="factor-row" key={f.factor}>
            <div className="factor-name">{f.label}</div>
            <div className="factor-track">
              <div className="factor-fill" style={{ width: `${f.sharePct}%` }} />
            </div>
            <div className="factor-val">{f.sharePct}%</div>
          </div>
        ))}
        <div className="tiny" style={{ marginTop: 6 }}>
          Share of restricted/no-go cells where this factor is the dominant constraint.
        </div>
      </div>

      <div className="divider" />
      <div className="label" style={{ marginBottom: 8 }}>
        Per-vehicle breakdown
      </div>
      {selectedVehicleIds.map((id) => {
        const s = analysis.perVehicle.find((p) => p.vehicleId === id);
        const v = vehicles.find((x) => x.id === id);
        if (!s) return null;
        const active = mapVehicleKey === id;
        return (
          <div
            key={id}
            className="card"
            style={{
              cursor: 'pointer',
              borderColor: active ? 'var(--accent-dim)' : undefined,
              background: active ? 'rgba(55,214,196,0.05)' : undefined,
            }}
            onClick={() => onSelectLayer(active ? 'suitability' : `vehicle:${id}`)}
          >
            <CardHead
              right={
                <span className="mono" style={{ fontSize: 10, color: scoreColor(s.meanScore) }}>
                  {s.meanScore}
                </span>
              }
            >
              {v?.shortName ?? s.vehicleName}
            </CardHead>
            <SummaryBlock s={s} compact />
            <div className="metric-grid" style={{ marginTop: 7 }}>
              <div className="metric">
                <div className="metric-label">Grade limit</div>
                <div className="metric-value">{s.gradeLimitDeg}°</div>
              </div>
              <div className="metric">
                <div className="metric-label">Wading</div>
                <div className="metric-value">{s.wadingDepthM} m</div>
              </div>
              <div className="metric">
                <div className="metric-label">View</div>
                <div className="metric-value" style={{ color: active ? 'var(--accent)' : 'var(--text-2)', fontSize: 10 }}>
                  {active ? 'ON MAP' : 'CLICK'}
                </div>
              </div>
            </div>
            {s.limitingFactors.length > 0 && (
              <div className="tiny" style={{ marginTop: 6 }}>
                Primary constraint: <span style={{ color: 'var(--amber)' }}>{s.limitingFactors[0].label}</span>
              </div>
            )}
          </div>
        );
      })}

      <div className="card" style={{ borderStyle: 'dashed' }}>
        <CardHead right={<Layers3 size={12} style={{ color: 'var(--text-2)' }} />}>Interpretation</CardHead>
        <div className="tiny">
          Scores combine slope, surface roughness, soft-ground bearing capacity, vegetation density, water obstacles and
          built-up obstruction using each vehicle's technical limits. A single hard limit (grade, wading, bearing) forces
          a no-go classification.
        </div>
        {combined.nogoPct > 40 && (
          <div style={{ display: 'flex', gap: 7, marginTop: 8, color: 'var(--amber)', fontSize: 10.5 }}>
            <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>High no-go share. Consider a lighter profile, water-crossing override, or a smaller AOI on better ground.</span>
          </div>
        )}
      </div>
    </div>
  );
}
