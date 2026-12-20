export const PRESETS: { name: string; region: string; bbox: { west: number; south: number; east: number; north: number } }[] = [
  {
    name: 'Belgrade Forest',
    region: 'Istanbul, TR',
    bbox: { west: 28.93, south: 41.14, east: 29.03, north: 41.22 },
  },
  {
    name: 'Thrace Plains',
    region: 'Kırklareli, TR',
    bbox: { west: 27.05, south: 41.35, east: 27.35, north: 41.55 },
  },
  {
    name: 'Cappadocia',
    region: 'Nevşehir, TR',
    bbox: { west: 34.72, south: 38.6, east: 34.92, north: 38.74 },
  },
  {
    name: 'Rhine Valley',
    region: 'DE',
    bbox: { west: 7.55, south: 50.32, east: 7.72, north: 50.44 },
  },
  {
    name: 'Nineveh Plain',
    region: 'IQ',
    bbox: { west: 43.05, south: 36.3, east: 43.35, north: 36.5 },
  },
  {
    name: 'Kandahar Basin',
    region: 'AF',
    bbox: { west: 65.55, south: 31.5, east: 65.85, north: 31.7 },
  },
];

export function formatNumber(n: number, digits = 0): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}

export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '—';
  return m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`;
}

export function formatDuration(min: number): string {
  if (!Number.isFinite(min)) return '—';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h > 0 ? `${h}h ${m.toString().padStart(2, '0')}m` : `${m} min`;
}

export function scoreColor(score: number): string {
  if (score >= 75) return '#22c55e';
  if (score >= 62) return '#84cc16';
  if (score >= 48) return '#eab308';
  if (score >= 38) return '#f97316';
  return '#ef4444';
}

export function classLabel(c: number): { label: string; cls: string } {
  if (c === 2) return { label: 'GO', cls: 'go' };
  if (c === 1) return { label: 'RESTRICTED', cls: 'restricted' };
  return { label: 'NO-GO', cls: 'nogo' };
}
