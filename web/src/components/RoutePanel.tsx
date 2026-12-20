import { RouteResult, VehicleProfile } from '../api';
import { formatDistance, formatDuration, formatNumber, scoreColor, classLabel } from '../lib';
import { AlertTriangle, Navigation, Route as RouteIcon, Trash2, Zap } from 'lucide-react';

interface Props {
  vehicles: VehicleProfile[];
  selectedVehicleIds: string[];
  waypoints: { lat: number; lng: number }[];
  route: RouteResult | null;
  routeError: string | null;
  computing: boolean;
  caution: number;
  onCaution: (v: number) => void;
  onCompute: () => void;
  onClear: () => void;
  onRemoveWaypoint: (i: number) => void;
  tool: string;
  onPickOnMap: () => void;
  allowWaterCrossing: boolean;
  ignoreLimits: boolean;
}

function ProfileChart({ route }: { route: RouteResult }) {
  const pts = route.scoreProfile;
  if (pts.length < 2) return null;
  const W = 320;
  const H = 54;
  const maxAt = pts[pts.length - 1].atM || 1;
  const line = (key: 'score' | 'slopeDeg', scale: number) =>
    pts
      .map((p, i) => {
        const x = (p.atM / maxAt) * W;
        const y = H - Math.min(1, (p[key] as number) / scale) * H;
        return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  return (
    <div style={{ marginTop: 8 }}>
      <div className="label" style={{ marginBottom: 3 }}>
        Along-route profile <span className="val">0 – {formatDistance(maxAt)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 54, display: 'block' }}>
        <defs>
          <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#37d6c4" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#37d6c4" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line('score', 100)} L${W},${H} L0,${H} Z`} fill="url(#scoreFill)" />
        <path d={line('score', 100)} fill="none" stroke="#37d6c4" strokeWidth="1.4" />
        <path d={line('slopeDeg', 25)} fill="none" stroke="#e3b341" strokeWidth="1" strokeDasharray="2 2" opacity="0.8" />
      </svg>
      <div style={{ display: 'flex', gap: 10, fontFamily: 'var(--mono)', fontSize: 8.5, color: 'var(--text-2)' }}>
        <span style={{ color: '#37d6c4' }}>— mobility score</span>
        <span style={{ color: '#e3b341' }}>-- slope (0–25°)</span>
      </div>
    </div>
  );
}

export default function RoutePanel(props: Props) {
  const { route } = props;
  const worstSegment = route ? [...route.segments].sort((a, b) => a.score - b.score)[0] : null;
  return (
    <div style={{ padding: 14 }}>
      <div className="card" style={{ padding: 12 }}>
        <div className="card-head">
          <div style={{ fontFamily: 'var(--mono)', fontSize: 10, letterSpacing: '0.12em', textTransform: 'uppercase', color: 'var(--text-1)' }}>
            Route planner
          </div>
          <span className="badge neutral">{props.selectedVehicleIds.length > 1 ? 'convoy' : 'single'}</span>
        </div>
        <div className="tiny" style={{ marginBottom: 8 }}>
          Pick waypoints on the map. The solver minimises mobility cost with vehicle limits enforced.
        </div>

        {props.waypoints.length === 0 && (
          <div className="empty" style={{ padding: '16px 6px' }}>
            <div className="icon">
              <RouteIcon size={20} style={{ color: 'var(--line-strong)' }} />
            </div>
            No waypoints yet.
          </div>
        )}
        {props.waypoints.map((wp, i) => (
          <div className="waypoint-row" key={i}>
            <span className="wp-tag">{i + 1}</span>
            <span style={{ flex: 1 }}>
              {wp.lat.toFixed(4)}, {wp.lng.toFixed(4)}
            </span>
            <button className="icon-btn" onClick={() => props.onRemoveWaypoint(i)} title="Remove waypoint">
              <Trash2 size={11} />
            </button>
          </div>
        ))}

        <button
          className={`btn ${props.tool === 'route' ? 'primary' : ''}`}
          style={{ marginTop: 8 }}
          onClick={props.onPickOnMap}
        >
          <Navigation size={12} />
          {props.tool === 'route' ? 'Click map to add points…' : 'Place waypoints on map'}
        </button>

        <div className="field" style={{ marginTop: 10 }}>
          <div className="label">
            Caution (avoid marginal ground) <span className="val">{Math.round(props.caution * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={props.caution}
            onChange={(e) => props.onCaution(Number(e.target.value))}
          />
        </div>

        <div className="btn-row">
          <button
            className="btn primary"
            disabled={props.waypoints.length < 2 || props.computing}
            onClick={props.onCompute}
          >
            {props.computing ? <span className="spinner" /> : <Zap size={12} />}
            {props.computing ? 'Solving…' : 'Compute route'}
          </button>
          <button className="btn ghost" style={{ width: 90 }} onClick={props.onClear} disabled={props.waypoints.length === 0}>
            Clear
          </button>
        </div>
        {props.routeError && (
          <div style={{ marginTop: 9, display: 'flex', gap: 7, color: 'var(--red)', fontSize: 10.5 }}>
            <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{props.routeError}</span>
          </div>
        )}
      </div>

      {route && (
        <>
          <div className="kpi-grid">
            <div className="kpi">
              <div className="kpi-label">Distance</div>
              <div className="kpi-value">{formatDistance(route.distanceM)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Est. duration</div>
              <div className="kpi-value">{formatDuration(route.durationMin)}</div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Mean score</div>
              <div className="kpi-value" style={{ color: scoreColor(route.avgScore) }}>
                {route.avgScore}
              </div>
            </div>
            <div className="kpi">
              <div className="kpi-label">Fuel</div>
              <div className="kpi-value">
                {route.fuelL}
                <small>L</small>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">Terrain along route</div>
            <div className="metric-grid">
              <div className="metric">
                <div className="metric-label">Max grade</div>
                <div className="metric-value" style={{ color: route.maxGradePct > 40 ? 'var(--amber)' : undefined }}>
                  {route.maxGradePct}%
                </div>
              </div>
              <div className="metric">
                <div className="metric-label">Max slope</div>
                <div className="metric-value">{route.maxSlopeDeg}°</div>
              </div>
              <div className="metric">
                <div className="metric-label">Min score</div>
                <div className="metric-value" style={{ color: scoreColor(route.minScore) }}>
                  {route.minScore}
                </div>
              </div>
              <div className="metric">
                <div className="metric-label">Ascent</div>
                <div className="metric-value">{formatNumber(route.ascentM)} m</div>
              </div>
              <div className="metric">
                <div className="metric-label">Descent</div>
                <div className="metric-value">{formatNumber(route.descentM)} m</div>
              </div>
              <div className="metric">
                <div className="metric-label">Water</div>
                <div className="metric-value">{route.waterCrossingsM > 0 ? `${route.waterCrossingsM} m` : '—'}</div>
              </div>
            </div>
            <ProfileChart route={route} />
          </div>

          {worstSegment && (
            <div className="card">
              <div className="card-head">
                <span>Critical segment</span>
                <span className={`badge ${classLabel(worstSegment.class).cls}`}>
                  {classLabel(worstSegment.class).label}
                </span>
              </div>
              <div className="metric-grid">
                <div className="metric">
                  <div className="metric-label">Score</div>
                  <div className="metric-value" style={{ color: scoreColor(worstSegment.score) }}>
                    {worstSegment.score}
                  </div>
                </div>
                <div className="metric">
                  <div className="metric-label">Slope</div>
                  <div className="metric-value">{worstSegment.slopeDeg}°</div>
                </div>
                <div className="metric">
                  <div className="metric-label">Terrain</div>
                  <div className="metric-value" style={{ fontSize: 10.5 }}>
                    {worstSegment.terrain}
                  </div>
                </div>
              </div>
            </div>
          )}

          {route.warnings.length > 0 && (
            <div className="card" style={{ borderColor: 'rgba(227,179,65,0.4)' }}>
              <div className="card-head" style={{ color: 'var(--amber)' }}>Advisories</div>
              {route.warnings.map((w, i) => (
                <div className="reason" key={i} style={{ color: 'var(--text-1)' }}>
                  {w}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
