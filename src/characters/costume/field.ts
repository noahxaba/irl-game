import * as THREE from 'three';

/**
 * Mesure du corps d'un personnage, dans sa pose de repos (bras en croix) : on déroule sa surface sur une
 * grille (tour du membre × longueur) pour connaître, en chaque point, le rayon du corps et les os qui le
 * portent. Les vêtements sont ensuite construits par-dessus, donc à la taille exacte de chaque personne.
 */
export const MAJOR = [
  'pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'Head',
  'clavicle_l', 'upperarm_l', 'lowerarm_l', 'hand_l', 'thigh_l', 'calf_l', 'foot_l', 'ball_l',
  'clavicle_r', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_r', 'calf_r', 'foot_r', 'ball_r',
] as const;
export type Bone = (typeof MAJOR)[number];
const NB = MAJOR.length;
const FINGER = /^(index|middle|ring|pinky|thumb)_.*_([lr])$/;

/** Os principal d'un os quelconque (doigt → main, visage → tête). */
export function majorOf(name: string): number {
  const i = (MAJOR as readonly string[]).indexOf(name);
  if (i >= 0) return i;
  const f = FINGER.exec(name);
  if (f) return (MAJOR as readonly string[]).indexOf(`hand_${f[2]}`);
  if (name.startsWith('face_')) return 5;
  if (name.startsWith('ball_')) return (MAJOR as readonly string[]).indexOf(name.endsWith('_l') ? 'ball_l' : 'ball_r');
  return 0;
}

/**
 * Sommets d'une pièce, exprimés dans la pose de repos du corps. Un visage ou une coiffure greffés viennent d'une
 * autre personne : ils ont leurs propres matrices de liaison, donc une autre hauteur de tête au repos.
 */
export function restPositions(mesh: THREE.SkinnedMesh, body: THREE.SkinnedMesh): THREE.BufferAttribute {
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  if (mesh.skeleton === body.skeleton) return position as THREE.BufferAttribute;
  const rest = new Map(body.skeleton.bones.map((b, i) => [b, body.skeleton.boneInverses[i]]));
  const move = mesh.skeleton.bones.map((b, i) => {
    const inv = rest.get(b);
    return inv ? inv.clone().invert().multiply(mesh.skeleton.boneInverses[i]) : new THREE.Matrix4();
  });
  const out = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3), p = new THREE.Vector3(), q = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    sum.set(0, 0, 0);
    for (let k = 0; k < 4; k++) {
      const w = skinWeight.getComponent(i, k);
      if (w) sum.addScaledVector(q.copy(p).applyMatrix4(move[skinIndex.getComponent(i, k)]), w);
    }
    out.setXYZ(i, sum.x, sum.y, sum.z);
  }
  return out;
}

/** Grille déroulée : nu cases autour (fermée), nv rangées dans la longueur. */
export type Grid = { nu: number; nv: number; r: Float32Array; w: Float32Array };

export class BodyField {
  /** Positions (9 nombres) des triangles, os dominant et poids de chaque sommet. */
  private readonly pos: Float32Array;
  private readonly groups: Uint8Array;
  private readonly weights: Float32Array;
  private readonly count: number;
  readonly joints = {} as Record<Bone, THREE.Vector3>;
  readonly face = new Map<string, THREE.Vector3>();

  constructor(readonly meshes: THREE.SkinnedMesh[]) {
    const skeleton = meshes[0].skeleton;
    const m = new THREE.Matrix4();
    skeleton.bones.forEach((b, i) => {
      const p = new THREE.Vector3().setFromMatrixPosition(m.copy(skeleton.boneInverses[i]).invert());
      if ((MAJOR as readonly string[]).includes(b.name)) this.joints[b.name as Bone] = p;
      else if (b.name.startsWith('face_')) this.face.set(b.name.slice(5), p);
    });
    let n = 0;
    for (const mesh of meshes) n += mesh.geometry.index!.count / 3;
    this.count = n;
    this.pos = new Float32Array(n * 9);
    this.groups = new Uint8Array(n);
    this.weights = new Float32Array(n * NB);
    let t = 0;
    for (const mesh of meshes) {
      const map = mesh.skeleton.bones.map((b) => majorOf(b.name));
      const { skinIndex, skinWeight } = mesh.geometry.attributes, position = restPositions(mesh, meshes[0]);
      const index = mesh.geometry.index!;
      for (let k = 0; k < index.count; k += 3, t++) {
        const w = this.weights.subarray(t * NB, t * NB + NB);
        for (let c = 0; c < 3; c++) {
          const i = index.getX(k + c);
          this.pos[t * 9 + c * 3] = position.getX(i);
          this.pos[t * 9 + c * 3 + 1] = position.getY(i);
          this.pos[t * 9 + c * 3 + 2] = position.getZ(i);
          for (let j = 0; j < 4; j++) w[map[skinIndex.getComponent(i, j)]] += skinWeight.getComponent(i, j) / 3;
        }
        let best = 0;
        for (let j = 1; j < NB; j++) if (w[j] > w[best]) best = j;
        this.groups[t] = best;
      }
    }
  }

  /**
   * Déroule les triangles des os demandés sur une grille. `map` donne (tour 0..1, longueur 0..1, rayon)
   * d'un point du corps, ou false s'il est hors du vêtement. On garde le rayon le plus grand de chaque case.
   */
  unroll(bones: Bone[], nu: number, nv: number, map: (p: THREE.Vector3, out: Float32Array) => boolean, limit = 1): Grid {
    const wanted = new Uint8Array(NB);
    for (const b of bones) wanted[(MAJOR as readonly string[]).indexOf(b)] = 1;
    const r = new Float32Array(nu * nv).fill(-1);
    const w = new Float32Array(nu * nv * NB);
    const p = new THREE.Vector3(), out = new Float32Array(3);
    for (let t = 0; t < this.count; t++) {
      if (!wanted[this.groups[t]]) continue;
      const o = t * 9, P = this.pos;
      const e = Math.max(
        Math.hypot(P[o] - P[o + 3], P[o + 1] - P[o + 4], P[o + 2] - P[o + 5]),
        Math.hypot(P[o] - P[o + 6], P[o + 1] - P[o + 7], P[o + 2] - P[o + 8]),
        Math.hypot(P[o + 3] - P[o + 6], P[o + 4] - P[o + 7], P[o + 5] - P[o + 8]),
      );
      const n = Math.min(24, Math.max(1, Math.ceil(e / 0.008)));
      for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) {
        const u = a / n, v = b / n, q = 1 - u - v;
        p.set(P[o] * q + P[o + 3] * u + P[o + 6] * v, P[o + 1] * q + P[o + 4] * u + P[o + 7] * v, P[o + 2] * q + P[o + 5] * u + P[o + 8] * v);
        if (!map(p, out) || out[1] < 0 || out[1] > 1) continue;
        const i = ((Math.floor(out[0] * nu + 0.5) % nu) + nu) % nu, j = Math.round(out[1] * (nv - 1));
        const c = j * nu + i, rad = Math.min(limit, out[2]);
        if (rad > r[c]) {
          r[c] = rad;
          for (let k = 0; k < NB; k++) w[c * NB + k] = this.weights[t * NB + k];
        }
      }
    }
    const g = { nu, nv, r, w };
    fill(g);
    return g;
  }
}

/** Remplit les cases vides depuis leurs voisines, de proche en proche. */
function fill(g: Grid): void {
  const { nu, nv, r, w } = g;
  if (!r.some((x) => x >= 0)) { r.fill(0.05); return; }
  for (let pass = 0; pass < nu + nv; pass++) {
    const add: [number, number, Float32Array][] = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const c = j * nu + i;
      if (r[c] >= 0) continue;
      let n = 0, s = 0;
      const acc = new Float32Array(NB);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const y = j + dj;
        if (y < 0 || y >= nv) continue;
        const d = y * nu + ((i + di + nu) % nu);
        if (r[d] < 0) continue;
        n++; s += r[d];
        for (let k = 0; k < NB; k++) acc[k] += w[d * NB + k];
      }
      if (n) add.push([c, s / n, acc.map((x) => x / n)]);
    }
    if (!add.length) break;
    for (const [c, rad, acc] of add) { r[c] = rad; w.set(acc, c * NB); }
  }
}

function blur(src: Float32Array, nu: number, nv: number, size: number): Float32Array {
  const a = new Float32Array(src.length), b = new Float32Array(src.length);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const c = (j * nu + i) * size, l = (j * nu + ((i + nu - 1) % nu)) * size, r = (j * nu + ((i + 1) % nu)) * size;
    for (let k = 0; k < size; k++) a[c + k] = src[c + k] * 0.5 + (src[l + k] + src[r + k]) * 0.25;
  }
  for (let j = 0; j < nv; j++) {
    const u = Math.max(0, j - 1), d = Math.min(nv - 1, j + 1);
    for (let i = 0; i < nu * size; i++) b[j * nu * size + i] = a[j * nu * size + i] * 0.5 + (a[u * nu * size + i] + a[d * nu * size + i]) * 0.25;
  }
  return b;
}

/** Tissu tendu : le vêtement passe par-dessus les creux du corps au lieu de les suivre, puis s'adoucit. */
export function drape(g: Grid, tension: number, soft = 2): void {
  const base = g.r;
  let r = base;
  for (let i = 0; i < tension; i++) {
    const b = blur(r, g.nu, g.nv, 1);
    for (let c = 0; c < b.length; c++) b[c] = Math.max(b[c], base[c]);
    r = b;
  }
  for (let i = 0; i < soft; i++) r = blur(r, g.nu, g.nv, 1);
  g.r = r;
  for (let i = 0; i < 4; i++) g.w = blur(g.w, g.nu, g.nv, NB);
}

/** Surface d'un vêtement : positions et normales au repos, et poids des os, sur la même grille. */
export class Surface {
  readonly p: Float32Array;
  readonly n: Float32Array;
  /** Relief des plis, -1..1 : assombrit les creux. */
  readonly shade: Float32Array;
  constructor(readonly nu: number, readonly nv: number, readonly w: Float32Array,
    at: (u: number, v: number, i: number, j: number, out: THREE.Vector3) => number, readonly open = false) {
    this.p = new Float32Array(nu * nv * 3);
    this.n = new Float32Array(nu * nv * 3);
    this.shade = new Float32Array(nu * nv);
    const out = new THREE.Vector3();
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const c = j * nu + i;
      this.shade[c] = at(i / (open ? nu - 1 : nu), j / (nv - 1), i, j, out);
      out.toArray(this.p, c * 3);
    }
    this.normals();
  }

  private normals(): void {
    const { nu, nv, p, n, open } = this;
    const next = (i: number) => (open ? Math.min(nu - 1, i + 1) : (i + 1) % nu), prev = (i: number) => (open ? Math.max(0, i - 1) : (i + nu - 1) % nu);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), centre = new THREE.Vector3();
    let sign = 0;
    for (let pass = 0; pass < 2; pass++) for (let j = 0; j < nv; j++) {
      centre.set(0, 0, 0);
      for (let i = 0; i < nu; i++) centre.add(d.fromArray(p, (j * nu + i) * 3));
      centre.divideScalar(nu);
      for (let i = 0; i < nu; i++) {
        const c = j * nu + i;
        a.fromArray(p, (j * nu + next(i)) * 3).sub(b.fromArray(p, (j * nu + prev(i)) * 3));
        b.fromArray(p, (Math.min(nv - 1, j + 1) * nu + i) * 3).sub(d.fromArray(p, (Math.max(0, j - 1) * nu + i) * 3));
        a.cross(b).normalize();
        if (pass === 0) sign += a.dot(d.fromArray(p, c * 3).sub(centre));
        else a.multiplyScalar(sign < 0 ? -1 : 1).toArray(n, c * 3);
      }
    }
    this.flipped = sign < 0;
  }
  flipped = false;

  /** Point de la surface (interpolé), décalé de `out` mètres vers l'extérieur. */
  at(u: number, v: number, out = 0): Anchor {
    const { nu, nv } = this;
    const x = (((u % 1) + 1) % 1) * nu, y = Math.min(1, Math.max(0, v)) * (nv - 1);
    const i0 = Math.floor(x) % nu, i1 = (i0 + 1) % nu, j0 = Math.min(nv - 1, Math.floor(y)), j1 = Math.min(nv - 1, j0 + 1);
    const fx = x - Math.floor(x), fy = y - j0;
    const p = new THREE.Vector3(), n = new THREE.Vector3(), w = new Float32Array(NB), t = new THREE.Vector3();
    for (const [i, j, k] of [[i0, j0, (1 - fx) * (1 - fy)], [i1, j0, fx * (1 - fy)], [i0, j1, (1 - fx) * fy], [i1, j1, fx * fy]]) {
      const c = j * nu + i;
      p.addScaledVector(t.fromArray(this.p, c * 3), k);
      n.addScaledVector(t.fromArray(this.n, c * 3), k);
      for (let b = 0; b < NB; b++) w[b] += this.w[c * NB + b] * k;
    }
    n.normalize();
    p.addScaledVector(n, out);
    return { p, n, w };
  }
}
export type Anchor = { p: THREE.Vector3; n: THREE.Vector3; w: Float32Array };

/** Poids tout entiers sur un os. */
export function rigid(bone: Bone): Float32Array {
  const w = new Float32Array(NB);
  w[(MAJOR as readonly string[]).indexOf(bone)] = 1;
  return w;
}
/** Même os pour toute une grille. */
export function rigidGrid(bone: Bone, cells: number): Float32Array {
  const w = new Float32Array(NB * cells), b = (MAJOR as readonly string[]).indexOf(bone);
  for (let c = 0; c < cells; c++) w[c * NB + b] = 1;
  return w;
}
export { NB };
