import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BodyField, MAJOR, NB, Surface, drape, majorOf, restPositions, rigid, rigidGrid, type Anchor, type Bone } from './field';
import { cloth, fur, metal, noise, plain } from './fabrics';
import type { BackGear, Cloth, Costume, HeadGear, Wear } from './types';

/**
 * Habille un personnage : fabrique, dans sa pose de repos, de vrais vêtements 3D (manteau, manches, pantalon,
 * bottes, fourrures, barbe, chapeau…) posés sur son squelette, et masque ses vêtements d'origine.
 * Tout est calculé sur place en quelques dizaines de millisecondes : aucun modèle à télécharger.
 */
export type Host = {
  /** Corps avec ses vêtements d'origine (le premier sert de mesure, les suivants partagent sa forme) : seules les mains (et la tête s'il la contient) restent visibles. */
  body: THREE.SkinnedMesh[];
  /** Tête seule, quand elle est séparée du corps. */
  head: THREE.SkinnedMesh[];
  /** Cheveux en cartes : coupés sous le chapeau. */
  hair: THREE.SkinnedMesh[];
  /** Pièces à cacher avec un costume complet (chaussures, vêtements du personnage dessin animé). */
  extras: THREE.Object3D[];
  /** Volumes de cheveux à cacher sous un chapeau. */
  hairExtras: THREE.Object3D[];
};
export type Dressed = { remove(): void };

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bell = (x: number, w: number) => Math.exp(-(x * x) / (w * w));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Réglage d'un tube : demi-largeur sur la surface, épaisseur, et poils éventuels. */
type Tube = { width: number | ((t: number) => number); thick: number | ((t: number) => number); closed?: boolean; seg?: number; square?: boolean; lift?: number; twist?: number };

class Tailor {
  readonly group = new THREE.Group();
  private readonly batches = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  readonly field: BodyField;
  readonly j: BodyField['joints'];
  private readonly slot: number[];
  private readonly restore: (() => void)[] = [];
  private readonly brow: number;
  private readonly lip: THREE.Vector3;
  private readonly headZ: number;
  private readonly crown: number;

  constructor(private readonly host: Host, private readonly light: boolean) {
    this.field = new BodyField([host.body[0], ...host.head]);
    this.j = this.field.joints;
    const bones = host.body[0].skeleton.bones;
    this.slot = MAJOR.map((n) => Math.max(0, bones.findIndex((b) => b.name === n)));
    const H = this.j.Head;
    this.brow = this.field.face.get('MMiddleEyebrow')?.y ?? H.y + 0.113;
    this.lip = this.field.face.get('MUpperLip')?.clone() ?? V(0, H.y + 0.034, H.z + 0.128);
    // Crâne : centre et sommet, mesurés au-dessus des sourcils.
    let lo = 9, hi = -9, top = -9;
    for (const m of host.head.length ? host.head : host.body) {
      const p = this.rest(m);
      for (let i = 0; i < p.count; i++) if (p.getY(i) > this.brow) {
        lo = Math.min(lo, p.getZ(i)); hi = Math.max(hi, p.getZ(i)); top = Math.max(top, p.getY(i));
      }
    }
    this.headZ = (lo + hi) / 2;
    this.crown = top;
  }

  private readonly rests = new Map<THREE.SkinnedMesh, THREE.BufferAttribute>();
  /** Sommets d'une pièce dans la pose de repos du corps (visage greffé compris). */
  private rest(m: THREE.SkinnedMesh): THREE.BufferAttribute {
    let p = this.rests.get(m);
    if (!p) this.rests.set(m, (p = restPositions(m, this.host.body[0])));
    return p;
  }

  // --- Assemblage -------------------------------------------------------------------------------

  private push(key: string, make: () => THREE.Material, geo: THREE.BufferGeometry): void {
    let b = this.batches.get(key);
    if (!b) this.batches.set(key, (b = { mat: make(), geos: [] }));
    b.geos.push(geo);
  }

  private geometry(pos: number[] | Float32Array, nor: number[] | Float32Array, uv: number[], col: number[], w: Float32Array, idx: number[]): THREE.BufferGeometry {
    const n = pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // Les quatre os les plus forts, ramenés à une somme de 1.
      const used = [-1, -1, -1, -1], val = [0, 0, 0, 0];
      for (let b = 0; b < NB; b++) {
        const x = w[i * NB + b];
        for (let k = 0; k < 4; k++) if (x > val[k]) {
          for (let q = 3; q > k; q--) { val[q] = val[q - 1]; used[q] = used[q - 1]; }
          val[k] = x; used[k] = b;
          break;
        }
      }
      const s = val[0] + val[1] + val[2] + val[3] || 1;
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = used[k] < 0 ? 0 : this.slot[used[k]]; sw[i * 4 + k] = val[k] / s; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(idx);
    return g;
  }

  /** Pose une surface de tissu ; le relief des plis assombrit légèrement les creux. */
  private sheet(s: Surface, key: string, make: () => THREE.Material, dark: (v: number, u: number) => number = () => 1): void {
    const { nu, nv } = s, cols = s.open ? nu : nu + 1;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const w = new Float32Array(cols * nv * NB);
    for (let j = 0; j < nv; j++) for (let i = 0; i < cols; i++) {
      const c = j * nu + (i % nu);
      pos.push(s.p[c * 3], s.p[c * 3 + 1], s.p[c * 3 + 2]);
      nor.push(s.n[c * 3], s.n[c * 3 + 1], s.n[c * 3 + 2]);
      uv.push(i / (cols - 1), j / (nv - 1));
      const k = (0.94 + 0.22 * Math.max(-1, Math.min(0.4, s.shade[c]))) * dark(j / (nv - 1), i / nu);
      col.push(k, k, k);
      w.set(s.w.subarray(c * NB, c * NB + NB), (j * cols + i) * NB);
    }
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i, b = a + 1, d = a + cols, e = d + 1;
      if (s.flipped) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
    }
    this.push(key, make, this.geometry(pos, nor, uv, col, w, idx));
  }

  /** Répète une surface en couches de poils. */
  private hairy(pos: number[], nor: number[], furUv: number[], w: Float32Array, idx: number[], color: string, length: number | ((i: number) => number), layers = 9, long = false, droop = 0.35): void {
    // En jeu le personnage est petit à l'écran : deux fois moins de couches suffisent.
    if (this.light) layers = Math.ceil(layers * 0.5);
    const n = pos.length / 3;
    const P: number[] = [], N: number[] = [], U: number[] = [], S: number[] = [], I: number[] = [];
    const W = new Float32Array(n * layers * NB);
    for (let l = 0; l < layers; l++) {
      const t = l / (layers - 1);
      for (let i = 0; i < n; i++) {
        const len = (typeof length === 'number' ? length : length(i)) * t;
        P.push(pos[i * 3] + nor[i * 3] * len, pos[i * 3 + 1] + nor[i * 3 + 1] * len - len * t * droop, pos[i * 3 + 2] + nor[i * 3 + 2] * len);
        N.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
        U.push(furUv[i * 2], furUv[i * 2 + 1]);
        S.push(t);
      }
      W.set(w, n * l * NB);
      for (const k of idx) I.push(k + n * l);
    }
    const g = this.geometry(P, N, U, new Array(P.length).fill(1), W, I);
    g.setAttribute('aShell', new THREE.Float32BufferAttribute(S, 1));
    g.setAttribute('aFur', new THREE.Float32BufferAttribute(U, 2));
    this.push('fur' + color + long, () => fur(color, long), g);
  }

  /** Boudin qui suit un chemin posé sur le vêtement (galon, ceinture, fourrure, écharpe). */
  private tube(path: Anchor[], o: Tube, emit: { fur: string; length: number } | { key: string; make: () => THREE.Material }): void {
    const n = path.length, seg = o.seg ?? 10;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], fu: number[] = [], idx: number[] = [];
    const rows = o.closed ? n + 1 : n;
    const w = new Float32Array(rows * (seg + 1) * NB);
    const t = V(), side = V(), nn = V(), p = V(), q = V();
    let run = 0;
    // Nombre entier de motifs de poils sur la longueur : pas de couture visible sur les anneaux.
    let tiles = 1;
    const total = path.reduce((s, a, i) => s + (i ? a.p.distanceTo(path[i - 1].p) : 0), 0) + (o.closed ? path[0].p.distanceTo(path[n - 1].p) : 0);
    tiles = Math.max(1, Math.round(total / 0.22)) * 4;
    for (let i = 0; i < rows; i++) {
      const a = path[i % n];
      const prev = o.closed ? path[(i - 1 + n) % n] : path[Math.max(0, i - 1)], next = o.closed ? path[(i + 1) % n] : path[Math.min(n - 1, i + 1)];
      if (i) run += a.p.distanceTo(path[(i - 1) % n].p);
      t.copy(next.p).sub(prev.p).normalize();
      nn.copy(a.n).addScaledVector(t, -a.n.dot(t)).normalize();
      side.crossVectors(t, nn);
      const f = i / (rows - 1);
      const W = typeof o.width === 'number' ? o.width : o.width(f), T = typeof o.thick === 'number' ? o.thick : o.thick(f);
      for (let k = 0; k <= seg; k++) {
        const g = (k / seg) * TAU + (o.square ? TAU / seg / 2 : 0);
        let c = Math.cos(g), s = Math.sin(g);
        if (o.square) { const m = Math.max(Math.abs(c), Math.abs(s)); c = Math.max(-1, Math.min(1, (c / m) * 1.0)); s /= m; }
        p.copy(a.p).addScaledVector(side, c * W).addScaledVector(nn, s * T + T * (o.lift ?? 0.4));
        q.copy(side).multiplyScalar(c / Math.max(W, 1e-4)).addScaledVector(nn, s / Math.max(T, 1e-4)).normalize();
        // Bouts arrondis des tubes ouverts : la première et la dernière rangée se referment.
        if (!o.closed && (i === 0 || i === rows - 1)) { p.lerp(q.copy(a.p).addScaledVector(nn, T * (o.lift ?? 0.4)), 0.999); q.copy(t).multiplyScalar(i ? 1 : -1); }
        pos.push(p.x, p.y, p.z);
        nor.push(q.x, q.y, q.z);
        uv.push(k / seg, run / total + (o.twist ?? 0) * (k / seg));
        fu.push((run / total) * tiles, ((k / seg) * Math.PI * (W + T)) / 0.055);
        w.set(a.w, (i * (seg + 1) + k) * NB);
      }
    }
    for (let i = 0; i < rows - 1; i++) for (let k = 0; k < seg; k++) {
      const a = i * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    if ('fur' in emit) this.hairy(pos, nor, fu, w, idx, emit.fur, emit.length);
    else this.push(emit.key, emit.make, this.geometry(pos, nor, uv, new Array(pos.length).fill(1), w, idx));
  }

  /** Petite pièce rigide (bouton, boucle, grelot) posée à un endroit du vêtement. */
  private piece(geo: THREE.BufferGeometry, at: Anchor, key: string, make: () => THREE.Material, up = V(0, 1, 0)): void {
    const g = geo.index ? geo : geo;
    const x = V().crossVectors(up, at.n).normalize(), y = V().crossVectors(at.n, x);
    g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, at.n).setPosition(at.p));
    const n = g.attributes.position.count, w = new Float32Array(n * NB);
    for (let i = 0; i < n; i++) w.set(at.w, i * NB);
    const idx = g.index ? [...(g.index.array as Uint16Array)] : [...Array(n).keys()];
    this.push(key, make, this.geometry(g.attributes.position.array as Float32Array, g.attributes.normal.array as Float32Array,
      [...(g.attributes.uv.array as Float32Array)], new Array(n * 3).fill(1), w, idx));
  }

  private furBall(centre: THREE.Vector3, r: number, bone: Float32Array, color: string, length = 0.016): void {
    const s = new THREE.SphereGeometry(r, 18, 12);
    const p = s.attributes.position, n = s.attributes.normal, u = s.attributes.uv;
    const pos: number[] = [], nor: number[] = [], fu: number[] = [], w = new Float32Array(p.count * NB);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) + centre.x, p.getY(i) + centre.y, p.getZ(i) + centre.z);
      nor.push(n.getX(i), n.getY(i), n.getZ(i));
      fu.push(u.getX(i) * Math.max(1, Math.round((TAU * r) / 0.055)), (u.getY(i) * Math.PI * r) / 0.055);
      w.set(bone, i * NB);
    }
    this.hairy(pos, nor, fu, w, [...(s.index!.array as Uint16Array)], color, length, 9);
  }

  /** Retire du modèle les triangles que la tenue recouvre (rien à dessiner dessous, rien qui dépasse). */
  private trim(m: THREE.SkinnedMesh, keep: (major: number, a: number, b: number, c: number) => boolean): void {
    const geo = m.geometry, index = geo.index!, { skinIndex, skinWeight } = geo.attributes;
    const map = m.skeleton.bones.map((b) => majorOf(b.name));
    const main = (i: number) => { let b = 0; for (let k = 1; k < 4; k++) if (skinWeight.getComponent(i, k) > skinWeight.getComponent(i, b)) b = k; return map[skinIndex.getComponent(i, b)]; };
    const out: number[] = [];
    for (let k = 0; k < index.count; k += 3) {
      const a = index.getX(k), b = index.getX(k + 1), c = index.getX(k + 2);
      if (keep(main(a), a, b, c)) out.push(a, b, c);
    }
    const cut = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(geo.attributes)) cut.setAttribute(n, a);
    cut.morphAttributes = geo.morphAttributes;
    cut.morphTargetsRelative = geo.morphTargetsRelative;
    cut.setIndex(out);
    m.geometry = cut;
    this.restore.push(() => { m.geometry = geo; });
  }

  private hide(list: THREE.Object3D[]): void {
    for (const o of list) {
      // Un parent vide garde la visibilité propre de la pièce (réglée ailleurs) intacte.
      const layers = o.layers.mask;
      o.traverse((c) => c.layers.disableAll());
      this.restore.push(() => o.traverse((c) => { c.layers.mask = layers || 1; }));
    }
  }

  // --- Vêtements --------------------------------------------------------------------------------

  private zAxis(y: number): number {
    const a = this.j.pelvis, b = this.j.spine_03, c = this.j.neck_01;
    return y < b.y ? mix(a.z, b.z, smooth(a.y, b.y, y)) : mix(b.z, c.z, smooth(b.y, c.y + 0.03, y));
  }

  /** Efface certains os d'une rangée de la grille (part 0..1) et redonne leur poids aux autres. */
  private without(g: { w: Float32Array; nu: number }, row: number, drop: number[], k: number, fallback: Bone): void {
    if (k <= 0) return;
    for (let i = 0; i < g.nu; i++) {
      const o = (row * g.nu + i) * NB;
      let sum = 0;
      for (const b of drop) g.w[o + b] *= 1 - k;
      for (let b = 0; b < NB; b++) sum += g.w[o + b];
      if (sum < 0.05) { g.w[o + MAJOR.indexOf(fallback)] += 1 - sum; sum = 1; }
      for (let b = 0; b < NB; b++) g.w[o + b] /= sum;
    }
  }

  private torso!: Surface;
  private vOfY: (y: number) => number = () => 0;

  private top(c: Costume): void {
    const t = c.top, j = this.j;
    const crotch = j.thigh_l.y * 0.925, yb = crotch + t.hem, yc = j.spine_03.y, zc = this.zAxis(yc);
    const armX = Math.abs(j.upperarm_l.x), R = 0.2, PHI = 1.27, L = yc - yb + PHI * R;
    const waist = j.spine_01.y + 0.025;
    const nu = 72, nv = Math.round(L / 0.0105);
    this.vOfY = (y) => (y - yb) / L;
    const long = t.hem < 0;
    const g = this.field.unroll(
      ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'upperarm_l', 'upperarm_r', ...(t.hem < 0.12 ? (['thigh_l', 'thigh_r'] as Bone[]) : [])],
      nu, nv, (p, o) => {
        if (Math.abs(p.x) > armX + 0.012) return false;
        if (p.y <= yc) {
          const z = p.z - this.zAxis(p.y);
          o[0] = Math.atan2(p.x, z) / TAU; o[1] = (p.y - yb) / L; o[2] = Math.hypot(p.x, z);
        } else {
          const z = p.z - zc, h = Math.hypot(p.x, z), e = Math.atan2(p.y - yc, h);
          o[0] = Math.atan2(p.x, z) / TAU; o[1] = (yc - yb + e * R) / L; o[2] = Math.hypot(h, p.y - yc);
        }
        return true;
      }, 0.245);
    if (this.robe) for (let q = 0; q < nv; q++) {
      // Sous une robe, les manches larges gonflent les flancs : on revient à une carrure ordinaire.
      const y = yb + (q / (nv - 1)) * L, cap = mix(0.135, 0.165, smooth(waist, j.upperarm_l.y - 0.1, y)) + 0.055 * (1 - smooth(crotch + 0.06, waist, y));
      if (y < yc + 0.03) for (let i = 0; i < nu; i++) g.r[q * nu + i] = Math.min(cap, g.r[q * nu + i]);
    }
    drape(g, long ? 26 : 14, 3);
    // Une robe ample est accrochée aux bras jusqu'à la taille : sous l'aisselle, le buste ne suit que le dos.
    const arms = MAJOR.flatMap((b, k) => (/^(upperarm|lowerarm|hand)/.test(b) ? [k] : []));
    for (let q = 0; q < nv; q++) { const y = yb + (q / (nv - 1)) * L; this.without(g, q, arms, 1 - smooth(j.upperarm_l.y - 0.16, j.upperarm_l.y - 0.07, y), y > j.spine_02.y ? 'spine_02' : 'spine_01'); }
    if (this.robe) for (let q = 0; q < nv; q++) {
      // La robe attache ses hanches n'importe où : le bas du buste est repris par le bassin.
      const y = yb + (q / (nv - 1)) * L, k = 1 - smooth(waist - 0.03, waist + 0.06, y);
      for (let i = 0; k > 0 && i < nu; i++) {
        const o = (q * nu + i) * NB;
        for (let b = 0; b < NB; b++) g.w[o + b] *= 1 - k;
        g.w[o + MAJOR.indexOf('pelvis')] += k;
      }
    }
    // Pan du manteau : les deux jambes se partagent le tissu en douceur au milieu, avec une part de bassin.
    const pel = MAJOR.indexOf('pelvis'), tl = MAJOR.indexOf('thigh_l'), tr = MAJOR.indexOf('thigh_r');
    for (let q = 0; q < nv; q++) {
      const y = yb + (q / (nv - 1)) * L, k = 1 - smooth(crotch - 0.03, j.thigh_l.y + 0.06, y);
      if (k <= 0) continue;
      for (let i = 0; i < nu; i++) {
        const o = (q * nu + i) * NB, side = 0.5 + 0.5 * Math.sin((i / nu) * TAU);
        for (let b = 0; b < NB; b++) g.w[o + b] *= 1 - k;
        g.w[o + pel] += k * 0.42; g.w[o + tl] += k * 0.58 * smooth(0.12, 0.88, side); g.w[o + tr] += k * 0.58 * (1 - smooth(0.12, 0.88, side));
      }
    }
    const belted = c.belt ? 1 : 0;
    const s = new Surface(nu, nv, g.w, (u, v, i, q, out) => {
      const s0 = v * L, y0 = yb + s0, a = u * TAU, front = bell(Math.atan2(Math.sin(a), Math.cos(a)), 0.95);
      let r = g.r[q * nu + i];
      const below = Math.max(0, waist - y0), up = smooth(waist, waist + 0.12, y0);
      // Plis : verticaux sous la taille, en travers au creux des reins et des côtes, tirés vers les emmanchures.
      const gather = belted * bell(y0 - waist, 0.085);
      const skirt = noise(u * 13, y0 * 2.2 + 3, 13) * 0.7 + noise(u * 24, y0 * 3, 24) * 0.35;
      const cross = noise(u * 5 + y0 * 5, y0 * 17, 5);
      const f = skirt * smooth(0, 0.2, below) * (0.6 + below * 3) + cross * (0.32 + 0.5 * bell(y0 - waist - 0.09, 0.08)) * (1 - smooth(0.05, 0.12, below));
      const soft = t.fabric === 'matelasse' ? 0.4 : t.fabric === 'satin' ? 0.5 : 1;
      let amp = 0.0085 * soft;
      r += t.ease * (1 - 0.75 * gather) + f * amp + noise(u * 26, y0 * 2.6, 26) * 0.0045 * gather;
      r += (t.flare ?? 0) * Math.pow(Math.min(1, below / 0.38), 1.15);
      r += (t.belly ?? 0) * front * bell(y0 - (waist + 0.055), 0.13) * (1 - 0.35 * gather);
      // Doudoune : boudins horizontaux gonflés entre deux surpiqûres.
      let shade = f;
      if (t.fabric === 'matelasse') { const b = Math.abs(Math.sin((s0 / 0.075) * Math.PI)); r += Math.pow(b, 0.6) * 0.016; shade = -0.9 + 1.2 * Math.pow(b, 0.4); }
      // Taille resserrée par le bord côte des blousons et des pulls.
      if (!long && !t.jagged) r -= 0.006 * (1 - smooth(0.05, 0.08, s0)) - 0.007 * bell(s0 - 0.085, 0.03);
      let y = y0;
      if (t.jagged) y += (Math.abs(((u * 14) % 1) - 0.5) * 2) * 0.055 * (1 - smooth(0, 0.09, s0));
      if (y0 <= yc) out.set(Math.sin(a) * r, y, this.zAxis(y0) + Math.cos(a) * r);
      else {
        const e = (y0 - yc) / R;
        out.set(Math.sin(a) * r * Math.cos(e), yc + r * Math.sin(e), zc + Math.cos(a) * r * Math.cos(e));
      }
      return shade * (0.5 + up * 0.1);
    });
    this.torso = s;
    const circ = 1.0;
    const armpit = (v: number, u: number) => {
      const y = yb + v * L;
      return 1 - 0.3 * bell(y - (j.upperarm_l.y - 0.09), 0.05) * bell(Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75)), 0.05) - (belted ? 0.22 * bell(y - waist, 0.045) : 0);
    };
    this.sheet(s, 'top', () => cloth(t.color, t.fabric, circ, L, t.pattern), armpit);

    // Manches : du haut de l'épaule au poignet.
    for (const side of ['l', 'r'] as const) {
      const S = j[`upperarm_${side}`], E = j[`lowerarm_${side}`], H = j[`hand_${side}`], sg = Math.sign(S.x);
      const x0 = Math.abs(S.x) - 0.045, x1 = Math.abs(H.x) + 0.014, len = x1 - x0, n = Math.round(len / 0.0095);
      const mid = (x: number) => { const t0 = smooth(Math.abs(S.x), Math.abs(E.x), x), t1 = smooth(Math.abs(E.x), Math.abs(H.x), x); return [mix(mix(S.y, E.y, t0), H.y, t1), mix(mix(S.z, E.z, t0), H.z, t1)]; };
      const sg2 = this.field.unroll([`clavicle_${side}`, `upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`], 36, n, (p, o) => {
        const x = p.x * sg, [cy, cz] = mid(x);
        o[0] = Math.atan2(p.z - cz, p.y - cy) / TAU; o[1] = (x - x0) / len; o[2] = Math.hypot(p.y - cy, p.z - cz);
        return true;
      }, 0.078);
      // Manches de robe : ramenées à la largeur d'une manche ordinaire, et détachées du buste.
      const trunk = MAJOR.flatMap((b, k) => (/^(pelvis|spine|thigh)/.test(b) ? [k] : []));
      for (let q = 0; q < n; q++) {
        const x = x0 + (q / (n - 1)) * len, cap = mix(0.078, 0.056, smooth(Math.abs(S.x) + 0.03, Math.abs(E.x) + 0.05, x));
        for (let i = 0; i < 36; i++) sg2.r[q * 36 + i] = Math.min(cap, sg2.r[q * 36 + i]);
        this.without(sg2, q, trunk, smooth(Math.abs(S.x) + 0.01, Math.abs(S.x) + 0.07, x), `upperarm_${side}`);
      }
      drape(sg2, 12, 3);
      const elbow = Math.abs(E.x) - x0;
      const puff = t.fabric === 'matelasse';
      const sl = new Surface(36, n, sg2.w, (u, v, i, q, out) => {
        const d = v * len, x = x0 + d, [cy, cz] = mid(x), a = u * TAU;
        const f = noise(u * 4 + d * 7, d * 34, 4) * (0.35 + 0.9 * bell(d - elbow, 0.075) + 0.7 * bell(d - len + 0.07, 0.05)) + noise(u * 5, d * 11 + 4, 5) * 0.35;
        // La manche ne descend pas plus bas que l'emmanchure et s'élargit à peine vers le poignet.
        let r = Math.max(0.036, sg2.r[q * 36 + i]) + t.ease * 0.62 * smooth(-0.02, 0.09, d) + f * (puff ? 0.002 : 0.0058);
        let shade = f * 0.8;
        if (puff) { const b = Math.abs(Math.sin((d / 0.07) * Math.PI)); r += Math.pow(b, 0.6) * 0.012; shade = -0.9 + 1.2 * Math.pow(b, 0.4); }
        if (t.rib) r = mix(r, 0.041, smooth(len - 0.055, len - 0.03, d));
        else if (long || c.fur?.cuffs) r = mix(r, Math.max(r, 0.047), smooth(len - 0.14, len, d));
        r *= 1 - 0.12 * (1 - smooth(0, 0.05, d));
        out.set(sg * x, cy + Math.cos(a) * r, cz + Math.sin(a) * r);
        return shade;
      });
      const color = t.sleeves ?? t.color;
      const pat = t.pattern && t.pattern.type === 'rayures' ? t.pattern : undefined;
      this.sheet(sl, 'sleeve', () => cloth(color, t.fabric, 0.4, len, pat), (v) => 1 - 0.25 * bell(v * len - 0.05, 0.035));
      const loop = (v: number, out: number, n = 40) => Array.from({ length: n }, (_, i) => sl.at(i / n, v, out));
      if (c.fur?.cuffs) this.tube(loop(1 - 0.034 / len, 0.004), { width: 0.034, thick: 0.013, closed: true, seg: 12 }, { fur: c.fur.color, length: 0.014 });
      if (t.rib) this.tube(loop(1 - 0.026 / len, 0.001), { width: 0.027, thick: 0.007, closed: true, seg: 8 }, { key: 'rib', make: () => this.ribbed(t.rib!) });
      if (c.braid) for (const d of [0.05, 0.075]) this.tube(loop(1 - d / len, 0.001), { width: 0.006, thick: 0.003, closed: true, seg: 6 }, { key: 'gold' + c.braid, make: () => metal(c.braid!) });
      if (c.gloves) this.glove(side, c.gloves);
    }

    const ring = (v: number, out: number, n = 72) => Array.from({ length: n }, (_, i) => s.at(i / n, v, out));
    const F = c.fur;
    if (F?.hem) this.tube(ring(0.03 / L, 0.002), { width: 0.036, thick: 0.013, closed: true, seg: 12 }, { fur: F.color, length: 0.015 });
    if (F?.front) this.tube(Array.from({ length: 60 }, (_, i) => s.at(0, mix(0.05 / L, 0.955, i / 59), 0.002)), { width: 0.03, thick: 0.011, seg: 12 }, { fur: F.color, length: 0.014 });
    if (F?.collar) this.tube(Array.from({ length: 48 }, (_, i) => { const u = i / 48, a = u * TAU; return s.at(u, 0.955 - 0.075 * bell(Math.atan2(Math.sin(a), Math.cos(a)), 0.7), 0.008); }),
      { width: 0.04, thick: 0.022, closed: true, seg: 14 }, { fur: F.color, length: 0.018 });
    if (t.rib) {
      this.tube(ring(0.03 / L, 0.0), { width: 0.033, thick: 0.007, closed: true, seg: 8 }, { key: 'rib', make: () => this.ribbed(t.rib!) });
      if (!t.collar) this.tube(ring(0.968, 0.004, 48), { width: 0.018, thick: 0.009, closed: true, seg: 8 }, { key: 'rib', make: () => this.ribbed(t.rib!) });
    }
    if (t.collar) {
      // Col montant, légèrement évasé autour du cou.
      const N = 48, M = 8, w = new Float32Array(N * M * NB);
      const base = ring(0.93, 0.004, N), nk = j.neck_01;
      for (let q = 0; q < M; q++) for (let i = 0; i < N; i++) w.set(base[i].w, (q * N + i) * NB);
      const col = new Surface(N, M, w, (_u, v, i, _q, out) => {
        const b = base[i].p, k = smooth(0, 0.5, v);
        out.set(mix(b.x, b.x * 0.86, k), b.y + v * 0.062, mix(b.z, (b.z - nk.z) * 0.9 + nk.z + 0.006, k));
        return 0;
      });
      this.sheet(col, 'collar', () => cloth(t.collar!, t.fabric === 'matelasse' ? 'toile' : t.fabric, 0.5, 0.08));
      if (c.braid) this.tube(Array.from({ length: 48 }, (_, i) => col.at(i / 48, 0.95, 0)), { width: 0.005, thick: 0.004, closed: true, seg: 6 }, { key: 'gold' + c.braid, make: () => metal(c.braid!) });
    }
    if (t.jagged) this.jaggedCollar(s, t.jagged);
    if (t.zip) {
      const path = Array.from({ length: 50 }, (_, i) => s.at(0, mix(0.01, 0.95, i / 49), 0));
      this.tube(path, { width: 0.009, thick: 0.002, seg: 6 }, { key: 'zipband', make: () => plain('#15161c', 0.8) });
      this.tube(path.map((a) => ({ ...a, p: a.p.clone().addScaledVector(a.n, 0.0015) })), { width: 0.0028, thick: 0.0022, seg: 6 }, { key: 'gold' + t.zip, make: () => metal(t.zip!) });
    }
    if (c.belt) {
      const vb = this.vOfY(waist), B = c.belt;
      const over = (u: number) => (F?.front ? 0.025 * bell(Math.min(u, 1 - u), 0.05) : 0);
      this.tube(Array.from({ length: 72 }, (_, i) => s.at(i / 72, vb, 0.001 + over(i / 72))), { width: B.width, thick: 0.0045, closed: true, seg: 8, square: true }, { key: 'leather' + B.color, make: () => cloth(B.color, 'cuir', 1, 0.2) });
      const at = s.at(0, vb, 0.009 + over(0)), wd = B.width * 1.25, th = 0.009;
      for (const [x, y, w, h] of [[-wd, 0, th, wd * 2], [wd, 0, th, wd * 2], [0, wd, wd * 2 + th, th], [0, -wd, wd * 2 + th, th], [wd * 0.35, 0, wd * 1.2, th * 0.6]])
        this.piece(new THREE.BoxGeometry(w, h, th * 0.7).translate(x, y, 0), at, 'gold' + B.buckle, () => metal(B.buckle));
    }
    if (c.buttons) {
      const b = c.buttons, r = b.size ?? 0.011;
      for (let i = 0; i < b.count; i++) {
        const y = mix(waist + 0.07, j.neck_01.y - 0.13, b.count > 1 ? i / (b.count - 1) : 0.5);
        for (const u of b.double ? [-0.075, 0.075] : [F?.front ? 0.045 : 0])
          this.piece(new THREE.SphereGeometry(r, 14, 10).scale(1, 1, 0.55), s.at(u, this.vOfY(y), 0.002), 'btn' + b.color, () => (b.double ? metal(b.color) : plain(b.color, 0.35)));
      }
    }
    if (c.braid) this.parade(s, c.braid, waist);
    if (c.scarf) this.scarf(s, c.scarf);
  }

  private ribbed(color: string): THREE.Material {
    const m = cloth(color, 'maille', 1.4, 0.12);
    m.normalScale.setScalar(1.1);
    return m;
  }

  /** Collerette de lutin : pointes de feutre autour du cou, un grelot au bout de chacune. */
  private jaggedCollar(s: Surface, color: string): void {
    const N = 96, M = 7, T = 8, w = new Float32Array(N * M * NB);
    const pts: Anchor[] = [];
    for (let q = 0; q < M; q++) for (let i = 0; i < N; i++) {
      const tri = 1 - Math.abs((((i / N) * T) % 1) - 0.5) * 2, v = 0.975 - (q / (M - 1)) * (0.07 + 0.16 * tri);
      const a = s.at(i / N, v, 0.007 + 0.006 * (q / (M - 1)));
      pts.push(a); w.set(a.w, (q * N + i) * NB);
    }
    this.sheet(new Surface(N, M, w, (_u, _v, i, q, out) => { out.copy(pts[q * N + i].p); return 0; }), 'jag', () => cloth(color, 'velours', 0.8, 0.2));
    for (let k = 0; k < T; k++) {
      const a = s.at((k + 0.5) / T, 0.975 - 0.23, 0.018);
      this.piece(new THREE.SphereGeometry(0.0105, 12, 10), a, 'gold#f3c14b', () => metal('#f3c14b'));
    }
  }

  /** Brandebourgs dorés et épaulettes à franges. */
  private parade(s: Surface, gold: string, waist: number): void {
    const mk = { key: 'gold' + gold, make: () => metal(gold) };
    for (let i = 0; i < 5; i++) {
      const y = mix(waist + 0.075, this.j.neck_01.y - 0.13, i / 4), v = this.vOfY(y), half = mix(0.062, 0.08, i / 4);
      this.tube(Array.from({ length: 24 }, (_, k) => s.at(mix(-half, half, k / 23), v + 0.004 * Math.cos((k / 23) * TAU), 0.001)), { width: 0.0055, thick: 0.004, seg: 6 }, mk);
    }
    for (const u of [0.25, 0.75]) {
      const at = s.at(u, 0.86, 0.012);
      at.n.y = Math.max(at.n.y, 0.7); at.n.normalize();
      this.piece(new THREE.SphereGeometry(0.055, 24, 10).scale(1, 0.95, 0.28), at, mk.key, mk.make, V(0, 0, 1));
      const x = V().crossVectors(V(0, 0, 1), at.n).normalize(), y = V().crossVectors(at.n, x);
      for (let k = 0; k < 30; k++) {
        const a = (k / 30) * TAU, d = x.clone().multiplyScalar(Math.cos(a)).addScaledVector(y, Math.sin(a) * 0.95);
        if (d.x * Math.sign(at.p.x) < -0.15) continue;
        const p0 = at.p.clone().addScaledVector(d, 0.05), p1 = p0.clone().addScaledVector(d, 0.012).add(V(0, -0.035, 0));
        this.tube([p0, p0.clone().lerp(p1, 0.5).addScaledVector(d, 0.005), p1].map((p) => ({ p, n: d, w: at.w })), { width: 0.004, thick: 0.004, seg: 5, lift: 0 }, mk);
      }
    }
  }

  private scarf(s: Surface, colors: [string, string]): void {
    const stripes = (n: number) => () => cloth(colors[0], 'maille', 0.5, 0.9, { type: 'rayures', colors, count: n });
    const loop = (v: number, out: number, tilt: number) => Array.from({ length: 60 }, (_, i) => {
      const u = i / 60, a = u * TAU;
      return s.at(u, v - tilt * Math.cos(a) + 0.008 * noise(u * 9, v * 9, 9), out + 0.005 * noise(u * 7, 3, 7));
    });
    this.tube(loop(0.93, 0.02, 0.045), { width: 0.042, thick: 0.021, closed: true, seg: 14 }, { key: 'scarf', make: stripes(16) });
    this.tube(loop(0.985, 0.022, 0.025), { width: 0.034, thick: 0.02, closed: true, seg: 14 }, { key: 'scarf', make: stripes(16) });
    for (const [u, end] of [[0.045, 0.52], [0.09, 0.62]]) this.tube(
      Array.from({ length: 30 }, (_, i) => s.at(u + 0.012 * Math.sin(i / 9), mix(0.9, end, i / 29), 0.014 + 0.014 * (1 - i / 29))),
      { width: (t) => 0.034 + 0.006 * t, thick: 0.007, seg: 10 }, { key: 'scarfend', make: stripes(8) });
  }

  private glove(side: 'l' | 'r', color: string): void {
    const m = this.host.body[0], g = m.geometry, hand = MAJOR.indexOf(`hand_${side}`), low = MAJOR.indexOf(`lowerarm_${side}`);
    const map = m.skeleton.bones.map((b) => majorOf(b.name));
    const { position: P, normal: N, uv: U, skinIndex: SI, skinWeight: SW } = g.attributes;
    const idx: number[] = [], src = this.full(m).index!;
    const x0 = Math.abs(this.j[`hand_${side}`].x) - 0.06;
    const ok = (i: number) => { let b = 0; for (let k = 1; k < 4; k++) if (SW.getComponent(i, k) > SW.getComponent(i, b)) b = k; const q = map[SI.getComponent(i, b)]; return q === hand || (q === low && Math.abs(P.getX(i)) > x0); };
    for (let k = 0; k < src.count; k += 3) { const a = src.getX(k), b = src.getX(k + 1), c = src.getX(k + 2); if (ok(a) && ok(b) && ok(c)) idx.push(a, b, c); }
    const out = new THREE.BufferGeometry(), p = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) { p[i * 3] = P.getX(i) + N.getX(i) * 0.0025; p[i * 3 + 1] = P.getY(i) + N.getY(i) * 0.0025; p[i * 3 + 2] = P.getZ(i) + N.getZ(i) * 0.0025; }
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    out.setAttribute('normal', N); out.setAttribute('uv', U); out.setAttribute('skinIndex', SI); out.setAttribute('skinWeight', SW);
    out.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(P.count * 3).fill(1), 3));
    out.setIndex(idx);
    this.mesh(out, cloth(color, 'cuir', 0.8, 0.8));
  }

  private readonly originals = new Map<THREE.SkinnedMesh, THREE.BufferGeometry>();
  private full(m: THREE.SkinnedMesh): THREE.BufferGeometry { return this.originals.get(m) ?? m.geometry; }

  /** Jambe : de la taille à la cheville ; au-dessus de l'entrejambe, chaque jambe fait la moitié du bassin. */
  private leg(side: 'l' | 'r', c: Cloth & { loose?: number }, from: number, to: number, ease: number, key: string, make: (len: number) => THREE.Material): Surface {
    const T = this.j[`thigh_${side}`], K = this.j[`calf_${side}`], A = this.j[`foot_${side}`], sg = Math.sign(T.x);
    const len = from - to, n = Math.max(8, Math.round(len / 0.0135)), crotch = T.y * 0.925;
    const axis = (y: number) => { const a = smooth(T.y, K.y, y), b = smooth(K.y, A.y, y); return [mix(mix(T.x, K.x, a), A.x, b), mix(mix(T.z, K.z, a), A.z, b)]; };
    const g = this.field.unroll(['pelvis', 'spine_01', `thigh_${side}`, `calf_${side}`, `foot_${side}`], 40, n, (p, o) => {
      if (p.x * sg < -0.004) return false;
      const [cx, cz] = axis(p.y);
      o[0] = Math.atan2((p.x - cx) * sg, p.z - cz) / TAU; o[1] = (p.y - to) / len; o[2] = Math.hypot(p.x - cx, p.z - cz);
      return true;
    }, 0.15);
    // Rayons plafonnés : une jupe ou une robe ne doit pas gonfler le pantalon.
    for (let q = 0; q < n; q++) { const y = to + (q / (n - 1)) * len, cap = mix(mix(0.054, 0.072, smooth(A.y + 0.05, K.y, y)), 0.105, smooth(K.y, crotch, y)) + 0.045 * smooth(crotch - 0.02, crotch + 0.06, y); for (let i = 0; i < 40; i++) g.r[q * 40 + i] = Math.min(cap, g.r[q * 40 + i]); }
    if (this.robe) {
      // Sous une robe, la forme des jambes est inconnue : jambe type, portée par ses propres os.
      const bone = (b: Bone) => MAJOR.indexOf(b), hip = bone('pelvis'), th = bone(`thigh_${side}`), ca = bone(`calf_${side}`), fo = bone(`foot_${side}`);
      g.w.fill(0);
      for (let q = 0; q < n; q++) {
        const y = to + (q / (n - 1)) * len;
        const up = smooth(crotch - 0.02, T.y + 0.05, y), knee = smooth(K.y - 0.05, K.y + 0.05, y), low = smooth(A.y - 0.02, A.y + 0.06, y);
        for (let i = 0; i < 40; i++) {
          const o = (q * 40 + i) * NB;
          g.r[q * 40 + i] = y > crotch ? Math.min(0.076, g.r[q * 40 + i]) : mix(0.042, 0.082, smooth(A.y, crotch, y)) + 0.008 * bell(y - (K.y - 0.12), 0.09);
          g.w[o + hip] = up; g.w[o + th] = (1 - up) * knee; g.w[o + ca] = (1 - up) * (1 - knee) * low; g.w[o + fo] = (1 - up) * (1 - knee) * (1 - low);
        }
      }
    }
    drape(g, 8, 3);
    const loose = c.loose ?? 0;
    const s = new Surface(40, n, g.w, (u, v, i, q, out) => {
      const y = to + v * len, [cx, cz] = axis(y), a = u * TAU;
      const f = noise(u * 4 + y * 4, y * 26, 4) * (0.3 + 0.8 * bell(y - K.y, 0.08) + 0.9 * bell(y - to - 0.04, 0.05) + 0.6 * bell(y - crotch, 0.06)) + noise(u * 6, y * 7, 6) * 0.4;
      // Pantalon rentré sous le haut : il se resserre un peu à la taille pour ne pas dépasser de l'ourlet.
      const tuck = 1 - 0.13 * smooth(from - 0.085, from - 0.025, y) * (from > crotch ? 1 : 0);
      const r = g.r[q * 40 + i] * tuck + ease + loose * smooth(crotch + 0.05, K.y, y) + f * (loose ? 0.007 : 0.0035);
      let x = cx * sg + Math.sin(a) * r;
      if (y > crotch - 0.05) x = Math.max(x, mix(-0.02, 0.0005, smooth(crotch - 0.05, crotch, y)));
      out.set(x * sg, y, cz + Math.cos(a) * r);
      return f * 0.7;
    });
    this.sheet(s, key, () => make(len), (v) => 1 - 0.25 * bell(to + v * len - crotch, 0.05));
    return s;
  }

  /** Vrai si les vêtements d'origine cachent les jambes (robe longue) : à mi-mollet, le tissu est loin de l'os. */
  private robe = false;
  private seesRobe(): boolean {
    const K = this.j.calf_l, A = this.j.foot_l, y0 = mix(A.y, K.y, 0.35), len = (K.y - A.y) * 0.4;
    const g = this.field.unroll(['pelvis', 'thigh_l', 'calf_l', 'thigh_r', 'calf_r'], 24, 8, (p, o) => {
      if (p.x < 0) return false;
      const x = p.x - mix(A.x, K.x, 0.55), z = p.z - mix(A.z, K.z, 0.55);
      o[0] = Math.atan2(x, z) / TAU; o[1] = (p.y - y0) / len; o[2] = Math.hypot(x, z);
      return true;
    });
    return g.r.reduce((a, b) => a + b, 0) / g.r.length > 0.11;
  }

  private legs(c: Costume): void {
    const L = c.legs, S = c.shoes;
    const boot = S.type === 'baskets' ? 0 : (S.height ?? 0.3);
    for (const side of ['l', 'r'] as const) {
      const A = this.j[`foot_${side}`];
      const ankle = A.y - 0.018;
      // La ceinture du pantalon s'arrête juste sous l'ourlet du haut : rien ne dépasse à la taille.
      const crotch = this.j.thigh_l.y * 0.925;
      const waist = Math.max(crotch + 0.04, Math.min(this.j.spine_01.y + 0.02, crotch + c.top.hem + 0.075));
      this.leg(side, L, waist, boot ? Math.max(ankle, boot - 0.05) : ankle, 0.007, 'legs', (len) => cloth(L.color, L.fabric, 0.5, len, L.pattern));
      this.foot(side, c, boot);
    }
  }

  private foot(side: 'l' | 'r', c: Costume, boot: number): void {
    const S = c.shoes, A = this.j[`foot_${side}`], B = this.j[`ball_${side}`];
    const leather = { key: 'shoe', make: () => cloth(S.color, S.type === 'lutin' ? 'velours' : S.type === 'baskets' ? 'toile' : 'cuir', 0.35, 0.35) };
    const yc = 0.043, za = A.z - 0.012, zb = B.z + 0.02, R = 0.06, H = Math.PI / 2, L = zb - za + 2 * H * R, x0 = A.x;
    const sneaker = S.type === 'baskets', top = sneaker ? A.y + 0.012 : A.y + 0.045;
    const g = this.field.unroll(this.robe ? [`foot_${side}`, `ball_${side}`] : [`foot_${side}`, `ball_${side}`, `calf_${side}`], 32, 40, (p, o) => {
      if (p.y > top) return false;
      const x = p.x - x0, y = p.y - yc, h = Math.hypot(x, y);
      o[0] = Math.atan2(x, y) / TAU;
      if (p.z < za) { const e = Math.atan2(za - p.z, h); o[1] = ((H - e) * R) / L; o[2] = Math.hypot(h, p.z - za); }
      else if (p.z > zb) { const e = Math.atan2(p.z - zb, h); o[1] = (H * R + zb - za + e * R) / L; o[2] = Math.hypot(h, p.z - zb); }
      else { o[1] = (H * R + p.z - za) / L; o[2] = h; }
      return true;
    }, 0.066);
    drape(g, 16, 3);
    const s = new Surface(32, 40, g.w, (u, v, i, q, out) => {
      const d = v * L, a = u * TAU, r = g.r[q * 32 + i] + (sneaker ? 0.004 : 0.007);
      let z: number, h = r;
      if (d < H * R) { const e = H - d / R; z = za - r * Math.sin(e); h = r * Math.cos(e); }
      else if (d > L - H * R) { const e = (d - (L - H * R)) / R; z = zb + r * Math.sin(e); h = r * Math.cos(e); }
      else z = za + d - H * R;
      out.set(x0 + Math.sin(a) * h, Math.max(0.002, yc + Math.cos(a) * h), z);
      return sneaker ? 0 : noise(u * 5, z * 40, 5) * 0.35 * bell(z - B.z, 0.05);
    });
    this.sheet(s, leather.key, leather.make);
    // Semelle : contour du pied, épaissi.
    const zm = (za + zb) / 2, N = 40, rim = new Float32Array(N).fill(0.03), w = new Float32Array(N * 6 * NB);
    const V0 = V();
    for (let k = 0; k < s.p.length; k += 3) {
      V0.fromArray(s.p, k);
      if (V0.y > 0.05) continue;
      const i = ((Math.round((Math.atan2(V0.x - x0, V0.z - zm) / TAU) * N) % N) + N) % N;
      rim[i] = Math.max(rim[i], Math.hypot(V0.x - x0, V0.z - zm));
    }
    for (let k = 0; k < 2; k++) { const old = rim.slice(); for (let i = 0; i < N; i++) rim[i] = Math.max(old[i], (old[(i + 1) % N] + old[(i + N - 1) % N]) / 2); }
    const rows: [number, number][] = [[0, -0.012], [0.96, -0.012], [1.03, -0.006], [1.03, 0.014], [1.0, 0.019], [0.8, 0.02]];
    const foot = MAJOR.indexOf(`foot_${side}`), ball = MAJOR.indexOf(`ball_${side}`);
    const sole = new Surface(N, 6, w, (u, _v, i, q, out) => {
      const a = u * TAU, r = rim[i] * rows[q][0], z = zm + Math.cos(a) * r, k = smooth(B.z - 0.03, B.z + 0.02, z), o = (q * N + i) * NB;
      const heel = S.type === 'bottes' && z < A.z + 0.055 ? 0 : 0;
      w[o + ball] = k; w[o + foot] = 1 - k;
      out.set(x0 + Math.sin(a) * r, rows[q][1] + heel, z);
      return 0;
    });
    this.sheet(sole, 'sole', () => plain(S.sole, 0.75));
    if (sneaker) {
      // Lacets clairs sur le cou-de-pied.
      for (let k = 0; k < 4; k++) {
        const v = mix(0.5, 0.68, k / 3);
        this.tube(Array.from({ length: 9 }, (_, i) => s.at(mix(-0.09, 0.09, i / 8), v, 0.002)), { width: 0.004, thick: 0.0025, seg: 5 }, { key: 'sole', make: () => plain(S.sole, 0.75) });
      }
    } else {
      const shaft = this.leg(side, { color: S.color, fabric: 'cuir' }, boot, A.y - 0.035, S.fur ? 0.02 : 0.017, leather.key, leather.make);
      const loop = Array.from({ length: 40 }, (_, i) => shaft.at(i / 40, 0.95, 0.002));
      if (S.fur) this.tube(loop, { width: 0.032, thick: 0.013, closed: true, seg: 12 }, { fur: S.fur, length: 0.014 });
      else this.tube(loop, { width: 0.008, thick: 0.004, closed: true, seg: 8 }, leather);
      if (S.type === 'lutin') {
        // Pointe qui remonte en crosse, avec son grelot.
        const bw = rigid(`ball_${side}`), z0 = s.at(0, 0.93, 0).p.z;
        const path = Array.from({ length: 16 }, (_, i) => {
          const t = i / 15, a = t * 3.6, r = 0.036 * (1 - t * 0.45);
          return { p: V(x0, 0.034 + r * (1 - Math.cos(a)) + t * 0.012, z0 - 0.03 + 0.055 * Math.min(1, t * 2.4) + r * Math.sin(a)), n: V(1, 0, 0), w: bw };
        });
        this.tube(path, { width: (t) => mix(0.035, 0.007, Math.pow(t, 0.7)), thick: (t) => mix(0.04, 0.007, Math.pow(t, 0.7)), seg: 12, lift: 0 }, leather);
        this.piece(new THREE.SphereGeometry(0.014, 14, 12), { p: path[15].p.clone(), n: V(0, 0, 1), w: bw }, 'gold' + (S.bell ?? '#f3c14b'), () => metal(S.bell ?? '#f3c14b'));
      }
    }
  }

  // --- Tête -------------------------------------------------------------------------------------

  /** Le chapeau penche vers l'arrière : hauteur mesurée dans ce plan incliné. */
  private readonly tilt = 0.3;

  headgear(h: HeadGear): void {
    const y0 = this.brow + (h.type === 'renne' ? 0.055 : 0.034), hz = this.headZ, W = rigid('Head');
    const lift = (z: number) => this.tilt * (z - hz);
    const skull = this.field.unroll(['Head'], 40, 24, (p, o) => {
      const y = p.y - lift(p.z) - y0;
      o[0] = Math.atan2(p.x, p.z - hz) / TAU; o[1] = (y + 0.03) / 0.16; o[2] = Math.hypot(p.x, p.z - hz);
      return true;
    }, 0.118);
    drape(skull, 10, 2);
    const H = Math.min(0.13, Math.max(0.06, this.crown - y0 + 0.01));
    const rad = (u: number, y: number) => {
      const q = Math.min(23, Math.max(0, ((y + 0.03) / 0.16) * 23)), a = Math.floor(q), b = Math.min(23, a + 1), x = (((u % 1) + 1) % 1) * 40, i = Math.floor(x) % 40, k = (i + 1) % 40, f = x - Math.floor(x);
      return mix(mix(skull.r[a * 40 + i], skull.r[a * 40 + k], f), mix(skull.r[b * 40 + i], skull.r[b * 40 + k], f), q - a);
    };
    const put = (x: number, y: number, z: number) => V(x, y0 + y + lift(z), z);
    const ring = (y: number, out: number, n = 48): Anchor[] => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * TAU, r = rad(i / n, y) + out;
      return { p: put(Math.sin(a) * r, y, hz + Math.cos(a) * r), n: V(Math.sin(a), 0, Math.cos(a)), w: W };
    });
    if (h.type !== 'renne') {
      // Cheveux : on ne garde que ce qui dépasse naturellement sous le bord.
      for (const m of this.host.hair) {
        const P = this.rest(m);
        this.trim(m, (_g, a, b, c) => [a, b, c].every((i) => P.getY(i) - lift(P.getZ(i)) < y0 + 0.006));
      }
      this.hide(this.host.hairExtras);
      // Le dessus du crâne n'est plus dessiné : il ne peut pas percer le chapeau.
      for (const m of this.host.head.length ? this.host.head : this.host.body) {
        const P = this.rest(m);
        this.trim(m, (_g, a, b, c) => [a, b, c].some((i) => P.getY(i) - lift(P.getZ(i)) < y0 + 0.022));
      }
    }
    const sheetOf = (n: number, m: number, key: string, mat: () => THREE.Material, at: (u: number, v: number, out: THREE.Vector3) => number) =>
      this.sheet(new Surface(n, m, rigidGrid('Head', n * m), (u, v, _i, _q, out) => at(u, v, out)), key, mat);

    if (h.type === 'noel' || h.type === 'lutin') {
      const elf = h.type === 'lutin';
      // Bas ajusté au crâne, puis cône mou qui retombe sur le côté (Père Noël) ou se dresse en virgule (lutin).
      const curve = new THREE.CatmullRomCurve3(elf
        ? [V(0, H * 0.75, 0), V(0, H + 0.05, -0.012), V(0.004, H + 0.13, -0.035), V(0.02, H + 0.2, -0.075), V(0.05, H + 0.235, -0.13), V(0.08, H + 0.215, -0.175)]
        : [V(0, H * 0.75, 0), V(-0.012, H + 0.02, -0.012), V(-0.05, H + 0.055, -0.04), V(-0.105, H + 0.03, -0.062), V(-0.14, H - 0.045, -0.066), V(-0.146, H - 0.115, -0.055)]);
      const low = 12, high = 34, n = 44, m = low + high;
      const c = V(), t = V(), x = V(), z = V();
      sheetOf(n, m, 'hat', () => cloth(h.color, 'velours', 0.6, 0.45), (u, v, out) => {
        const q = Math.round(v * (m - 1)), a = u * TAU;
        const f = noise(u * 5, v * 11, 5) + noise(u * 9, v * 6, 9) * 0.5;
        if (q < low) {
          const y = (q / low) * H * 0.75;
          const r = Math.max(rad(u, y), 0.074) + 0.009 + f * 0.002;
          out.copy(put(Math.sin(a) * r, y, hz + Math.cos(a) * r));
          return f * 0.4;
        }
        const k = (q - low) / (high - 1);
        curve.getPoint(k, c); curve.getTangent(k, t);
        x.set(1, 0, 0).addScaledVector(t, -t.x);
        if (x.lengthSq() < 0.05) x.set(0, -1, 0).addScaledVector(t, t.y);
        // Repère qui tourne avec la courbe sans se vriller.
        z.crossVectors(x.normalize(), t).normalize();
        const start = Math.max(rad(u, H * 0.75), 0.074) + 0.009, tip = elf ? 0.006 : 0.014;
        const r = mix(mix(start, start * 0.86, smooth(0, 0.18, k)), tip, Math.pow(smooth(0.04, 1, k), 0.72)) + f * 0.005 * (1 - k * 0.6);
        out.copy(c).addScaledVector(x, Math.sin(a) * r).addScaledVector(z, Math.cos(a) * r);
        out.copy(put(out.x, out.y, out.z + hz));
        return f * 0.6;
      });
      curve.getPoint(1, c);
      const end = put(c.x, c.y, c.z + hz);
      if (elf) {
        this.piece(new THREE.SphereGeometry(0.017, 16, 12), { p: end, n: V(0, 0, 1), w: W }, 'gold' + h.bell, () => metal(h.bell));
        // Revers à pointes.
        const T = 9;
        sheetOf(90, 6, 'hattrim', () => cloth(h.trim, 'velours', 0.6, 0.1), (u, v, out) => {
          const tri = 1 - Math.abs(((u * T) % 1) - 0.5) * 2, y = -0.012 + v * (0.03 + 0.04 * tri), a = u * TAU, r = Math.max(rad(u, Math.max(0, y)), 0.074) + 0.013 + 0.004 * v;
          out.copy(put(Math.sin(a) * r, y, hz + Math.cos(a) * r));
          return 0;
        });
        if (h.ears) for (const sg of [-1, 1]) {
          const a = (sg * 88 * Math.PI) / 180, r = rad(sg * 0.245, -0.03) + 0.002, base = V(Math.sin(a) * r, this.brow - 0.03, hz - 0.012);
          const dir = V(sg * 0.8, 0.5, -0.42).normalize();
          const ear = Array.from({ length: 14 }, (_, i) => { const t = i / 13; return { p: base.clone().addScaledVector(dir, t * 0.085).add(V(0, t * t * 0.02, 0)), n: V(sg * 0.35, 0.1, 1).normalize(), w: W }; });
          const wd = (t: number) => 0.03 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.22 + 0.78 * t)), 0.8) + 0.0015;
          this.tube(ear, { width: wd, thick: (t) => 0.011 * (1 - 0.7 * t), seg: 12, lift: 0 }, { key: 'ear', make: () => plain(this.skinTone(), 0.6) });
          this.tube(ear.slice(1, 12).map((q) => ({ ...q, p: q.p.clone().addScaledVector(q.n, 0.0065) })), { width: (t) => wd(0.08 + t * 0.8) * 0.55, thick: 0.004, seg: 10, lift: 0 }, { key: 'earin', make: () => plain('#c9675e', 0.7) });
        }
      } else {
        this.furBall(end, 0.027, W, h.pompon, 0.02);
        this.tube(ring(0.006, 0.006), { width: 0.029, thick: 0.017, closed: true, seg: 14 }, { fur: h.trim, length: 0.016 });
      }
    } else if (h.type === 'pompon') {
      const top = H + 0.032;
      sheetOf(48, 26, 'hat', () => cloth(h.color, 'maille', 0.6, 0.25, { type: 'rayures', colors: [h.color, h.stripe], count: 7 }), (u, v, out) => {
        const e = v * Math.PI / 2, a = u * TAU, y = Math.sin(e) * top;
        const r = (Math.max(rad(u, Math.min(y, H * 0.5)), 0.076) + 0.012) * Math.pow(Math.cos(e), 0.62) + 0.001;
        const rib = Math.cos(u * TAU * 24) * 0.0012;
        out.copy(put(Math.sin(a) * (r + rib), y, hz + Math.cos(a) * (r + rib)));
        return Math.cos(u * TAU * 24) * 0.4;
      });
      this.tube(ring(0.012, 0.012), { width: 0.027, thick: 0.01, closed: true, seg: 10 }, { key: 'hatrib', make: () => this.ribbed(h.stripe) });
      this.furBall(put(0, top + 0.022, hz - 0.004), 0.026, W, h.pompon, 0.022);
    } else if (h.type === 'hautdeforme' || h.type === 'shako') {
      const sh = h.type === 'shako', tall = sh ? 0.175 : 0.15;
      const mat = () => cloth(h.color, sh ? 'velours' : 'satin', 0.6, 0.3);
      sheetOf(48, 18, 'hat', mat, (u, v, out) => {
        const a = u * TAU, k = Math.min(1, v / 0.85), y = k * tall, base = Math.max(rad(u, 0.01), 0.078) + 0.007;
        const r = mix(base, sh ? 0.104 : 0.108, smooth(0.1, 1, k)) * (v > 0.85 ? 1 - (v - 0.85) / 0.15 : 1) + 0.0005;
        out.copy(put(Math.sin(a) * r, y, hz + Math.cos(a) * r));
        return 0;
      });
      if (sh) {
        const gold = { key: 'gold' + h.braid, make: () => metal(h.braid) };
        // Visière vernie.
        const P: Anchor[] = [];
        for (let i = 0; i <= 20; i++) { const a = mix(-1.15, 1.15, i / 20), r = rad(a / TAU, 0) + 0.012; P.push({ p: put(Math.sin(a) * r, -0.004, hz + Math.cos(a) * r), n: V(0, 1, 0), w: W }); }
        this.sheet(new Surface(21, 6, rigidGrid('Head', 126), (_u, v, i, _q, out) => {
          const a = mix(-1.15, 1.15, i / 20), d = v * 0.05 * Math.cos(a * 1.25);
          out.copy(P[i].p).add(V(Math.sin(a) * d * 0.8, -v * v * 0.02, Math.cos(a) * d));
          return 0;
        }, true), 'visor', () => plain('#0d0d12', 0.18));
        const cyl = (y: number) => Array.from({ length: 48 }, (_, i): Anchor => { const a = (i / 48) * TAU, r = mix(rad(i / 48, 0.01) + 0.007, 0.104, smooth(0.1, 1, y / tall)); return { p: put(Math.sin(a) * r, y, hz + Math.cos(a) * r), n: V(Math.sin(a), 0, Math.cos(a)), w: W }; });
        this.tube(cyl(0.012), { width: 0.011, thick: 0.004, closed: true, seg: 8 }, gold);
        this.tube(cyl(tall - 0.012), { width: 0.009, thick: 0.004, closed: true, seg: 8 }, gold);
        // Cordon en V, cocarde étoilée et plumet.
        const front = cyl(0.13).filter((_, i) => i <= 11 || i >= 37).sort((a, b) => a.p.x - b.p.x);
        this.tube(front.map((q, i, l) => { const t = i / (l.length - 1); return { ...q, p: q.p.clone().add(V(0, -0.045 * Math.sin(t * Math.PI), 0.004)) }; }), { width: 0.004, thick: 0.004, seg: 6 }, gold);
        const star = new THREE.Shape();
        for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU, r = i % 2 ? 0.013 : 0.026; if (i) star.lineTo(Math.sin(a) * r, Math.cos(a) * r); else star.moveTo(0, r); }
        const at: Anchor = { p: put(0, 0.1, hz + 0.102), n: V(0, -0.1, 1).normalize(), w: W };
        this.piece(new THREE.ExtrudeGeometry(star, { depth: 0.005, bevelSize: 0.002, bevelThickness: 0.002, bevelSegments: 1 }), at, gold.key, gold.make);
        for (let i = 0; i < 6; i++) this.furBall(put(0, tall + 0.012 + i * 0.019, hz + 0.09 - i * 0.002), 0.013 + 0.005 * Math.sin((i / 5) * Math.PI), W, h.plume, 0.013);
      } else {
        const base = ring(0, 0.004, 48);
        this.sheet(new Surface(48, 8, rigidGrid('Head', 48 * 8), (u, v, i, _q, out) => {
          const a = u * TAU, d = v * 0.055;
          out.copy(base[i].p).add(V(Math.sin(a) * d, 0.012 * v * v * Math.abs(Math.sin(a)) * 1.6, Math.cos(a) * d));
          return 0;
        }), 'hat', mat);
        this.tube(Array.from({ length: 48 }, (_, i): Anchor => { const a = (i / 48) * TAU, r = Math.max(rad(i / 48, 0.01), 0.078) + 0.0085; return { p: put(Math.sin(a) * r, 0.021, hz + Math.cos(a) * r), n: V(Math.sin(a), 0, Math.cos(a)), w: W }; }),
          { width: 0.02, thick: 0.003, closed: true, seg: 8, square: true }, { key: 'band', make: () => cloth(h.band, 'satin', 0.6, 0.05) });
        if (h.holly) this.holly(put(0.05, 0.026, hz + 0.093), V(0.45, 0.1, 1).normalize(), W);
      }
    } else if (h.type === 'renne') {
      const band = Array.from({ length: 30 }, (_, i): Anchor => { const a = mix(-1.75, 1.75, i / 29); const r = 0.004, y = this.crown + 0.004; const x = Math.sin(a), k = Math.cos(a); const side = rad(0.25, 0.02) + r; return { p: V(x * side, mix(this.brow - 0.0, y, Math.max(0, k)), hz - 0.004), n: V(x, k, 0).normalize(), w: W }; });
      this.tube(band, { width: 0.009, thick: 0.004, seg: 8 }, { key: 'antlerband', make: () => cloth('#5b3420', 'velours', 0.4, 0.05) });
      const wood = { key: 'antler', make: () => cloth(h.antlers, 'velours', 0.2, 0.4) };
      for (const sg of [-1, 1]) {
        const b = V(sg * 0.045, this.crown - 0.004, hz - 0.004);
        const limb = (pts: THREE.Vector3[], r: number) => this.tube(new THREE.CatmullRomCurve3(pts).getPoints(14).map((p) => ({ p, n: V(0, 0, 1), w: W })), { width: (t) => r * (1 - 0.45 * t), thick: (t) => r * (1 - 0.45 * t), seg: 10, lift: 0 }, wood);
        const o = (x: number, y: number, z = 0) => b.clone().add(V(sg * x, y, z));
        limb([o(0, -0.006), o(0.02, 0.05), o(0.062, 0.09), o(0.075, 0.15), o(0.06, 0.2)], 0.0125);
        limb([o(0.03, 0.062), o(0.075, 0.075), o(0.115, 0.115)], 0.0095);
        limb([o(0.07, 0.115), o(0.1, 0.14), o(0.118, 0.18)], 0.0085);
        limb([o(0.012, 0.03), o(-0.004, 0.06, 0.02), o(-0.006, 0.09, 0.035)], 0.008);
      }
      if (h.nose) {
        const n = this.field.face.get('MNose') ?? V(0, this.lip.y + 0.036, this.lip.z + 0.012);
        this.piece(new THREE.SphereGeometry(0.0185, 20, 16), { p: n.clone().add(V(0, 0.001, 0.0125)), n: V(0, 0, 1), w: W }, 'nose', () => { const m = plain(h.nose!, 0.25); m.emissive.set(h.nose!).multiplyScalar(0.25); return m; });
      }
    }
  }

  private holly(p: THREE.Vector3, n: THREE.Vector3, w: Float32Array): void {
    for (const r of [-0.5, 2.2]) {
      const leaf = new THREE.Shape();
      leaf.moveTo(0, 0);
      for (const [x, y] of [[0.01, 0.009], [0.018, 0.006], [0.026, 0.012], [0.034, 0.007], [0.048, 0], [0.034, -0.007], [0.026, -0.012], [0.018, -0.006], [0.01, -0.009]]) leaf.lineTo(x, y);
      this.piece(new THREE.ExtrudeGeometry(leaf, { depth: 0.002, bevelEnabled: false }).rotateZ(r), { p, n, w }, 'holly', () => plain('#1f7a4a', 0.4));
    }
    for (const [x, y] of [[-0.006, 0], [0.007, 0.003], [0, -0.009]]) this.piece(new THREE.SphereGeometry(0.0075, 12, 10).translate(x, y, 0.006), { p, n, w }, 'berry', () => plain('#d4202f', 0.25));
  }

  private skinTone(): string {
    // Teinte moyenne du visage, lue dans la texture (joue) ; à défaut, couleur de peau médiane.
    return this.tone ?? '#c98f6d';
  }
  tone: string | null = null;

  beard(color: string): void {
    const L = this.lip, W = rigid('Head'), hz = L.z - 0.105, chin = L.y - 0.052;
    const nu = 48, nv = 34, span = 1.72;
    const jaw = this.field.unroll(['Head', 'neck_01'], 72, 30, (p, o) => {
      o[0] = Math.atan2(p.x, p.z - hz) / TAU; o[1] = (p.y - chin) / 0.14; o[2] = Math.hypot(p.x, p.z - hz);
      return p.y > chin;
    }, 0.13);
    drape(jaw, 4, 2);
    const rad = (a: number, y: number) => { const q = Math.round(Math.min(1, Math.max(0, (y - chin) / 0.14)) * 29), i = ((Math.round((a / TAU) * 72) % 72) + 72) % 72; return jaw.r[q * 72 + i]; };
    const topY = (a: number) => { const k = Math.abs(a); return L.y - 0.013 + 0.022 * smooth(0.22, 0.42, k) + 0.02 * smooth(0.45, 0.95, k) + 0.042 * smooth(0.95, 1.55, k); };
    const s = new Surface(nu, nv, rigidGrid('Head', nu * nv), (u, v, _i, _q, out) => {
      const a = (u * 2 - 1) * span, k = Math.abs(a);
      const y1 = topY(a), wave = noise(u * 11, 5, 11) * 0.014 + noise(u * 23, 9, 23) * 0.006;
      const y2 = chin - 0.165 * Math.pow(Math.max(0, Math.cos(Math.min(1.5, k * 1.02))), 0.8) + 0.012 * smooth(0.9, 1.6, k) + wave * (1 - smooth(1.1, 1.6, k));
      const y = mix(y1, y2, v), body = Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.5);
      const lock = noise(u * 13 + v * 1.2, v * 3.2, 13);
      let r = rad(a, y) + 0.002 + body * mix(0.03, 0.012, smooth(0.7, 1.6, k)) + lock * 0.0065 * body;
      // Sous le menton, la barbe avance un peu puis se resserre vers la pointe.
      const b = Math.max(0, chin - y);
      r += 0.012 * bell(b - 0.035, 0.035) - 2.6 * b * b * (1 + k * 0.9) - 0.12 * b * smooth(0.5, 1.4, k);
      const wide = 1 - 0.35 * smooth(0.02, 0.13, b);
      out.set(Math.sin(a) * r * wide, y, hz + Math.cos(a) * r);
      return lock;
    }, true);
    this.furSheet(s, color, 0.02, 14, 0.9);
    // Moustache : deux mèches en virgule depuis le dessous du nez.
    for (const sg of [-1, 1]) {
      const pts = Array.from({ length: 14 }, (_, i) => {
        const t = i / 13, a = sg * mix(0.02, 0.62, t), y = L.y + 0.009 - 0.004 * Math.sin(t * Math.PI) - 0.034 * t * t;
        const r = rad(a, y) + 0.006;
        return { p: V(Math.sin(a) * r, y, hz + Math.cos(a) * r), n: V(Math.sin(a), 0.15, Math.cos(a)).normalize(), w: W };
      });
      this.tube(pts, { width: (t) => 0.004 + 0.0125 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.2)), thick: (t) => 0.004 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 0.8 + 0.18)), seg: 10 }, { fur: color, length: 0.011 });
    }
    // Sourcils touffus de la même couleur.
    const brow = this.field.face.get('LInnerEyebrow'), outer = this.field.face.get('LOuterEyebrow');
    if (brow && outer) for (const sg of [-1, 1]) this.tube(Array.from({ length: 7 }, (_, i) => {
      const t = i / 6, p = V(mix(brow.x - 0.008, outer.x + 0.002, t) * sg, mix(brow.y, outer.y, t) + 0.004 * Math.sin(t * Math.PI) - 0.002, mix(brow.z, outer.z, t) - 0.001);
      return { p, n: V(sg * 0.3 * t, 0, 1).normalize(), w: W };
    }), { width: 0.0035, thick: 0.002, seg: 6 }, { fur: color, length: 0.004 });
  }

  /** Surface couverte de longs poils (barbe). */
  private furSheet(s: Surface, color: string, length: number, layers: number, droop: number): void {
    const { nu, nv } = s, pos = [...s.p], nor = [...s.n], fu: number[] = [], idx: number[] = [];
    for (let q = 0; q < nv; q++) for (let i = 0; i < nu; i++) fu.push((i / (nu - 1)) * 6.5, (q / (nv - 1)) * 1.25);
    for (let q = 0; q < nv - 1; q++) for (let i = 0; i < nu - 1; i++) { const a = q * nu + i; idx.push(a, a + nu, a + 1, a + 1, a + nu, a + nu + 1); }
    this.hairy(pos, nor, fu, s.w, idx, color, (i) => length * (0.25 + 0.75 * smooth(0, 0.25, Math.floor(i / nu) / (nv - 1))), layers, true, droop);
  }

  // --- Dos --------------------------------------------------------------------------------------

  back(b: BackGear): void {
    const W = rigid('spine_03'), J = this.j;
    // Dos le plus reculé (corps ou vêtement).
    let z = J.spine_03.z - 0.12;
    if (this.torso) for (let v = 0.55; v < 0.85; v += 0.05) z = Math.min(z, this.torso.at(0.5, v).p.z);
    const y = J.spine_03.y;
    if (b.type === 'hotte') {
      const c = V(0, y - 0.06, z - 0.125);
      const s = new Surface(40, 26, rigidGrid('spine_03', 40 * 26), (u, v, _i, _q, out) => {
        const a = u * TAU, h = v * 0.44 - 0.2;
        const body = Math.pow(Math.sin(Math.min(1, v * 0.86 + 0.06) * Math.PI), 0.62), f = noise(u * 9, v * 5, 9);
        const r = 0.165 * body * (1 - 0.32 * smooth(0.55, 0.86, v)) + 0.05 * smooth(0.86, 1, v) + f * 0.008;
        out.set(c.x + Math.sin(a) * r, c.y + h, c.z + Math.cos(a) * r * 0.78);
        return f;
      });
      this.sheet(s, 'sack', () => cloth(b.color, 'toile', 1, 0.5));
      this.tube(Array.from({ length: 40 }, (_, i) => s.at(i / 40, 0.86, 0.002)), { width: 0.008, thick: 0.007, closed: true, seg: 8 }, { key: 'rope', make: () => cloth('#d9b26a', 'maille', 1, 0.05) });
      // Cadeaux et sucre d'orge qui dépassent.
      const gifts: [number, number, number, number, string, string, number][] = [[-0.05, 0.25, 0.02, 0.085, '#c9263a', '#ffd36e', 0.3], [0.05, 0.265, -0.01, 0.075, '#1f7a5c', '#fff1d6', -0.4], [0.0, 0.3, -0.04, 0.06, '#3b3f9c', '#ff9ec4', 0.7]];
      for (const [x, h, dz, size, paper, bow, r] of gifts) {
        const at: Anchor = { p: c.clone().add(V(x, h, dz)), n: V(Math.sin(r), 0.12, Math.cos(r)).normalize(), w: W };
        this.piece(new THREE.BoxGeometry(size, size, size), at, 'gift' + paper, () => plain(paper, 0.45));
        for (const [w, hh, d] of [[size * 1.03, size * 0.18, size * 1.03], [size * 0.18, size * 1.03, size * 1.03]]) this.piece(new THREE.BoxGeometry(w, hh, d), at, 'bow' + bow, () => plain(bow, 0.35));
        for (const q of [-1, 1]) this.piece(new THREE.TorusGeometry(size * 0.17, size * 0.05, 6, 14).scale(1, 0.6, 1).rotateZ(q * 0.4).translate(q * size * 0.17, size * 0.58, 0), at, 'bow' + bow, () => plain(bow, 0.35));
      }
      this.straps('#6b4326');
    } else {
      const pts = [V(0.2, y - 0.36, 0), V(0.1, y - 0.16, 0), V(-0.03, y + 0.09, 0), V(-0.1, y + 0.23, 0), V(-0.18, y + 0.3, 0), V(-0.265, y + 0.265, 0), V(-0.27, y + 0.17, 0)];
      const path = new THREE.CatmullRomCurve3(pts.map((p) => p.setZ(z - 0.042))).getPoints(60).map((p): Anchor => ({ p, n: V(0, 0, -1), w: W }));
      this.tube(path, { width: 0.029, thick: 0.029, seg: 18, lift: 0, twist: 2 / 22 }, { key: 'candy', make: () => { const m = cloth(b.colors[0], 'satin', 0.2, 1, { type: 'rayures', colors: b.colors, count: 22 }); m.map!.wrapT = THREE.RepeatWrapping; m.roughness = 0.2; m.clearcoat = 0.8; m.normalScale.setScalar(0.05); return m; } });
      const at: Anchor = { p: path[31].p.clone().add(V(0, 0, -0.03)), n: V(0, 0, -1), w: W };
      for (const q of [-1, 1]) {
        this.piece(new THREE.TorusGeometry(0.032, 0.011, 8, 20).scale(1.35, 0.8, 1).rotateZ(q * 0.35).translate(q * 0.045, 0.008, 0.004), at, 'bow', () => cloth(b.bow, 'satin', 0.2, 0.2));
        this.piece(new THREE.BoxGeometry(0.02, 0.09, 0.006).rotateZ(q * 0.35).translate(q * 0.022, -0.045, 0.002), at, 'bow', () => cloth(b.bow, 'satin', 0.2, 0.2));
      }
      this.piece(new THREE.SphereGeometry(0.017, 14, 10), at, 'bow', () => cloth(b.bow, 'satin', 0.2, 0.2));
      this.straps('#2a2530');
    }
  }

  /** Bretelles sur les épaules, seulement par-dessus une tenue de la boutique (la surface est connue). */
  private straps(color: string): void {
    if (!this.torso) return;
    for (const u of [0.1, 0.9]) {
      const path: Anchor[] = [];
      for (let i = 0; i <= 26; i++) { const t = i / 26; path.push(this.torso.at(u, mix(this.vOfY(this.j.spine_02.y), 0.88, t), 0.004)); }
      for (let i = 1; i <= 10; i++) path.push(this.torso.at(u < 0.5 ? mix(0.1, 0.42, i / 10) : mix(0.9, 0.58, i / 10), mix(0.88, 0.84, i / 10) + 0.05 * Math.sin((i / 10) * Math.PI), 0.004));
      this.tube(path, { width: 0.017, thick: 0.004, seg: 8, square: true }, { key: 'strap', make: () => cloth(color, 'cuir', 0.1, 0.8) });
    }
  }

  // --- Ensemble ---------------------------------------------------------------------------------

  private readonly made: THREE.SkinnedMesh[] = [];
  private mesh(g: THREE.BufferGeometry, mat: THREE.Material, shadow = true): void {
    const base = this.host.body[0], m = new THREE.SkinnedMesh(g, mat);
    m.bind(base.skeleton, base.bindMatrix);
    m.frustumCulled = false;
    m.castShadow = shadow;
    this.made.push(m);
    this.group.add(m);
  }

  dress(wear: Wear): Dressed {
    const { host } = this, c = wear.costume;
    if (c) {
      const keep = new Set<number>([5, 4]);
      if (!c.gloves) for (const s of ['hand_l', 'hand_r'] as Bone[]) keep.add(MAJOR.indexOf(s));
      // Un voile fait partie du corps d'origine : sans chapeau, il reste en place (le crâne n'est pas modelé dessous).
      const hat = wear.head ?? c.head;
      if (host.head.length) { keep.delete(4); if (hat && hat.type !== 'renne') keep.delete(5); }
      this.robe = this.seesRobe();
      const wrist = Math.abs(this.j.hand_l.x) + (this.robe ? 0.022 : 0.004), hands = [MAJOR.indexOf('hand_l'), MAJOR.indexOf('hand_r')];
      for (const m of host.body) {
        const P = m.geometry.attributes.position;
        this.originals.set(m, m.geometry);
        // Les poignets d'origine (montre, manchette) disparaissent sous la nouvelle manche.
        this.trim(m, (g, a, b, d) => keep.has(g) && (!hands.includes(g) || Math.min(Math.abs(P.getX(a)), Math.abs(P.getX(b)), Math.abs(P.getX(d))) > wrist));
      }
      // Un voile qui descend le long des bras traverserait les manches : on n'en garde que le haut.
      for (const m of [...host.head, ...host.hair]) {
        const P = this.rest(m);
        this.trim(m, (g, a, b, d) => !/^(upperarm|lowerarm|hand)/.test(MAJOR[g]) && Math.max(Math.abs(P.getX(a)), Math.abs(P.getX(b)), Math.abs(P.getX(d))) < 0.19);
      }
      this.hide(host.extras);
      this.top(c);
      this.legs(c);
      if (c.beard) this.beard(c.beard);
    }
    const head = wear.head ?? c?.head;
    if (head) this.headgear(head);
    if (wear.back) this.back(wear.back);
    for (const [key, b] of this.batches) this.mesh(mergeGeometries(b.geos)!, b.mat, !key.startsWith('fur'));
    host.body[0].parent!.add(this.group);
    return {
      remove: () => {
        this.group.removeFromParent();
        for (const m of this.made) {
          m.geometry.dispose();
          const mat = m.material as THREE.MeshStandardMaterial;
          mat.normalMap?.dispose();
          mat.dispose();
        }
        for (const r of this.restore.reverse()) r();
      },
    };
  }
}

/** Habille le personnage ; `remove()` lui rend ses vêtements d'origine. */
export function dress(host: Host, wear: Wear, light = false, skin?: string): Dressed {
  const t = new Tailor(host, light);
  if (skin) t.tone = skin;
  return t.dress(wear);
}
