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

const RADIUS = 380; // mètres autour du joueur (arbres, lampadaires)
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

/** Un type d'objet = plusieurs pièces qui partagent les mêmes positions d'instances. */
class Kind {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  count = 0;
  constructor(parts: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; outline?: number }>, readonly max: number) {
    for (const p of parts) {
      const m = new THREE.InstancedMesh(p.geo, p.mat, max);
      m.frustumCulled = false;
      m.count = 0;
      this.meshes.push(m);
      this.group.add(m);
      if (p.outline) {
        const o = new THREE.InstancedMesh(p.geo, outlineMaterial(p.outline), max);
        o.frustumCulled = false;
        o.count = 0;
        this.meshes.push(o);
        this.group.add(o);
      }
    }
  }
  set(matrices: THREE.Matrix4[]): void {
    this.count = Math.min(matrices.length, this.max);
    for (const m of this.meshes) {
      for (let i = 0; i < this.count; i++) m.setMatrixAt(i, matrices[i]);
      m.count = this.count;
      m.instanceMatrix.needsUpdate = true;
    }
  }
}

function treeKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.22, 0.34, 3.2, 6).translate(0, 1.6, 0);
  const crown = mergeGeometries([
    new THREE.IcosahedronGeometry(2.6, 0).scale(1, 1.05, 1).translate(0, 4.8, 0),
    new THREE.IcosahedronGeometry(1.9, 0).translate(0.6, 6.4, -0.3),
    new THREE.IcosahedronGeometry(1.6, 0).translate(-1.3, 5.6, 0.7),
  ])!;
  crown.computeVertexNormals();
  return new Kind(
    [
      { geo: trunk, mat: toon(0x6a3f5e), outline: 0.05 },
      { geo: crown, mat: Object.assign(toon(0x9a58b8), { flatShading: true }), outline: 0.09 },
    ],
    MAX_TREES,
  );
}

function lampKind(): Kind {
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.12, 6, 6).translate(0, 3, 0),
    new THREE.BoxGeometry(0.09, 0.09, 1.3).translate(0, 5.95, 0.6),
    new THREE.BoxGeometry(0.5, 0.18, 0.34).translate(0, 5.85, 1.2),
  ])!;
  const light = new THREE.BoxGeometry(0.4, 0.06, 0.26).translate(0, 5.74, 1.2);
  return new Kind(
    [
      { geo: pole, mat: toon(0x4a2f6b), outline: 0.035 },
      { geo: light, mat: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }) },
    ],
    MAX_LAMPS,
  );
}

/** Pointillés au centre des grands axes : dessinés en 3D pour garder leur taille réelle à tous les zooms. */
function dashKind(): Kind {
  const geo = new THREE.PlaneGeometry(0.22, 3).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  return new Kind([{ geo, mat: new THREE.MeshBasicMaterial({ color: 0xfffaf2, side: THREE.DoubleSide }) }], 4000);
}

export class CityDecorLayer implements CustomLayerInterface {
  readonly id = 'city-decor-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map!: MlMap;
  private renderer!: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly trees = treeKind();
  private readonly lamps = lampKind();
  private readonly buildingMesh = new THREE.Mesh(new THREE.BufferGeometry(), buildingMaterial());
  private readonly dashes = dashKind();
  private origin: LngLat | null = null;
  private center: LngLat;
  private dirty = true;
  private lastBuild = 0;

  constructor(start: LngLat) {
    this.center = start;
    this.buildingMesh.frustumCulled = false;
    this.scene.add(this.buildingMesh, this.trees.group, this.lamps.group, this.dashes.group);
    this.scene.add(new THREE.HemisphereLight(0xffd6e8, 0x6b4a9a, 1.6));
    const sun = new THREE.DirectionalLight(0xffc49a, 2.2);
    sun.position.set(-40, 60, 30);
    this.scene.add(sun);
  }

  private viewBearing = 0;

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
    const local = (c: number[]): Pt => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([c[0], c[1]], 0);
      return [(m.x - om.x) / unit, (m.y - om.y) / unit];
    };
    const near = ([x, z]: Pt, extra = 0) => x * x + z * z < (RADIUS + extra) ** 2;
    const q = (layer: string) => this.map.querySourceFeatures('osm', { sourceLayer: layer });

    // Immeubles : dessinés en 3D, et servent aussi à ne rien planter à l'intérieur.
    const buildings = new RingGrid();
    const footprints: Footprint[] = [];
    const seenB = new Set<string>();
    for (const f of q('building')) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const height = Math.max(3, Number(f.properties?.render_height ?? 10));
      const base = Math.min(height - 1, Number(f.properties?.render_min_height ?? 0));
      for (const poly of polys) {
        const pts = poly[0].map(local);
        if (!pts.some((p: Pt) => near(p, BUILDING_RADIUS - RADIUS))) continue;
        const r = ringOf(pts);
        // Les tuiles se recouvrent : un même immeuble peut revenir plusieurs fois.
        const key = `${Math.round(r.minX * 2)},${Math.round(r.minZ * 2)},${Math.round(r.maxX * 2)},${Math.round(r.maxZ * 2)},${pts.length}`;
        if (seenB.has(key)) continue;
        seenB.add(key);
        if (pts.some((p: Pt) => near(p, 80))) buildings.add(r);
        footprints.push({
          outer: pts,
          holes: poly.slice(1).map((h: number[][]) => h.map(local)),
          height,
          base,
          seed: (Math.abs(Math.round(r.minX + om.x / unit) * 31 + Math.round(r.minZ + om.y / unit) * 17) % 997) + 1,
        });
      }
    }
    const geo = buildingGeometry(footprints);
    this.buildingMesh.geometry.dispose();
    this.buildingMesh.geometry = geo;

    const taken = new Set<string>();
    const free = (x: number, z: number, cell: number) => {
      const k = `${cell}:${Math.round(x / cell)},${Math.round(z / cell)}`;
      if (taken.has(k)) return false;
      taken.add(k);
      return true;
    };
    const tree: THREE.Matrix4[] = [];
    const lamp: THREE.Matrix4[] = [];
    const dash: THREE.Matrix4[] = [];
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const place = (list: THREE.Matrix4[], x: number, z: number, angle: number, scale: number) => {
      list.push(new THREE.Matrix4().compose(pos.set(x, 0, z), quat.setFromAxisAngle(up, angle), scl.setScalar(scale)));
    };

    // Rues : arbres d'alignement sur les avenues, lampadaires partout.
    for (const f of q('transportation')) {
      const cls = f.properties?.class as string;
      const half = HALF_ROAD[cls];
      if (half === undefined || f.properties?.brunnel === 'tunnel') continue;
      const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
      const avenue = AVENUES.has(cls);
      for (const line of lines) {
        const pts = line.map(local);
        let carry = 0;
        let dashCarry = 0;
        for (let i = 1; i < pts.length; i++) {
          const [ax, az] = pts[i - 1];
          const [bx, bz] = pts[i];
          const len = Math.hypot(bx - ax, bz - az);
          if (len < 0.01) continue;
          const dx = (bx - ax) / len;
          const dz = (bz - az) / len;
          const nx = -dz;
          const nz = dx;
          const step = avenue ? 13 : 26;
          if (MAJOR.has(cls)) {
            // Un trait de 3 m tous les 8 m, calé sur le monde pour ne pas « glisser ».
            const ang = Math.atan2(dx, dz);
            for (let d = (8 - ((dashCarry % 8) + 8) % 8) % 8; d < len; d += 8) {
              const cx = ax + dx * (d + 1.5), cz = az + dz * (d + 1.5);
              if (near([cx, cz]) && free(cx, cz, 2)) place(dash, cx, cz, ang, 1);
            }
            dashCarry += len;
          }
          for (let d = carry; d < len; d += step) {
            const cx = ax + dx * d;
            const cz = az + dz * d;
            if (!near([cx, cz])) continue;
            const k = Math.round(cx * 3 + cz * 7);
            for (const side of [1, -1]) {
              // Lampadaire au bord du trottoir, bras tourné vers la chaussée ; en quinconce avec les arbres sur les avenues.
              const idx = Math.floor(d / step) + (side > 0 ? 0 : 1);
              const isLamp = cls !== 'service' && (avenue ? idx % 2 === 0 : side === 1);
              const off = half + (isLamp ? 0.6 : 1.8);
              const x = cx + nx * off * side;
              const z = cz + nz * off * side;
              if (buildings.hits(x, z, 0.8)) continue;
              if (isLamp) {
                if (free(x, z, 8)) place(lamp, x, z, Math.atan2(-nx * side, -nz * side), 1);
              } else if (avenue && free(x, z, 6)) {
                place(tree, x, z, rand(k + side) * 6.28, 0.85 + rand(k * 2 + side) * 0.35);
              }
            }
          }
          carry = (carry - len) % step;
          if (carry < 0) carry += step;
        }
      }
    }

    // Parcs : semis d'arbres en grille irrégulière.
    for (const f of q('park')) {
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const ring = ringOf(poly[0].map(local));
        const holes = poly.slice(1).map((h: number[][]) => ringOf(h.map(local)));
        const ox = om.x / unit, oz = om.y / unit; // origin in world meters
        const minX = Math.max(ring.minX, -RADIUS) + ox, maxX = Math.min(ring.maxX, RADIUS) + ox;
        const minZ = Math.max(ring.minZ, -RADIUS) + oz, maxZ = Math.min(ring.maxZ, RADIUS) + oz;
        const g = 10;
        for (let gx = Math.floor(minX / g); gx * g <= maxX; gx++)
          for (let gz = Math.floor(minZ / g); gz * g <= maxZ; gz++) {
            // Grille alignée sur le monde (pas sur le joueur) : les arbres ne bougent pas quand on recalcule.
            const seed = (gx % 100000) * 131 + (gz % 100000) * 71;
            if (rand(seed) < 0.3) continue; // clairières
            const x = gx * g - ox + (rand(seed + 1) - 0.5) * 7;
            const z = gz * g - oz + (rand(seed + 2) - 0.5) * 7;
            if (!near([x, z]) || !inRing(ring, x, z) || holes.some((h: Ring) => inRing(h, x, z)) || buildings.hits(x, z, 1.5)) continue;
            if (free(x, z, 6)) place(tree, x, z, rand(seed + 3) * 6.28, 0.8 + rand(seed + 4) * 0.55);
          }
      }
    }

    this.trees.set(tree);
    this.lamps.set(lamp);
    this.dashes.set(dash);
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
    const pm = maplibregl.MercatorCoordinate.fromLngLat([this.center.lng, this.center.lat], 0);
    buildingView.uPlayer.value.set((pm.x - merc.x) / s, (pm.y - merc.y) / s);
    const b = (this.viewBearing * Math.PI) / 180;
    buildingView.uForward.value.set(Math.sin(b), -Math.cos(b));
    const world = new THREE.Matrix4()
      .makeTranslation(merc.x, merc.y, merc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
    const m = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix = m.multiply(world);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }
}
