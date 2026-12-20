import { useState } from 'react';
import {
  Crosshair,
  ChevronDown,
  ChevronRight,
  Truck,
  SlidersHorizontal,
  MapPin,
  Play,
  SquareDashed,
  ShieldCheck,
} from 'lucide-react';
import { BBox, VehicleProfile } from '../api';
import { PRESETS, formatNumber } from '../lib';

export interface AnalysisOptions {
  missionProfile: 'balanced' | 'speed' | 'stealth' | 'heavy';
  imagery: 'esri' | 'osm';
  allowWaterCrossing: boolean;
  ignoreLimits: boolean;
  waterSensitivity: number;
  vegetationSensitivity: number;
  elementSize: 'team' | 'platoon' | 'company' | 'battalion';
  siteRadiusM: number;
  concealmentWeight: number;
}

interface Props {
  vehicles: VehicleProfile[];
  selectedVehicleIds: string[];
  onToggleVehicle: (id: string) => void;
  aoi: BBox | null;
  onAoiChange: (b: BBox) => void;
  options: AnalysisOptions;
  onOptionsChange: (o: AnalysisOptions) => void;
  onAnalyze: () => void;
  analyzing: boolean;
  hasAnalysis: boolean;
  onSwitchTool: () => void;
  tool: string;
}

function Section({
  title,
  icon,
  children,
  defaultOpen = true,
  right,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  right?: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="section">
      <div className="section-head" onClick={() => setOpen((o) => !o)}>
        <span className="icon">{icon}</span>
        <span>{title}</span>
        <span className="spacer" />
        {right}
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </div>
      {open && <div className="section-body">{children}</div>}
    </div>
  );
}

export default function AnalysisPanel(props: Props) {
  const { aoi, options, onOptionsChange, selectedVehicleIds } = props;
  const set = <K extends keyof AnalysisOptions>(key: K, value: AnalysisOptions[K]) =>
    onOptionsChange({ ...options, [key]: value });

  const spanKm = aoi
    ? {
        w: Math.round(
          Math.abs(aoi.east - aoi.west) *
            111.32 *
            Math.cos((((aoi.north + aoi.south) / 2) * Math.PI) / 180)
        ),
        h: Math.round(Math.abs(aoi.north - aoi.south) * 110.57),
      }
    : null;

  return (
    <>
      <Section title="Area of Interest" icon={<SquareDashed size={13} />} right={
        <span className="mono" style={{ fontSize: 9, color: 'var(--text-2)' }}>
          {aoi ? `${spanKm?.w}×${spanKm?.h} km` : 'none'}
        </span>
      }>
        <button
          className={`btn ${props.tool === 'aoi' ? 'primary' : ''}`}
          onClick={props.onSwitchTool}
          style={{ marginBottom: 8 }}
        >
          <Crosshair size={12} />
          {props.tool === 'aoi' ? 'Drag on map…' : 'Draw AOI on map'}
        </button>

        {aoi ? (
          <div className="card" style={{ padding: '7px 9px', marginBottom: 9 }}>
            {(['north', 'south', 'east', 'west'] as const).map((k) => (
              <div
                key={k}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: 'var(--mono)',
                  fontSize: 10,
                  color: 'var(--text-1)',
                  padding: '1px 0',
                }}
              >
                <span style={{ color: 'var(--text-2)' }}>{k.toUpperCase()}</span>
                <span>{aoi[k].toFixed(5)}°</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="tiny" style={{ marginBottom: 8 }}>
            Draw a box on the map, or pick a training area below.
          </div>
        )}

        <div className="label">Preset training areas</div>
        <div className="chip-row">
          {PRESETS.map((p) => (
            <button
              key={p.name}
              className="chip"
              onClick={() => props.onAoiChange(p.bbox)}
              title={`${p.region} · ${p.name}`}
            >
              {p.name}
            </button>
          ))}
        </div>
      </Section>

      <Section
        title="Vehicle Profiles"
        icon={<Truck size={13} />}
        right={
          <span className="mono" style={{ fontSize: 9, color: 'var(--text-2)' }}>
            {selectedVehicleIds.length} selected
          </span>
        }
      >
        <div className="tiny" style={{ marginBottom: 8 }}>
          Convoy suitability is gated by the least capable selected vehicle.
        </div>
        {props.vehicles.map((v) => {
          const active = selectedVehicleIds.includes(v.id);
          return (
            <div
              key={v.id}
              className={`vehicle-card ${active ? 'active' : ''}`}
              onClick={() => props.onToggleVehicle(v.id)}
            >
              <div className="check">{active && <ShieldCheck size={9} strokeWidth={3} />}</div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="vehicle-name">{v.shortName}</div>
                <div className="vehicle-meta">
                  {v.traction === 'tracked' ? 'TRACKED' : v.wheels?.toUpperCase()} ·{' '}
                  {v.combatWeightT} t · {v.groundPressureKpa} kPa
                </div>
              </div>
              <div
                className="mono"
                style={{ fontSize: 9, color: 'var(--text-2)', textAlign: 'right' }}
              >
                {v.maxGradePct}%
                <div style={{ fontSize: 8 }}>grade</div>
              </div>
            </div>
          );
        })}
      </Section>

      <Section title="Mission Parameters" icon={<SlidersHorizontal size={13} />}>
        <div className="field">
          <div className="label">Mission profile</div>
          <div className="segmented">
            {(
              [
                ['balanced', 'Balanced'],
                ['speed', 'Speed'],
                ['stealth', 'Stealth'],
                ['heavy', 'Heavy'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={options.missionProfile === key ? 'active' : ''}
                onClick={() => set('missionProfile', key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <div className="label">Imagery source</div>
          <div className="segmented">
            <button
              className={options.imagery === 'esri' ? 'active' : ''}
              onClick={() => set('imagery', 'esri')}
            >
              Satellite
            </button>
            <button
              className={options.imagery === 'osm' ? 'active' : ''}
              onClick={() => set('imagery', 'osm')}
            >
              Street
            </button>
          </div>
        </div>

        <div className="field">
          <div className="label">
            Water sensitivity <span className="val">{options.waterSensitivity.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.4}
            max={2.2}
            step={0.1}
            value={options.waterSensitivity}
            onChange={(e) => set('waterSensitivity', Number(e.target.value))}
          />
        </div>

        <div className="field">
          <div className="label">
            Vegetation sensitivity{' '}
            <span className="val">{options.vegetationSensitivity.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.4}
            max={2.2}
            step={0.1}
            value={options.vegetationSensitivity}
            onChange={(e) => set('vegetationSensitivity', Number(e.target.value))}
          />
        </div>

        <div className="toggle" onClick={() => set('allowWaterCrossing', !options.allowWaterCrossing)}>
          <span className="toggle-label">Allow water crossings</span>
          <span className={`switch ${options.allowWaterCrossing ? 'on' : ''}`} />
        </div>
        <div className="toggle" onClick={() => set('ignoreLimits', !options.ignoreLimits)}>
          <span className="toggle-label">Override vehicle limits</span>
          <span className={`switch ${options.ignoreLimits ? 'on' : ''}`} />
        </div>
        {options.ignoreLimits && (
          <div className="tiny" style={{ color: 'var(--amber)', marginTop: 2 }}>
            ⚠ Safety limits bypassed — planning aid only.
          </div>
        )}
      </Section>

      <Section title="Deployment Search" icon={<MapPin size={13} />} defaultOpen={false}>
        <div className="field">
          <div className="label">Element size</div>
          <div className="segmented">
            {(
              [
                ['team', 'Team'],
                ['platoon', 'Platoon'],
                ['company', 'Company'],
                ['battalion', 'Bn'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={options.elementSize === key ? 'active' : ''}
                onClick={() => set('elementSize', key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <div className="label">
            Site radius <span className="val">{formatNumber(options.siteRadiusM)} m</span>
          </div>
          <input
            type="range"
            min={150}
            max={800}
            step={50}
            value={options.siteRadiusM}
            onChange={(e) => set('siteRadiusM', Number(e.target.value))}
          />
        </div>
        <div className="field">
          <div className="label">
            Concealment weight{' '}
            <span className="val">{Math.round(options.concealmentWeight * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={options.concealmentWeight}
            onChange={(e) => set('concealmentWeight', Number(e.target.value))}
          />
        </div>
      </Section>

      <div style={{ padding: '14px', position: 'sticky', bottom: 0, background: 'var(--bg-1)', borderTop: '1px solid var(--line)' }}>
        <button className="btn primary" onClick={props.onAnalyze} disabled={props.analyzing || !aoi || selectedVehicleIds.length === 0}>
          {props.analyzing ? <span className="spinner" /> : <Play size={12} />}
          {props.analyzing ? 'Processing terrain…' : props.hasAnalysis ? 'Re-run analysis' : 'Run terrain analysis'}
        </button>
        <div className="tiny" style={{ marginTop: 7, textAlign: 'center' }}>
          {selectedVehicleIds.length === 0
            ? 'Select at least one vehicle'
            : `Imagery + DEM fetch, then ${selectedVehicleIds.length} mobility model${selectedVehicleIds.length > 1 ? 's' : ''}`}
        </div>
      </div>
    </>
  );
}
