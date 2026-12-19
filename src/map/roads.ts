import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap } from 'maplibre-gl';
import { distanceMeters, type LngLat } from '../core/geo';

/**
 * Réseau de rues autour du joueur, tiré des données OSM chargées par la carte.
 * Sert à guider le déplacement : le personnage suit la rue où il se trouve et ne peut pas en sortir
 * (chaussée + trottoirs, chemins piétons, places).
 */

/** Demi-largeur praticable (m) : chaussée + trottoir. Mêmes largeurs que style.ts. */
const HALF_WALK: Record<string, number> = {
  motorway: 11.5, trunk: 11.5, primary: 9.5, secondary: 8.5, tertiary: 7.5, minor: 6, service: 4.5, path: 2.2, track: 2.5, pedestrian: 4, bridge: 4,
};
const RADIUS = 600;
const REBUILD_DISTANCE = 150;
const CELL = 40;
/** Angle max (°) entre le doigt et la rue pour que le personnage s'aligne sur la rue. */
const SNAP_ANGLE = 45;

type Area = { pts: Array<[number, number]>; minX: number; minZ: number; maxX: number; maxZ: number };

function inArea(a: Area, x: number, z: number): boolean {
  if (x < a.minX || x > a.maxX || z < a.minZ || z > a.maxZ) return false;
  let inside = false;
  const p = a.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

type Seg = { ax: number; az: number; bx: number; bz: number; dx: number; dz: number; len: number; half: number };

export interface Navigator {
  /** Direction réellement suivie : celle de la rue si le doigt pointe à peu près dans son sens. */
  guide(p: LngLat, targetHeading: number): number;
  /** Position finale après un pas : reste dans les rues (glisse le long du bord). */
  constrain(from: LngLat, to: LngLat): LngLat;
}

export class RoadNetwork implements Navigator {
  private segs: Seg[] = [];
  /** Places et zones piétonnes : on y circule librement. */
  private areas: Area[] = [];
  private grid = new Map<string, number[]>();
  private origin: LngLat | null = null;
  private om = { x: 0, y: 0, unit: 1 };
  private dirty = true;
  private lastBuild = 0;
  private center: LngLat;

  constructor(private readonly map: MlMap, start: LngLat) {
    this.center = start;
    map.on('sourcedata', (e) => {
      if (e.sourceId === 'osm' && e.isSourceLoaded) this.dirty = true;
    });
  }

  get ready(): boolean {
    return this.segs.length > 0;
  }

  /** À appeler à chaque image avec la position du joueur. */
  follow(p: LngLat): void {
    this.center = p;
    if (!this.origin || distanceMeters(p, this.origin) > REBUILD_DISTANCE) this.dirty = true;
    const now = performance.now();
    if (this.dirty && now - this.lastBuild > 1000) {
      this.dirty = false;
      this.lastBuild = now;
      this.rebuild();
    }
  }

  private toLocal(p: LngLat): [number, number] {
    const m = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
    return [(m.x - this.om.x) / this.om.unit, (m.y - this.om.y) / this.om.unit];
  }

  private toLngLat(x: number, z: number): LngLat {
    const m = new maplibregl.MercatorCoordinate(this.om.x + x * this.om.unit, this.om.y + z * this.om.unit, 0);
    const ll = m.toLngLat();
    return { lng: ll.lng, lat: ll.lat };
  }

  private rebuild(): void {
    const o = this.center;
    const om = maplibregl.MercatorCoordinate.fromLngLat([o.lng, o.lat], 0);
    const newOm = { x: om.x, y: om.y, unit: om.meterInMercatorCoordinateUnits() };
    const segs: Seg[] = [];
    const grid = new Map<string, number[]>();
    const seen = new Set<string>();
    const areas: Area[] = [];
    const local = (c: number[]): [number, number] => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([c[0], c[1]], 0);
      return [(m.x - newOm.x) / newOm.unit, (m.y - newOm.y) / newOm.unit];
    };
    for (const f of this.map.querySourceFeatures('osm', { sourceLayer: 'transportation' })) {
      const cls = f.properties?.class as string;
      const half = cls === 'path' && f.properties?.subclass === 'pedestrian' ? 5 : HALF_WALK[cls];
      if (half === undefined || f.properties?.brunnel === 'tunnel') continue;
      const g = f.geometry;
      if (g.type === 'Polygon' || g.type === 'MultiPolygon') {
        // Les places piétonnes sont des polygones : toute leur surface est praticable.
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
        for (const poly of polys) {
          const pts = (poly[0] as number[][]).map(local);
          let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
          for (const [x, z] of pts) {
            minX = Math.min(minX, x); maxX = Math.max(maxX, x); minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
          }
          if (maxX < -RADIUS || minX > RADIUS || maxZ < -RADIUS || minZ > RADIUS) continue;
          areas.push({ pts, minX, minZ, maxX, maxZ });
        }
        continue;
      }
      const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const line of lines) {
        const pts = (line as number[][]).map(local);
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1];
          const [bx, bz] = pts[i];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.2) continue;
          if (Math.min(Math.hypot(ax, az), Math.hypot(bx, bz)) > RADIUS + len) continue;
          // Les tuiles se recouvrent : on évite les doublons.
          const key = `${Math.round(ax + bx)},${Math.round(az + bz)},${Math.round(len)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const idx = segs.push({ ax, az, bx, bz, dx: (bx - ax) / len, dz: (bz - az) / len, len, half }) - 1;
          const m = half + 1;
          for (let cx = Math.floor((Math.min(ax, bx) - m) / CELL); cx <= Math.floor((Math.max(ax, bx) + m) / CELL); cx++)
            for (let cz = Math.floor((Math.min(az, bz) - m) / CELL); cz <= Math.floor((Math.max(az, bz) + m) / CELL); cz++) {
              const k = `${cx},${cz}`;
              const list = grid.get(k);
              if (list) list.push(idx);
              else grid.set(k, [idx]);
            }
        }
      }
    }
    if (!segs.length) return; // tuiles pas encore là : on garde l'ancien réseau
    this.segs = segs;
    this.areas = areas;
    this.grid = grid;
    this.om = newOm;
    this.origin = o;
  }

  /** Segments proches, avec le point le plus proche et l'écart au bord (négatif = dedans). */
  private around(x: number, z: number, reach = 0): Array<{ s: Seg; px: number; pz: number; d: number; out: number }> {
    const res: Array<{ s: Seg; px: number; pz: number; d: number; out: number }> = [];
    const r = Math.ceil(reach / CELL);
    const cx0 = Math.floor(x / CELL), cz0 = Math.floor(z / CELL);
    const done = new Set<number>();
    for (let cx = cx0 - r; cx <= cx0 + r; cx++)
      for (let cz = cz0 - r; cz <= cz0 + r; cz++)
        for (const i of this.grid.get(`${cx},${cz}`) ?? []) {
          if (done.has(i)) continue;
          done.add(i);
          const s = this.segs[i];
          const t = Math.max(0, Math.min(s.len, (x - s.ax) * s.dx + (z - s.az) * s.dz));
          const px = s.ax + s.dx * t, pz = s.az + s.dz * t;
          const d = Math.hypot(x - px, z - pz);
          res.push({ s, px, pz, d, out: d - s.half });
        }
    return res;
  }

  guide(p: LngLat, target: number): number {
    if (!this.ready) return target;
    const [x, z] = this.toLocal(p);
    // Sur une place, on va où on veut.
    if (this.areas.some((a) => inArea(a, x, z))) return target;
    let best = target;
    let bestDiff = SNAP_ANGLE;
    for (const c of this.around(x, z)) {
      if (c.out > 1) continue;
      // Sens de la rue (x = est, z = sud) → cap (0 = nord).
      const h = (Math.atan2(c.s.dx, -c.s.dz) * 180) / Math.PI;
      for (const dir of [h, h + 180]) {
        const diff = Math.abs(((target - dir + 540) % 360) - 180);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = (dir + 360) % 360;
        }
      }
    }
    return best;
  }

  constrain(from: LngLat, to: LngLat): LngLat {
    if (!this.ready) return to;
    const [x, z] = this.toLocal(to);
    if (this.areas.some((a) => inArea(a, x, z))) return to;
    let best: { px: number; pz: number; d: number; out: number; s: Seg } | null = null;
    for (const c of this.around(x, z, 40)) if (!best || c.out < best.out) best = c;
    if (!best || best.out <= 0) return to;
    if (best.out > 30) return to; // loin de tout (données manquantes) : on ne bloque pas
    // Hors des rues : on glisse le long du bord le plus proche.
    const k = best.s.half / best.d;
    const nx = best.px + (x - best.px) * k;
    const nz = best.pz + (z - best.pz) * k;
    void from;
    return this.toLngLat(nx, nz);
  }

  /** Point de rue le plus proche (après une téléportation), ou null si rien autour. */
  nearestStreet(p: LngLat): LngLat | null {
    if (!this.ready) return null;
    const [x, z] = this.toLocal(p);
    let best: { px: number; pz: number; out: number } | null = null;
    for (const c of this.around(x, z, 200)) if (!best || c.out < best.out) best = c;
    if (!best) return null;
    if (best.out <= 0) return p;
    return this.toLngLat(best.px, best.pz);
  }
}
