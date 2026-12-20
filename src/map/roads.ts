import {seatContact} from './streetSpace';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap } from 'maplibre-gl';
import { distanceMeters, type LngLat } from '../core/geo';

// Rues pour le départ, emprises des bâtiments pour les collisions.

/** Demi-largeur praticable (m) : chaussée + trottoir. Mêmes largeurs que style.ts. */
const HALF_WALK: Record<string, number> = {
  motorway: 11.5, trunk: 11.5, primary: 9.5, secondary: 8.5, tertiary: 7.5, minor: 6, service: 4.5, path: 2.2, track: 2.5, pedestrian: 4, bridge: 4,
};
const RADIUS = 600;
const REBUILD_DISTANCE = 150;
const CELL = 40;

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
  constrain(from: LngLat, to: LngLat): LngLat;
}

export class RoadNetwork implements Navigator {
  private segs: Seg[] = [];
  private walls: Area[][] = [];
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

    const local = (c: number[]): [number, number] => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([c[0], c[1]], 0);
      return [(m.x - newOm.x) / newOm.unit, (m.y - newOm.y) / newOm.unit];
    };
    for (const f of this.map.querySourceFeatures('osm', { sourceLayer: 'transportation' })) {
      const cls = f.properties?.class as string;
      const half = cls === 'path' && f.properties?.subclass === 'pedestrian' ? 5 : HALF_WALK[cls];
      if (half === undefined || f.properties?.brunnel === 'tunnel') continue;
      const g = f.geometry;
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
    const walls: Area[][] = [];
    for (const f of this.map.querySourceFeatures('osm', {sourceLayer:'building'})) {
      if (Number(f.properties?.render_min_height || 0) > 2) continue;
      const g = f.geometry;
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of polygons) {
        const rings = (poly as number[][][]).map(ring => {
          const pts = ring.map(local);
          let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;
          for (const [x,z] of pts) {
            minX=Math.min(minX,x); minZ=Math.min(minZ,z);
            maxX=Math.max(maxX,x); maxZ=Math.max(maxZ,z);
          }
          return {pts,minX,minZ,maxX,maxZ};
        });
        const a = rings[0];
        if (a && a.minX<350 && a.maxX>-350 && a.minZ<350 && a.maxZ>-350) walls.push(rings);
      }
    }
    this.walls = walls;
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

  constrain(from: LngLat, to: LngLat): LngLat {
    if (!this.ready) return to;
    const [x,z] = this.toLocal(to);
    const [px,pz] = this.toLocal(from);
    // Ne jamais enfermer le joueur si une tuile apparaît sous ses pieds.
    const inside = (rings: Area[], a:number, b:number) =>
      inArea(rings[0],a,b) && !rings.some((r,i) => i>0 && inArea(r,a,b));
    if(seatContact(this.map,this.om,px,pz,x,z)){
      const open=(a:number,b:number)=>!seatContact(this.map,this.om,px,pz,a,b) &&
        !this.walls.some(r=>inside(r,a,b));
      if(x!==px && open(x,pz))return this.toLngLat(x,pz);
      if(z!==pz && open(px,z))return this.toLngLat(px,z);
      return from;
    }
    const hit = this.walls.find(r => inside(r,x,z) && !inside(r,px,pz));
    if (!hit) return to;
    let best = Infinity, tx = px, tz = pz;
    for (const {pts} of hit) for (let i=1;i<pts.length;i++) {
      const [a,b]=pts[i-1], dx=pts[i][0]-a, dz=pts[i][1]-b;
      const len=dx*dx+dz*dz;
      if (!len) continue;
      const t=Math.max(0,Math.min(1,((px-a)*dx+(pz-b)*dz)/len));
      const d=(px-a-t*dx)**2+(pz-b-t*dz)**2;
      if (d>=best) continue;
      best=d;
      const slide=((x-px)*dx+(z-pz)*dz)/len;
      tx=px+slide*dx; tz=pz+slide*dz;
    }
    return seatContact(this.map,this.om,px,pz,tx,tz) || this.walls.some(r=>inside(r,tx,tz) && !inside(r,px,pz)) ? from : this.toLngLat(tx,tz);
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
