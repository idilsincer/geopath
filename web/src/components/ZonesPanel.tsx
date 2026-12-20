import { useState } from 'react';
import { DeploymentZone } from '../api';
import { scoreColor } from '../lib';
import { Crosshair, RefreshCw, Tent, Eye, Droplets, Route as RouteIcon } from 'lucide-react';

interface Props {
  zones: DeploymentZone[];
  selectedZoneId: string | null;
  onSelect: (z: DeploymentZone | null) => void;
  onRecalculate: () => void;
  computing: boolean;
  elementSize: string;
  onElementSize: (s: 'team' | 'platoon' | 'company' | 'battalion') => void;
  siteRadiusM: number;
  onRadius: (v: number) => void;
  concealmentWeight: number;
  onConcealment: (v: number) => void;
}

export default function ZonesPanel(props: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div style={{ padding: 14 }}>
      <div className="card">
        <div className="card-head">
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-1)' }}>
            Basing / assembly areas
          </div>
          <Tent size={12} style={{ color: 'var(--text-2)' }} />
        </div>
        <div className="tiny" style={{ marginBottom: 9 }}>
          Sites balance trafficability, concealment from aerial observation, flatness and water access. Ranked by
          composite site score.
        </div>

        <div className="field">
          <div className="label">Element</div>
          <div className="segmented">
            {(
              [
                ['team', 'Team'],
                ['platoon', 'Plt'],
                ['company', 'Coy'],
                ['battalion', 'Bn'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                className={props.elementSize === k ? 'active' : ''}
                onClick={() => props.onElementSize(k)}
              >
                {l}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <div className="label">
            Site radius <span className="val">{props.siteRadiusM} m</span>
          </div>
          <input
            type="range"
            min={150}
            max={800}
            step={50}
            value={props.siteRadiusM}
            onChange={(e) => props.onRadius(Number(e.target.value))}
          />
        </div>
        <div className="field">
          <div className="label">
            Concealment priority <span className="val">{Math.round(props.concealmentWeight * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={props.concealmentWeight}
            onChange={(e) => props.onConcealment(Number(e.target.value))}
          />
        </div>
        <button className="btn" onClick={props.onRecalculate} disabled={props.computing}>
          {props.computing ? <span className="spinner" /> : <RefreshCw size={12} />}
          {props.computing ? 'Searching…' : 'Re-search sites'}
        </button>
      </div>

      {props.zones.length === 0 && (
        <div className="empty">
          <div className="icon">
            <Crosshair size={20} style={{ color: 'var(--line-strong)' }} />
          </div>
          No candidate sites met the size and mobility thresholds. Widen the search radius or reduce the element size.
        </div>
      )}

      {props.zones.map((z) => {
        const active = props.selectedZoneId === z.id;
        const open = expanded === z.id;
        return (
          <div
            key={z.id}
            className={`zone-card ${active ? 'selected' : ''}`}
            onClick={() => props.onSelect(active ? null : z)}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  display: 'grid',
                  placeItems: 'center',
                  fontFamily: 'var(--mono)',
                  fontSize: 10,
                  fontWeight: 700,
                  background: active ? 'var(--accent)' : 'var(--bg-3)',
                  color: active ? 'var(--bg-0)' : 'var(--text-1)',
                  flexShrink: 0,
                }}
              >
                {z.rank}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-0)' }}>{z.capacityLabel}</div>
                <div className="mono" style={{ fontSize: 9, color: 'var(--text-2)', marginTop: 1 }}>
                  {z.centroid.lat.toFixed(4)}, {z.centroid.lng.toFixed(4)} · r{z.radiusM} m
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="mono" style={{ fontSize: 14, color: scoreColor(z.meanScore) }}>
                  {z.meanScore}
                </div>
                <div style={{ fontSize: 8, color: 'var(--text-2)', letterSpacing: '0.1em' }}>MOBILITY</div>
              </div>
            </div>

            <div className="metric-grid">
              <div className="metric">
                <div className="metric-label"><Eye size={9} /> Conceal</div>
                <div className="metric-value">{Math.round(z.concealment * 100)}%</div>
              </div>
              <div className="metric">
                <div className="metric-label">Usable</div>
                <div className="metric-value">{z.usableHa} ha</div>
              </div>
              <div className="metric">
                <div className="metric-label">Slope</div>
                <div className="metric-value">{z.meanSlopeDeg}°</div>
              </div>
            </div>

            {open && (
              <>
                <div className="metric-grid">
                  <div className="metric">
                    <div className="metric-label"><Droplets size={9} /> Water</div>
                    <div className="metric-value">{z.waterDistM} m</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label"><RouteIcon size={9} /> Access</div>
                    <div className="metric-value">{z.roadDistM >= 0 ? `${z.roadDistM} m` : '—'}</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label">Capacity</div>
                    <div className="metric-value">{z.capacity} veh</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label">Side slope</div>
                    <div className="metric-value">{z.maxSideSlopeDeg}°</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label">Soft ground</div>
                    <div className="metric-value">{z.softGroundPct}%</div>
                  </div>
                  <div className="metric">
                    <div className="metric-label">Air cover</div>
                    <div className="metric-value">{Math.round(z.coverFromAir * 100)}%</div>
                  </div>
                </div>
                <div className="divider" style={{ margin: '8px 0' }} />
                {z.reasons.map((r, i) => (
                  <div className="reason" key={i}>
                    {r}
                  </div>
                ))}
              </>
            )}
            <div
              className="mono"
              style={{
                fontSize: 8.5,
                color: 'var(--text-2)',
                marginTop: 6,
                textAlign: 'right',
                letterSpacing: '0.08em',
                cursor: 'pointer',
              }}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded(open ? null : z.id);
              }}
            >
              {open ? 'COLLAPSE ▲' : 'DETAILS ▼'} · CONF {z.confidence}%
            </div>
          </div>
        );
      })}
    </div>
  );
}
