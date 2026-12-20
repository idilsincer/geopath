// Geospatial primitives shared by the terrain engine.

export interface BBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface LatLng {
  lat: number;
  lng: number;
}

export const TILE = 256;

export function lon2tileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * Math.pow(2, z);
}

export function lat2tileY(lat: number, z: number): number {
  const rad = (lat * Math.PI) / 180;
  return (
    ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) *
    Math.pow(2, z)
  );
}

export function tileX2lon(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

export function tileY2lat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

/** Choose a zoom level whose mosaic stays within a pixel budget. */
export function pickZoom(bbox: BBox, maxSidePx = 1024): number {
  for (let z = 17; z >= 6; z--) {
    const x0 = Math.floor(lon2tileX(bbox.west, z));
    const x1 = Math.floor(lon2tileX(bbox.east, z));
    const y0 = Math.floor(lat2tileY(bbox.north, z));
    const y1 = Math.floor(lat2tileY(bbox.south, z));
    const w = (x1 - x0 + 1) * TILE;
    const h = (y1 - y0 + 1) * TILE;
    if (w <= maxSidePx && h <= maxSidePx) return z;
  }
  return 6;
}

/** Ground resolution (metres per pixel) for web-mercator at latitude. */
export function groundResolution(lat: number, z: number): number {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, z);
}

export function haversine(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial bearing in degrees (0..360). */
export function bearing(a: LatLng, b: LatLng): number {
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const dLon = ((b.lng - a.lng) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(la2);
  const x =
    Math.cos(la1) * Math.sin(la2) - Math.sin(la1) * Math.cos(la2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function scaleBBox(bbox: BBox, meters: number): BBox {
  const latPad = meters / 111320;
  const midLat = (bbox.north + bbox.south) / 2;
  const lngPad = meters / (111320 * Math.max(0.2, Math.cos((midLat * Math.PI) / 180)));
  return {
    west: bbox.west - lngPad,
    east: bbox.east + lngPad,
    south: bbox.south - latPad,
    north: bbox.north + latPad,
  };
}

export function bboxSpanMeters(bbox: BBox): { width: number; height: number } {
  const midLat = (bbox.north + bbox.south) / 2;
  return {
    width: haversine({ lat: midLat, lng: bbox.west }, { lat: midLat, lng: bbox.east }),
    height: haversine({ lat: bbox.south, lng: bbox.west }, { lat: bbox.north, lng: bbox.west }),
  };
}
