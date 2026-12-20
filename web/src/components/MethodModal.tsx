import { useEffect } from 'react';
import { X, Radar, Cpu, Mountain, Route as RouteIcon, Tent, Layers3 } from 'lucide-react';

export default function MethodModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 4000,
        background: 'rgba(4,7,10,0.78)',
        backdropFilter: 'blur(4px)',
        display: 'grid',
        placeItems: 'center',
        padding: 24,
      }}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(760px, 100%)',
          maxHeight: '86vh',
          overflowY: 'auto',
          background: 'var(--bg-1)',
          border: '1px solid var(--line-strong)',
          borderRadius: 8,
          padding: '22px 24px',
          boxShadow: '0 24px 80px rgba(0,0,0,0.7)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
          <Radar size={16} style={{ color: 'var(--accent)' }} />
          <div style={{ fontFamily: 'var(--mono)', letterSpacing: '0.18em', fontSize: 13 }}>GEOPATH METHOD</div>
          <div style={{ flex: 1 }} />
          <button className="icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div className="tiny" style={{ marginBottom: 16 }}>
          Terrain intelligence pipeline · imagery → indices → vehicle mobility → routing &amp; basing
        </div>

        <Step
          icon={<Layers3 size={13} />}
          title="1 · Data acquisition"
          body="Satellite tiles (Esri World Imagery or OSM) and Terrarium-encoded DEM tiles are fetched concurrently, cached on disk, then cropped to the exact AOI bounds. The mosaic is downscaled to a bounded raster (≤1500 px per side) so processing stays interactive; the DEM is resampled onto the same grid."
        />
        <Step
          icon={<Cpu size={13} />}
          title="2 · Terrain indices from imagery"
          body="Per-pixel descriptors: excess-green vegetation index with brightness weighting, water likelihood from combined low albedo + low local variance + blue bias + vegetation suppression, texture from local luminance variance, edge density for built-up, and bare-soil/rock proxies from warm-channel and saturation terms. Soft ground fuses local topographic lowness, distance-to-water, organic cover and sand fraction."
        />
        <Step
          icon={<Mountain size={13} />}
          title="3 · Elevation derivatives"
          body="Slope and aspect from smoothed DEM gradients at two spatial scales (fine + macro) so both micro-relief and hillside grade are considered. Elevation residual against a smoothed surface provides an obstacle/micro-relief term; block-normalised chamfer distance gives metres-to-water and metres-to-dry-land."
        />
        <Step
          icon={<Radar size={13} />}
          title="4 · Vehicle trafficability"
          body="Each cell is scored on six components — slope, roughness, water, vegetation, soil bearing, obstacles — each normalised by the selected vehicle's technical limits (max grade, ground pressure, wading depth, traction class, tolerances). A weighted arithmetic/harmonic blend penalises single bad components, and hard gates (grade > limit, water deeper than wading depth, bearing capacity < ground pressure) force no-go. Convoys use the per-cell worst vehicle."
        />
        <Step
          icon={<RouteIcon size={13} />}
          title="5 · Least-cost routing"
          body="A* on the raster with 8-connected moves. Step cost scales with terrain cost (derived from suitability), grade penalty relative to the vehicle limit, and a caution term; impassable cells are excluded. Multi-leg routes are chained across waypoints, smoothed, then re-sampled for distance, ascent/descent, water length, fuel and time using terrain-dependent speed classes."
        />
        <Step
          icon={<Tent size={13} />}
          title="6 · Basing area search"
          body="A site score field combines mobility, concealment (vegetation cover minus built-up exposure), flatness, openness and dryness, then box-averaged over the site radius. Local maxima with non-maximum suppression become candidates; each candidate is measured for usable area, capacity at doctrinal vehicle spacing, side-slope risk, water and road proximity, and ranked."
        />
        <div
          style={{
            marginTop: 16,
            padding: '10px 12px',
            background: 'rgba(227,179,65,0.07)',
            border: '1px solid rgba(227,179,65,0.28)',
            borderRadius: 4,
            fontSize: 10.5,
            color: 'var(--text-1)',
            lineHeight: 1.55,
          }}
        >
          <b style={{ color: 'var(--amber)' }}>Limitations.</b> Optical indices are degraded by cloud, shadow, season and
          resolution; canopy hides ground conditions; DEM tiles smooth away ditches and small obstacles. Scores are
          relative planning aids — verify with reconnaissance, existing mobility models (e.g. NATO STANAG reference
          speeds) and current intelligence.
        </div>
      </div>
    </div>
  );
}

function Step({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div style={{ display: 'flex', gap: 12, marginBottom: 15 }}>
      <div
        style={{
          width: 26,
          height: 26,
          border: '1px solid var(--line-strong)',
          borderRadius: 4,
          display: 'grid',
          placeItems: 'center',
          color: 'var(--accent)',
          flexShrink: 0,
        }}
      >
        {icon}
      </div>
      <div>
        <div style={{ fontFamily: 'var(--mono)', fontSize: 10.5, letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 3 }}>
          {title}
        </div>
        <div style={{ fontSize: 11.5, lineHeight: 1.6, color: 'var(--text-1)' }}>{body}</div>
      </div>
    </div>
  );
}
