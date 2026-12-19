import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { distanceMeters, type LngLat } from '../core/geo';
import { outlineMaterial, toonRamp } from '../characters/rig';
import { buildingGeometry, buildingMaterial, buildingView, type Footprint } from './buildings';

/**
 * Mobilier urbain en 3D autour du joueur : arbres (parcs, grandes avenues) et lampadaires.
 * Placés à partir des vraies données OSM déjà chargées par la carte, recalculés quand le joueur s'éloigne.
 * Rendu en instances (un seul appel de dessin par type d'objet), style illustré avec contours.
 */

const RADIUS = 420; // mètres autour du joueur (arbres, lampadaires, voitures)
const BUILDING_RADIUS = 750;
const REBUILD_DISTANCE = 120;
const MAX_TREES = 2500;
const MAX_LAMPS = 900;

/** Demi-largeur de chaussée (m), identique à style.ts. */
const HALF_ROAD: Record<string, number> = {
  motorway: 9, trunk: 9, primary: 7, secondary: 6, tertiary: 5, minor: 3.5, service: 2.25,
};
const AVENUES = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);

type Pt = [number, number]; // x = est, z = sud (mètres)
type Ring = { pts: Pt[]; minX: number; minZ: number; maxX: number; maxZ: number };

function ringOf(pts: Pt[]): Ring {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { pts, minX, minZ, maxX, maxZ };
}

function inRing(r: Ring, x: number, z: number): boolean {
  if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return false;
  let inside = false;
  const p = r.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Index spatial simple (grille) pour tester vite si un point tombe dans un immeuble. */
class RingGrid {
  private readonly cells = new Map<string, Ring[]>();
  constructor(private readonly size = 30) {}
  add(r: Ring): void {
    for (let cx = Math.floor(r.minX / this.size); cx <= Math.floor(r.maxX / this.size); cx++)
      for (let cz = Math.floor(r.minZ / this.size); cz <= Math.floor(r.maxZ / this.size); cz++) {
        const k = `${cx},${cz}`;
        const list = this.cells.get(k);
        if (list) list.push(r);
        else this.cells.set(k, [r]);
      }
  }
  hits(x: number, z: number, margin = 0): boolean {
    const list = this.cells.get(`${Math.floor(x / this.size)},${Math.floor(z / this.size)}`);
    if (!list) return false;
    for (const r of list) {
      if (inRing(r, x, z)) return true;
      if (margin && (inRing(r, x + margin, z) || inRing(r, x - margin, z) || inRing(r, x, z + margin) || inRing(r, x, z - margin))) return true;
    }
    return false;
  }
}

function rand(seed: number): number {
  const s = Math.sin(seed * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

function toon(color: number): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ color, gradientMap: RAMP });
}
const RAMP = toonRamp();

/** Un type d'objet = plusieurs pièces qui partagent les mêmes positions d'instances (et, en option, une teinte par instance). */
class Kind {
  readonly group = new THREE.Group();
  private readonly meshes: Array<{ mesh: THREE.InstancedMesh; tint: boolean }> = [];
  count = 0;
  constructor(parts: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; outline?: number; tint?: boolean }>, readonly max: number) {
    for (const p of parts) {
      const m = new THREE.InstancedMesh(p.geo, p.mat, max);
      m.frustumCulled = false;
      m.count = 0;
      this.meshes.push({ mesh: m, tint: !!p.tint });
      this.group.add(m);
      if (p.outline) {
        const o = new THREE.InstancedMesh(p.geo, outlineMaterial(p.outline), max);
        o.frustumCulled = false;
        o.count = 0;
        this.meshes.push({ mesh: o, tint: false });
        this.group.add(o);
      }
    }
  }
  set(items: Array<{ m: THREE.Matrix4; c?: THREE.Color }>): void {
    this.count = Math.min(items.length, this.max);
    for (const { mesh, tint } of this.meshes) {
      for (let i = 0; i < this.count; i++) {
        mesh.setMatrixAt(i, items[i].m);
        if (tint) mesh.setColorAt(i, items[i].c ?? WHITE);
      }
      mesh.count = this.count;
      mesh.instanceMatrix.needsUpdate = true;
      if (tint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
const WHITE = new THREE.Color(1, 1, 1);

const flat = (c: number) => Object.assign(toon(c), { flatShading: true });

/** Feuillus ronds (platanes). */
function roundTreeKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.22, 0.34, 3.2, 6).translate(0, 1.6, 0);
  const crown = mergeGeometries([
    new THREE.IcosahedronGeometry(2.6, 0).scale(1, 1.05, 1).translate(0, 4.8, 0),
    new THREE.IcosahedronGeometry(1.9, 0).translate(0.6, 6.4, -0.3),
    new THREE.IcosahedronGeometry(1.6, 0).translate(-1.3, 5.6, 0.7),
  ])!;
  return new Kind([
    { geo: trunk, mat: toon(0x6a3f5e), outline: 0.05 },
    { geo: crown, mat: flat(0xffffff), outline: 0.09, tint: true },
  ], MAX_TREES);
}

/** Conifères en étages. */
function pineKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.18, 0.26, 2, 6).translate(0, 1, 0);
  const crown = mergeGeometries([
    new THREE.ConeGeometry(2.3, 3.2, 7).translate(0, 3.2, 0),
    new THREE.ConeGeometry(1.8, 2.8, 7).translate(0, 4.8, 0),
    new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 6.3, 0),
  ])!;
  return new Kind([
    { geo: trunk, mat: toon(0x5a3552), outline: 0.05 },
    { geo: crown, mat: flat(0xffffff), outline: 0.08, tint: true },
  ], 900);
}

/** Peupliers élancés. */
function poplarKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6).translate(0, 1.2, 0);
  const crown = new THREE.IcosahedronGeometry(1.5, 1).scale(1, 2.6, 1).translate(0, 5.6, 0);
  return new Kind([
    { geo: trunk, mat: toon(0x6a3f5e), outline: 0.05 },
    { geo: crown, mat: flat(0xffffff), outline: 0.08, tint: true },
  ], 900);
}

/** Buissons et haies basses. */
function bushKind(): Kind {
  const geo = mergeGeometries([
    new THREE.IcosahedronGeometry(0.9, 0).translate(0, 0.6, 0),
    new THREE.IcosahedronGeometry(0.7, 0).translate(0.8, 0.5, 0.2),
    new THREE.IcosahedronGeometry(0.6, 0).translate(-0.7, 0.45, -0.3),
  ])!;
  return new Kind([{ geo, mat: flat(0xffffff), outline: 0.05, tint: true }], 2500);
}

function lampKind(): Kind {
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.12, 6, 6).translate(0, 3, 0),
    new THREE.CylinderGeometry(0.2, 0.24, 0.5, 8).translate(0, 0.25, 0),
    new THREE.BoxGeometry(0.09, 0.09, 1.3).translate(0, 5.95, 0.6),
    new THREE.BoxGeometry(0.5, 0.18, 0.34).translate(0, 5.85, 1.2),
  ])!;
  const light = new THREE.BoxGeometry(0.4, 0.06, 0.26).translate(0, 5.74, 1.2);
  return new Kind([
    { geo: pole, mat: toon(0x4a2f6b), outline: 0.035 },
    { geo: light, mat: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }) },
  ], MAX_LAMPS);
}

/** Voitures garées : carrosserie teintée, vitres, roues. Échelle légèrement agrandie comme le personnage. */
function carKind(): Kind {
  const body = mergeGeometries([
    new THREE.BoxGeometry(1.8, 0.62, 4.2).translate(0, 0.62, 0),
    new THREE.BoxGeometry(1.7, 0.2, 4.0).translate(0, 0.98, 0),
  ])!;
  const cabin = new THREE.BoxGeometry(1.56, 0.58, 2.1).translate(0, 1.36, -0.25);
  const glass = mergeGeometries([
    new THREE.BoxGeometry(1.6, 0.4, 0.05).translate(0, 1.36, 0.82),
    new THREE.BoxGeometry(1.6, 0.38, 0.05).translate(0, 1.36, -1.32),
    new THREE.BoxGeometry(0.05, 0.36, 1.8).translate(0.8, 1.38, -0.25),
    new THREE.BoxGeometry(0.05, 0.36, 1.8).translate(-0.8, 1.38, -0.25),
  ])!;
  const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.26, 10).rotateZ(Math.PI / 2);
  const wheels = mergeGeometries([
    wheel.clone().translate(0.82, 0.34, 1.35), wheel.clone().translate(-0.82, 0.34, 1.35),
    wheel.clone().translate(0.82, 0.34, -1.35), wheel.clone().translate(-0.82, 0.34, -1.35),
  ])!;
  const lights = mergeGeometries([
    new THREE.BoxGeometry(0.4, 0.14, 0.05).translate(0.6, 0.72, 2.11), new THREE.BoxGeometry(0.4, 0.14, 0.05).translate(-0.6, 0.72, 2.11),
  ])!;
  return new Kind([
    { geo: body, mat: toon(0xffffff), outline: 0.05, tint: true },
    { geo: cabin, mat: toon(0xffffff), outline: 0.04, tint: true },
    { geo: glass, mat: new THREE.MeshBasicMaterial({ color: 0x5a4790 }) },
    { geo: wheels, mat: toon(0x2a1a38) },
    { geo: lights, mat: new THREE.MeshBasicMaterial({ color: 0xfff1c9 }) },
  ], 1500);
}

/** Bandes blanches : pointillés centraux et passages piétons, à taille réelle. */
function stripeKind(): Kind {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  return new Kind([{ geo, mat: new THREE.MeshBasicMaterial({ color: 0xfffaf2, side: THREE.DoubleSide }) }], 9000);
}

/** Objets sur les toits : blocs de climatisation, cheminées, édicules. */
function roofPropKind(): Kind {
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  return new Kind([{ geo, mat: toon(0xffffff), outline: 0.03, tint: true }], 3000);
}

const LEAVES = ['#9a58b8', '#b06fc0', '#8a4fa8', '#c37bc2', '#a364c9', '#d38ab8'].map((c) => new THREE.Color(c));
const PINES = ['#6e4a9e', '#7d55a8', '#5f4290'].map((c) => new THREE.Color(c));
const BUSHES = ['#a866b8', '#b97ac4', '#9256a8', '#c88fc8'].map((c) => new THREE.Color(c));
const CARS = ['#ff6f91', '#ffd26a', '#7b8ee8', '#f4f0ea', '#4a2f6b', '#ff9a5a', '#9b7fd4', '#2f2340', '#e85a7a', '#8fd1c8'].map((c) => new THREE.Color(c));
const ROOF_PROPS = ['#e9d6e6', '#bfa6c9', '#8d6f9e', '#d7b9c4'].map((c) => new THREE.Color(c));

/** Tuile z14 (celle des données) qui contient un point. */
function tileBounds(lng: number, lat: number): [number, number, number, number] {
  const n = 2 ** 14;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  const lngOf = (tx: number) => (tx / n) * 360 - 180;
  const latOf = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return [lngOf(x), latOf(y + 1), lngOf(x + 1), latOf(y)];
}

/** Découpe un contour au rectangle de sa tuile (Sutherland-Hodgman) : supprime les recouvrements entre tuiles voisines. */
function clipRing(ring: number[][], [w, s, e, n]: [number, number, number, number]): number[][] {
  let out = ring;
  const edges: Array<[(p: number[]) => boolean, (a: number[], b: number[]) => number[]]> = [
    [(p) => p[0] >= w, (a, b) => [w, a[1] + ((b[1] - a[1]) * (w - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= e, (a, b) => [e, a[1] + ((b[1] - a[1]) * (e - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= s, (a, b) => [a[0] + ((b[0] - a[0]) * (s - a[1])) / (b[1] - a[1]), s]],
    [(p) => p[1] <= n, (a, b) => [a[0] + ((b[0] - a[0]) * (n - a[1])) / (b[1] - a[1]), n]],
  ];
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i], prev = src[(i + src.length - 1) % src.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}

export class CityDecorLayer implements CustomLayerInterface {
  readonly id = 'city-decor-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map!: MlMap;
  private renderer!: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly trees = roundTreeKind();
  private readonly pines = pineKind();
  private readonly poplars = poplarKind();
  private readonly bushes = bushKind();
  private readonly lamps = lampKind();
  private readonly cars = carKind();
  private readonly stripes = stripeKind();
  private readonly roofProps = roofPropKind();
  private readonly buildingMesh = new THREE.Mesh(new THREE.BufferGeometry(), buildingMaterial());
  private origin: LngLat | null = null;
  private center: LngLat;
  private dirty = true;
  private lastBuild = 0;
  private viewBearing = 0;

  constructor(start: LngLat) {
    this.center = start;
    this.buildingMesh.frustumCulled = false;
    for (const k of [this.trees, this.pines, this.poplars, this.bushes, this.lamps, this.cars, this.stripes, this.roofProps]) this.scene.add(k.group);
    this.scene.add(this.buildingMesh);
    this.scene.add(new THREE.HemisphereLight(0xffd6e8, 0x6b4a9a, 1.6));
    const sun = new THREE.DirectionalLight(0xffc49a, 2.2);
    sun.position.set(-40, 60, 30);
    this.scene.add(sun);
  }

  /** Appelé à chaque image avec la position du joueur et l'orientation de la caméra. */
  follow(p: LngLat, cameraBearing = 0): void {
    this.center = p;
    this.viewBearing = cameraBearing;
    if (!this.origin || distanceMeters(p, this.origin) > REBUILD_DISTANCE) this.dirty = true;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    // De nouvelles tuiles arrivent : on replace les objets (au plus une fois par seconde).
    map.on('sourcedata', (e) => {
      if (e.sourceId === 'osm' && e.isSourceLoaded) this.dirty = true;
    });
  }

  private rebuild(): void {
    const o = this.center;
    const om = maplibregl.MercatorCoordinate.fromLngLat([o.lng, o.lat], 0);
    const unit = om.meterInMercatorCoordinateUnits();
    const ox = om.x / unit, oz = om.y / unit; // origine en mètres « monde »
    const local = (c: number[]): Pt => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([c[0], c[1]], 0);
      return [(m.x - om.x) / unit, (m.y - om.y) / unit];
    };
    const near = ([x, z]: Pt, extra = 0) => x * x + z * z < (RADIUS + extra) ** 2;
    const q = (layer: string) => this.map.querySourceFeatures('osm', { sourceLayer: layer });
    // Hasard stable attaché au monde (et non au joueur) : un objet reste identique d'une reconstruction à l'autre.
    const wr = (x: number, z: number, k: number) => rand(Math.round(x + ox) * 0.731 + Math.round(z + oz) * 1.917 + k * 13.1);

    const taken = new Set<string>();
    const free = (x: number, z: number, cell: number, tag = '') => {
      const k = `${tag}${cell}:${Math.round(x / cell)},${Math.round(z / cell)}`;
      if (taken.has(k)) return false;
      taken.add(k);
      return true;
    };
    type Item = { m: THREE.Matrix4; c?: THREE.Color };
    const out = { tree: [] as Item[], pine: [] as Item[], poplar: [] as Item[], bush: [] as Item[], lamp: [] as Item[], car: [] as Item[], stripe: [] as Item[], prop: [] as Item[] };
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const put = (list: Item[], x: number, y: number, z: number, angle: number, sx: number, sy = sx, sz = sx, c?: THREE.Color) => {
      list.push({ m: new THREE.Matrix4().compose(pos.set(x, y, z), quat.setFromAxisAngle(up, angle), scl.set(sx, sy, sz)), c });
    };
    const pick = <T,>(arr: T[], r: number) => arr[Math.floor(r * arr.length) % arr.length];

    // --- Immeubles : découpés à leur tuile (plus de doublons qui scintillent), dessinés en 3D ---
    const buildings = new RingGrid();
    const footprints: Footprint[] = [];
    const seenB = new Set<string>();
    for (const f of q('building')) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const height = Math.max(3, Number(f.properties?.render_height ?? 10));
      const base = Math.min(height - 1, Number(f.properties?.render_min_height ?? 0));
      for (const poly of polys) {
        const outer0 = poly[0] as number[][];
        let cx = 0, cy = 0;
        for (const c of outer0) { cx += c[0]; cy += c[1]; }
        const tb = tileBounds(cx / outer0.length, cy / outer0.length);
        const outerLL = clipRing(outer0, tb);
        if (outerLL.length < 3) continue;
        const pts = outerLL.map(local);
        if (!pts.some((p: Pt) => near(p, BUILDING_RADIUS - RADIUS))) continue;
        const r = ringOf(pts);
        const key = `${Math.round(r.minX * 4)},${Math.round(r.minZ * 4)},${Math.round(r.maxX * 4)},${Math.round(r.maxZ * 4)},${Math.round(height)}`;
        if (seenB.has(key)) continue;
        seenB.add(key);
        const holes = (poly.slice(1) as number[][][]).map((h) => clipRing(h, tb)).filter((h) => h.length >= 3).map((h) => h.map(local));
        const seed = Math.abs(Math.round((r.minX + r.maxX) / 2 + ox) * 31 + Math.round((r.minZ + r.maxZ) / 2 + oz) * 17) % 99991;
        if (pts.some((p: Pt) => near(p, 80))) buildings.add(r);
        footprints.push({ outer: pts, holes, height, base, seed });
        // Objets sur le toit (climatisation, cheminées) pour les immeubles assez grands.
        const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
        if (area > 60 && near([r.minX, r.minZ], 100)) {
          const nProps = Math.min(4, Math.floor(area / 120) + 1);
          for (let i = 0; i < nProps; i++) {
            const px = r.minX + (r.maxX - r.minX) * (0.2 + 0.6 * rand(seed + i * 3));
            const pz = r.minZ + (r.maxZ - r.minZ) * (0.2 + 0.6 * rand(seed + i * 3 + 1));
            if (!inRing(r, px, pz)) continue;
            const kind = rand(seed + i * 5);
            const c = pick(ROOF_PROPS, rand(seed + i * 7));
            if (kind < 0.55) put(out.prop, px, height, pz, rand(seed + i) * 3, 1.6, 0.9, 1.1, c); // climatisation
            else if (kind < 0.85) put(out.prop, px, height, pz, 0, 0.6, 1.8, 0.6, c); // cheminée
            else put(out.prop, px, height, pz, rand(seed + i) * 3, 3, 2.6, 3, c); // édicule d'ascenseur
          }
        }
      }
    }
    const geo = buildingGeometry(footprints);
    this.buildingMesh.geometry.dispose();
    this.buildingMesh.geometry = geo;

    // --- Rues : arbres d'alignement, lampadaires, voitures garées, marquages ---
    const roads = q('transportation').filter((f) => HALF_ROAD[f.properties?.class as string] !== undefined && f.properties?.brunnel !== 'tunnel');
    // Carrefours : extrémités de lignes partagées par au moins 3 tronçons.
    const ends = new Map<string, number>();
    const endKey = (p: Pt) => `${Math.round(p[0])},${Math.round(p[1])}`;
    const linesOf = (f: (typeof roads)[number]) =>
      (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) as number[][][];
    for (const f of roads)
      for (const line of linesOf(f)) {
        if (line.length < 2) continue;
        for (const p of [local(line[0]), local(line[line.length - 1])]) ends.set(endKey(p), (ends.get(endKey(p)) ?? 0) + 1);
      }

    for (const f of roads) {
      const cls = f.properties?.class as string;
      const half = HALF_ROAD[cls];
      const avenue = AVENUES.has(cls);
      const major = MAJOR.has(cls);
      const parking = ['minor', 'tertiary', 'secondary'].includes(cls);
      for (const line of linesOf(f)) {
        const pts = line.map(local);
        if (pts.length < 2) continue;
        let total = 0;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push((total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
        // Point et direction à une distance donnée le long de la ligne.
        const at = (d: number) => {
          let i = 1;
          while (i < pts.length - 1 && cum[i] < d) i++;
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const len = cum[i] - cum[i - 1] || 1;
          const k = (d - cum[i - 1]) / len;
          return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dx: (bx - ax) / len, dz: (bz - az) / len };
        };
        const startJ = (ends.get(endKey(pts[0])) ?? 0) >= 3;
        const endJ = (ends.get(endKey(pts[pts.length - 1])) ?? 0) >= 3;
        // Passages piétons près des carrefours.
        if (cls !== 'service' && total > 16) {
          for (const [isJ, d0] of [[startJ, 7], [endJ, total - 7]] as Array<[boolean, number]>) {
            if (!isJ) continue;
            const p = at(d0);
            if (!near([p.x, p.z]) || !free(p.x, p.z, 6, 'zebra')) continue;
            const ang = Math.atan2(p.dx, p.dz);
            const nx = -p.dz, nz = p.dx;
            for (let w = -half + 0.5; w <= half - 0.5; w += 1.1) put(out.stripe, p.x + nx * w, 0, p.z + nz * w, ang, 0.55, 1, 3);
          }
        }
        // Pointillés centraux (3 m tous les 8 m), hors carrefours.
        if (major)
          for (let d = 10; d < total - 10; d += 8) {
            const p = at(d);
            if (near([p.x, p.z]) && free(p.x, p.z, 3, 'dash')) put(out.stripe, p.x, 0, p.z, Math.atan2(p.dx, p.dz), 0.22, 1, 3);
          }
        // Mobilier le long des trottoirs.
        const step = avenue ? 13 : 24;
        for (let d = step / 2, i = 0; d < total; d += step, i++) {
          const p = at(d);
          if (!near([p.x, p.z])) continue;
          const nx = -p.dz, nz = p.dx;
          for (const side of [1, -1]) {
            const lampHere = cls !== 'service' && (avenue ? (i + (side > 0 ? 0 : 1)) % 2 === 0 : side === 1 && i % 1 === 0);
            const off = half + (lampHere ? 0.6 : 1.8);
            const x = p.x + nx * off * side, z = p.z + nz * off * side;
            if (buildings.hits(x, z, 0.8)) continue;
            if (lampHere) {
              if (free(x, z, 8, 'lamp')) put(out.lamp, x, 0, z, Math.atan2(-nx * side, -nz * side), 1);
            } else if (avenue && free(x, z, 6, 'tree')) {
              const r = wr(x, z, 1);
              const sc = 0.85 + wr(x, z, 2) * 0.35;
              if (r < 0.8) put(out.tree, x, 0, z, wr(x, z, 3) * 6.28, sc, sc, sc, pick(LEAVES, wr(x, z, 4)));
              else put(out.poplar, x, 0, z, 0, sc, sc, sc, pick(LEAVES, wr(x, z, 4)));
            }
          }
        }
        // Voitures garées le long du trottoir, en laissant libres les abords des carrefours.
        if (parking)
          for (let d = 12; d < total - 12; d += 6.2) {
            const p = at(d);
            if (!near([p.x, p.z], -150)) continue;
            const nx = -p.dz, nz = p.dx;
            for (const side of [1, -1]) {
              const off = half - 1.15;
              const x = p.x + nx * off * side, z = p.z + nz * off * side;
              if (wr(x, z, 9) < 0.38 || buildings.hits(x, z, 1.2) || !free(x, z, 5, 'car')) continue;
              const ang = Math.atan2(p.dx, p.dz) + (wr(x, z, 10) < 0.5 ? 0 : Math.PI);
              put(out.car, x, 0, z, ang, 1.1, 1.1, 1.1, pick(CARS, wr(x, z, 11)));
            }
          }
      }
    }

    // --- Parcs : bosquets variés et buissons, en grille irrégulière attachée au monde ---
    for (const f of q('park')) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const ring = ringOf((poly[0] as number[][]).map(local));
        const holes = (poly.slice(1) as number[][][]).map((h) => ringOf(h.map(local)));
        const g = 9;
        const minX = Math.max(ring.minX, -RADIUS) + ox, maxX = Math.min(ring.maxX, RADIUS) + ox;
        const minZ = Math.max(ring.minZ, -RADIUS) + oz, maxZ = Math.min(ring.maxZ, RADIUS) + oz;
        for (let gx = Math.floor(minX / g); gx * g <= maxX; gx++)
          for (let gz = Math.floor(minZ / g); gz * g <= maxZ; gz++) {
            const seed = (gx % 100000) * 131 + (gz % 100000) * 71;
            const r0 = rand(seed);
            if (r0 < 0.22) continue; // clairières
            const x = gx * g - ox + (rand(seed + 1) - 0.5) * 7;
            const z = gz * g - oz + (rand(seed + 2) - 0.5) * 7;
            if (!near([x, z]) || !inRing(ring, x, z) || holes.some((h) => inRing(h, x, z)) || buildings.hits(x, z, 1.5)) continue;
            if (!free(x, z, 5, 'park')) continue;
            const sc = 0.75 + rand(seed + 4) * 0.6;
            const a = rand(seed + 3) * 6.28;
            if (r0 < 0.42) put(out.bush, x, 0, z, a, sc, sc, sc, pick(BUSHES, rand(seed + 5)));
            else if (r0 < 0.62) put(out.pine, x, 0, z, a, sc, sc, sc, pick(PINES, rand(seed + 5)));
            else if (r0 < 0.7) put(out.poplar, x, 0, z, a, sc, sc, sc, pick(LEAVES, rand(seed + 5)));
            else put(out.tree, x, 0, z, a, sc, sc, sc, pick(LEAVES, rand(seed + 5)));
          }
      }
    }

    this.trees.set(out.tree);
    this.pines.set(out.pine);
    this.poplars.set(out.poplar);
    this.bushes.set(out.bush);
    this.lamps.set(out.lamp);
    this.cars.set(out.car);
    this.stripes.set(out.stripe);
    this.roofProps.set(out.prop);
    this.origin = o;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    const now = performance.now();
    if (this.dirty && now - this.lastBuild > 1000) {
      this.dirty = false;
      this.lastBuild = now;
      this.rebuild();
    }
    if (!this.origin) return;
    const merc = maplibregl.MercatorCoordinate.fromLngLat([this.origin.lng, this.origin.lat], 0);
    const s = merc.meterInMercatorCoordinateUnits();
    const world = new THREE.Matrix4()
      .makeTranslation(merc.x, merc.y, merc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    const m = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix = m.multiply(world);

    // Trou de visibilité : position du joueur à l'écran (pixels du canevas).
    const pm = maplibregl.MercatorCoordinate.fromLngLat([this.center.lng, this.center.lat], 0);
    const px = (pm.x - merc.x) / s, pz = (pm.y - merc.y) / s;
    buildingView.uPlayer.value.set(px, pz);
    const b = (this.viewBearing * Math.PI) / 180;
    buildingView.uForward.value.set(Math.sin(b), -Math.cos(b));
    const clip = new THREE.Vector4(px, 2.5, pz, 1).applyMatrix4(this.camera.projectionMatrix);
    const canvas = this.map.getCanvas();
    if (clip.w > 0) {
      buildingView.uHolePx.value.set(((clip.x / clip.w) * 0.5 + 0.5) * canvas.width, ((clip.y / clip.w) * 0.5 + 0.5) * canvas.height);
      buildingView.uHoleR.value = Math.min(canvas.width, canvas.height) * 0.2;
    }
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }
}
