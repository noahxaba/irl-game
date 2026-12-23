import {seatContact,avoidPosts} from './streetSpace';
import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap } from 'maplibre-gl';
import { distanceMeters, type LngLat } from '../core/geo';
import { featureNear, sourceFeatures, tileNear, tileStore } from './tileStore';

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
  rearClearance?(p:LngLat,bearing:number):number;
  route?(from: LngLat, to: LngLat): LngLat[] | null;
}

export class RoadNetwork implements Navigator {
  private segs: Seg[] = [];
  private wallCells = new Map<string,Area[][]>();
  private grid = new Map<string, number[]>();
  private origin: LngLat | null = null;
  private om = { x: 0, y: 0, unit: 1 };
  private dirty = true;
  private lastBuild = 0;
  private center: LngLat;

  constructor(private readonly map: MlMap, start: LngLat) {
    this.center = start;
    map.on('sourcedata', (e) => {
      if (!tileStore()?.active && e.sourceId === 'osm' && e.isSourceLoaded) this.dirty = true;
    });
    tileStore()?.onTile((t) => {
      if (tileNear(t, this.center, RADIUS)) this.dirty = true;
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
    for (const f of sourceFeatures(this.map, 'transportation')) {
      if (!featureNear(f, o, RADIUS)) continue;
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
    for (const f of sourceFeatures(this.map, 'building')) {
      if (!featureNear(f, o, 360)) continue;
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
    this.wallCells.clear();
    for(const rings of walls){
      const a=rings[0];
      for(let i=Math.floor(Math.max(-352,a.minX-1)/CELL);i<=Math.floor(Math.min(352,a.maxX+1)/CELL);i++)
        for(let j=Math.floor(Math.max(-352,a.minZ-1)/CELL);j<=Math.floor(Math.min(352,a.maxZ+1)/CELL);j++){
          const key=i+','+j;
          const list=this.wallCells.get(key);
          if(list)list.push(rings);else this.wallCells.set(key,[rings]);
        }
    }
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

  // Distance libre derrière le joueur, en tenant compte des cours intérieures.
  rearClearance(p:LngLat,bearing:number):number{
    if(!this.ready)return Infinity;
    const [x,z]=this.toLocal(p), angle=bearing*Math.PI/180;
    const dx=-Math.sin(angle), dz=Math.cos(angle);
    for(let d=.25;d<=16;d+=.5){
      const a=x+d*dx,b=z+d*dz;
      const candidates=this.wallCells.get(Math.floor(a/CELL)+','+Math.floor(b/CELL));
      if(candidates?.some(r=>inArea(r[0],a,b)&&!r.some((hole,i)=>i>0&&inArea(hole,a,b))))return d;
    }
    return Infinity;
  }

  constrain(from: LngLat, to: LngLat, radius=.49): LngLat {
    if (!this.ready) return to;
    const [px,pz]=this.toLocal(from);
    const [tx,tz]=this.toLocal(to);
    let [x,z]=avoidPosts(this.map,this.om,px,pz,tx,tz);
    const near=this.wallCells.get(Math.floor(x/CELL)+','+Math.floor(z/CELL))??[];

    const inside=(rings:Area[],a:number,b:number)=>
      inArea(rings[0],a,b) && !rings.some((r,i)=>i>0 && inArea(r,a,b));
    if(seatContact(this.map,this.om,px,pz,x,z)){
      if(x!==px && !seatContact(this.map,this.om,px,pz,x,pz))z=pz;
      else if(z!==pz && !seatContact(this.map,this.om,px,pz,px,z))x=px;
      else return from;
    }
    // Disque contre chaque segment, y compris les angles et les cours.
    // Deux passes stabilisent la rencontre de deux murs obliques.
    for(let pass=0;pass<2;pass++){
      let touched=false;
      for(const rings of near){
        const a=rings[0];
        if(x<a.minX-radius || x>a.maxX+radius || z<a.minZ-radius || z>a.maxZ+radius)continue;
        if(inside(rings,px,pz))continue;
        for(const {pts} of rings)for(let i=1;i<pts.length;i++){
          const [u,v]=pts[i-1],dx=pts[i][0]-u,dz=pts[i][1]-v;
          const l=dx*dx+dz*dz;
          if(l<1e-8)continue;
          const t=Math.max(0,Math.min(1,((x-u)*dx+(z-v)*dz)/l));
          const ax=u+t*dx,az=v+t*dz;
          const d2=(x-ax)**2+(z-az)**2;
          if(d2>=radius*radius)continue;
          const d=Math.sqrt(d2);
          const old=Math.hypot(px-ax,pz-az);
          if(old<1e-7 || d>=old)continue;
          // Une tuile peut arriver très près du joueur. Conserver une sortie libre.
          const r=Math.min(radius,old);
          if((x-ax)*(px-ax)+(z-az)*(pz-az)<=0 || d<1e-6)return from;
          x=ax+(x-ax)*r/d;
          z=az+(z-az)*r/d;
          touched=true;
        }
      }
      if(!touched)break;
    }
    if(seatContact(this.map,this.om,px,pz,x,z) || near.some(r=>inside(r,x,z)&&!inside(r,px,pz)))return from;
    return x===tx && z===tz ? to : this.toLngLat(x,z);
  }

  /**
   * Itinéraire à pied par les rues chargées, de `from` jusqu'à `to`.
   * Renvoie la liste des points à suivre (le premier n'est pas la position de départ), ou null.
   */
  route(from: LngLat, to: LngLat): LngLat[] | null {
    if (!this.ready) return null;
    const [fx, fz] = this.toLocal(from);
    const [tx, tz] = this.toLocal(to);
    const nearest = (x: number, z: number) => {
      let best: { s: Seg; px: number; pz: number; out: number } | null = null;
      for (const c of this.around(x, z, 120)) if (!best || c.out < best.out) best = c;
      return best;
    };
    const a = nearest(fx, fz), b = nearest(tx, tz);
    if (!a || !b) return null;
    // Point d'arrivée : là où l'on a touché s'il est praticable, sinon le bord de rue le plus proche.
    const end: Array<[number, number]> = b.out <= 0 ? [[b.px, b.pz], [tx, tz]] : [[b.px, b.pz]];
    if (a.s === b.s || Math.hypot(tx - fx, tz - fz) < 6) return end.map(([x, z]) => this.toLngLat(x, z));
    // Graphe des carrefours : sommets arrondis au mètre, pour recoller les tuiles.
    const key = (x: number, z: number) => `${Math.round(x)},${Math.round(z)}`;
    const nodes = new Map<string, { x: number; z: number; links: Array<[string, number]> }>();
    const node = (x: number, z: number) => {
      const k = key(x, z);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { x, z, links: [] }));
      return k;
    };
    for (const s of this.segs) {
      const u = node(s.ax, s.az), v = node(s.bx, s.bz);
      nodes.get(u)!.links.push([v, s.len]);
      nodes.get(v)!.links.push([u, s.len]);
    }
    // A* depuis les deux bouts du segment de départ vers ceux du segment d'arrivée.
    const START = '#start';
    const goalCost = new Map<string, number>([
      [key(b.s.ax, b.s.az), Math.hypot(b.px - b.s.ax, b.pz - b.s.az)],
      [key(b.s.bx, b.s.bz), Math.hypot(b.px - b.s.bx, b.pz - b.s.bz)],
    ]);
    const dist = new Map<string, number>(), prev = new Map<string, string>();
    const open: Array<[number, string]> = [];
    const h = (k: string) => { const n = nodes.get(k)!; return Math.hypot(n.x - b.px, n.z - b.pz); };
    for (const [x, z] of [[a.s.ax, a.s.az], [a.s.bx, a.s.bz]]) {
      const k = key(x, z), d = Math.hypot(a.px - x, a.pz - z);
      if (d < (dist.get(k) ?? Infinity)) { dist.set(k, d); prev.set(k, START); open.push([d + h(k), k]); }
    }
    let best = Infinity, last = '';
    let guard = 0;
    while (open.length && guard++ < 40000) {
      let m = 0;
      for (let i = 1; i < open.length; i++) if (open[i][0] < open[m][0]) m = i;
      const [f, k] = open[m];
      open[m] = open[open.length - 1];
      open.pop();
      if (f >= best) break;
      const d = dist.get(k)!;
      const g = goalCost.get(k);
      if (g !== undefined && d + g < best) { best = d + g; last = k; }
      for (const [v, len] of nodes.get(k)!.links) {
        const nd = d + len;
        if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, k); open.push([nd + h(v), v]); }
      }
    }
    if (!last) return null;
    const pts: Array<[number, number]> = [];
    for (let k: string | undefined = last; k && k !== START; k = prev.get(k)) { const n = nodes.get(k)!; pts.unshift([n.x, n.z]); }
    return [...pts, ...end].map(([x, z]) => this.toLngLat(x, z));
  }

  /** Point de rue le plus proche (après une téléportation), ou null si rien autour. */
  nearestStreet(p: LngLat,reach=200): LngLat | null {
    if (!this.ready) return null;
    const [x, z] = this.toLocal(p);
    let best: { px: number; pz: number; out: number } | null = null;
    for (const c of this.around(x, z, reach)) if (!best || c.out < best.out) best = c;
    if (!best) return null;
    if (best.out <= 0) return p;
    return this.toLngLat(best.px, best.pz);
  }
}
