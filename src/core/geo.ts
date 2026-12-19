export type LngLat = { lng: number; lat: number };

const METERS_PER_DEG_LAT = 111_320;

/** Décale une position de `east` / `north` mètres. */
export function offsetMeters(p: LngLat, east: number, north: number): LngLat {
  const lat = p.lat + north / METERS_PER_DEG_LAT;
  const lng = p.lng + east / (METERS_PER_DEG_LAT * Math.cos((p.lat * Math.PI) / 180));
  return { lng, lat };
}

/** Distance en mètres entre deux points (formule de haversine). */
export function distanceMeters(a: LngLat, b: LngLat): number {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Cap en degrés (0 = nord, 90 = est) de a vers b. */
export function bearingDeg(a: LngLat, b: LngLat): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.lng - a.lng)) * Math.cos(toRad(b.lat));
  const x =
    Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) -
    Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function lerpLngLat(a: LngLat, b: LngLat, t: number): LngLat {
  return { lng: a.lng + (b.lng - a.lng) * t, lat: a.lat + (b.lat - a.lat) * t };
}
