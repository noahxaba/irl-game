import * as THREE from 'three';
import { toonRamp } from '../characters/rig';
import { palette } from './style';

/**
 * Immeubles 3D dessinés par le jeu (et non plus par la carte) : les fenêtres sont calculées
 * en mètres réels dans le shader, donc elles ne bougent plus et ne changent plus d'aspect au zoom.
 * Étages de 3,2 m, une fenêtre tous les 3,6 m, rez-de-chaussée en vitrines.
 */

export type Footprint = { outer: Array<[number, number]>; holes: Array<Array<[number, number]>>; height: number; base: number; seed: number };

const FLOOR = 3.2;
const BAY = 3.6;

function wallColor(h: number): THREE.Color {
  const low = new THREE.Color(palette.buildingLow), mid = new THREE.Color(palette.buildingMid), high = new THREE.Color(palette.buildingHigh);
  return h < 25 ? low.lerp(mid, h / 25) : mid.lerp(high, Math.min(1, (h - 25) / 45));
}
function roofColor(h: number): THREE.Color {
  const low = new THREE.Color(palette.roofLow), mid = new THREE.Color(palette.roofMid), high = new THREE.Color(palette.roofHigh);
  return h < 25 ? low.lerp(mid, h / 25) : mid.lerp(high, Math.min(1, (h - 25) / 45));
}

function inRing(p: Array<[number, number]>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function buildingGeometry(list: Footprint[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], wall: number[] = [];
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, u: number, v: number, kind: number, top: number, seed: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    col.push(c.r, c.g, c.b);
    wall.push(u, v, kind, top + seed * 1000);
  };
  for (const b of list) {
    const wc = wallColor(b.height), rc = roofColor(b.height);
    const rings = [b.outer, ...b.holes];
    rings.forEach((ring0, ri) => {
      const ring = ring0.slice();
      if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
      if (ring.length < 3) return;
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        let nx = (bz - az) / len, nz = -(bx - ax) / len;
        // La normale doit sortir du bâtiment : vers l'extérieur du contour, vers l'intérieur d'une cour.
        const inside = inRing(ring, (ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05);
        if (inside === (ri === 0)) { nx = -nx; nz = -nz; }
        // Fenêtres centrées sur chaque façade.
        const u0 = u + ((len % BAY) / 2) * -1;
        const h = b.height, y0 = b.base;
        const t = h;
        push(ax, y0, az, nx, 0, nz, wc, u0, y0, 0, t, b.seed);
        push(bx, y0, bz, nx, 0, nz, wc, u0 + len, y0, 0, t, b.seed);
        push(bx, h, bz, nx, 0, nz, wc, u0 + len, h, 0, t, b.seed);
        push(ax, y0, az, nx, 0, nz, wc, u0, y0, 0, t, b.seed);
        push(bx, h, bz, nx, 0, nz, wc, u0 + len, h, 0, t, b.seed);
        push(ax, h, az, nx, 0, nz, wc, u0, h, 0, t, b.seed);
        u += Math.ceil(len / BAY) * BAY;
      }
    });
    // Toit.
    const outer = b.outer.map(([x, z]) => new THREE.Vector2(x, z));
    if (outer.length > 3 && outer[0].equals(outer[outer.length - 1])) outer.pop();
    const holes = b.holes.map((h) => {
      const v = h.map(([x, z]) => new THREE.Vector2(x, z));
      if (v.length > 3 && v[0].equals(v[v.length - 1])) v.pop();
      return v;
    });
    if (outer.length < 3) continue;
    const all = [...outer, ...holes.flat()];
    for (const [a, c, d] of THREE.ShapeUtils.triangulateShape(outer, holes)) {
      for (const i of [a, c, d]) push(all[i].x, b.height, all[i].y, 0, 1, 0, rc, 0, 0, 1, b.height, b.seed);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aWall', new THREE.Float32BufferAttribute(wall, 4));
  // Les toits sont vus du dessus : on les rend des deux côtés pour ne pas dépendre du sens des triangles.
  return g;
}

/** Position du joueur et direction de la caméra (repère local, mètres) : sert à « couper » les immeubles qui le cachent. */
export const buildingView = {
  uPlayer: { value: new THREE.Vector2() },
  uForward: { value: new THREE.Vector2(0, -1) },
};

export function buildingMaterial(): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonRamp(), side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, buildingView);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aWall;\nvarying vec4 vWall;\nuniform vec2 uPlayer;\nuniform vec2 uForward;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vWall = aWall;
// Vue en coupe : les immeubles entre la caméra et le joueur sont rabotés au rez-de-chaussée, pour ne jamais le cacher.
{
  vec2 rel = position.xz - uPlayer;
  float along = dot(rel, uForward);
  float side = abs(dot(rel, vec2(-uForward.y, uForward.x)));
  float cut = smoothstep(-2.0, -8.0, along) * (1.0 - smoothstep(30.0, 45.0, side)) * (1.0 - smoothstep(110.0, 140.0, -along));
  transformed.y = mix(transformed.y, min(transformed.y, 2.6), cut);
  if (aWall.z < 0.5) vWall.y = transformed.y;
}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vWall;
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 winGlow = vec3(0.0);`)
      .replace('#include <color_fragment>', `#include <color_fragment>
if (vWall.z < 0.5) {
  float top = mod(vWall.w, 1000.0);
  float seed = floor(vWall.w / 1000.0);
  vec2 cell = vec2(vWall.x / ${BAY.toFixed(1)}, vWall.y / ${FLOOR.toFixed(1)});
  vec2 f = fract(cell);
  vec2 id = floor(cell);
  float ground = step(id.y, 0.5) * step(-0.5, id.y);
  // Bandeau entre les étages.
  if (f.y < 0.07 && vWall.y > 1.0) diffuseColor.rgb *= 0.8;
  // Corniche sous le toit.
  if (vWall.y > top - 0.6) diffuseColor.rgb *= 0.78;
  bool fullFloor = vWall.y < top - 1.0 && (id.y + 1.0) * ${FLOOR.toFixed(1)} < top + 0.2;
  vec2 lo = ground > 0.5 ? vec2(0.08, 0.06) : vec2(0.24, 0.28);
  vec2 hi = ground > 0.5 ? vec2(0.92, 0.78) : vec2(0.76, 0.84);
  if (fullFloor && top > 2.5) {
    vec2 frameLo = lo - vec2(0.04, 0.05), frameHi = hi + vec2(0.04, 0.05);
    if (all(greaterThan(f, frameLo)) && all(lessThan(f, frameHi))) diffuseColor.rgb *= 0.72;
    if (all(greaterThan(f, lo)) && all(lessThan(f, hi))) {
      float r = hash12(id + seed * 7.13);
      if (ground > 0.5) {
        // Vitrines : chaudes et lumineuses.
        diffuseColor.rgb = mix(vec3(1.0, 0.78, 0.55), vec3(1.0, 0.9, 0.7), r);
        winGlow = diffuseColor.rgb * 0.55;
      } else if (r < 0.32) {
        diffuseColor.rgb = mix(vec3(1.0, 0.82, 0.5), vec3(1.0, 0.9, 0.68), fract(r * 9.0));
        winGlow = diffuseColor.rgb * 0.6;
      } else {
        // Vitre qui reflète le ciel du soir (violet vers rose).
        vec2 w = (f - lo) / (hi - lo);
        diffuseColor.rgb = mix(vec3(0.42, 0.3, 0.66), vec3(0.75, 0.5, 0.8), w.y);
        if (abs(w.x - (1.0 - w.y)) < 0.18) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.75, 0.86), 0.5);
      }
      // Croisillon.
      if (abs(((f.x - lo.x) / (hi.x - lo.x)) - 0.5) < 0.03 && ground < 0.5) diffuseColor.rgb *= 0.6;
    }
  }
  // Ombre douce au pied des murs.
  diffuseColor.rgb *= mix(0.75, 1.0, smoothstep(0.0, 2.5, vWall.y));
}`)
      // Normales déjà orientées vers l'extérieur : on ne les retourne pas selon la face vue.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += winGlow;');
  };
  return m;
}
