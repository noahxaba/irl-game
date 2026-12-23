import * as THREE from 'three';
import type { Fabric, Pattern } from './types';

/** Matières des tenues : toutes les images (trame, mailles, poils, motifs) sont dessinées ici, rien à télécharger. */

const cache = new Map<string, THREE.Texture>();
function once(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Bruit doux qui se répète tous les `period` pas. */
export function noise(x: number, y: number, period: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const m = (a: number) => ((a % period) + period) % period;
  const h = (i: number, j: number) => hash(m(xi + i), j + yi) * 2 - 1;
  return (h(0, 0) * (1 - sx) + h(1, 0) * sx) * (1 - sy) + (h(0, 1) * (1 - sx) + h(1, 1) * sx) * sy;
}

function pixels(size: number, fn: (x: number, y: number) => [number, number, number]): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x, y);
    d.set([c[0], c[1], c[2], 255], (y * size + x) * 4);
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Relief (hauteurs 0..1 répétables) transformé en carte de normales. */
function normalFrom(size: number, strength: number, height: (x: number, y: number) => number): THREE.Texture {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) h[y * size + x] = height(x / size, y / size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  return pixels(size, (x, y) => {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength;
    const l = Math.hypot(dx, dy, 1);
    return [(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255];
  });
}

/** Densité (répétitions par mètre), force du relief, rugosité et reflet de velours de chaque tissu. */
const FABRICS: Record<Fabric, { tile: number; scale: number; rough: number; sheen: number; height: (x: number, y: number) => number; strength: number }> = {
  velours: { tile: 9, scale: 0.2, rough: 0.95, sheen: 0.45, strength: 2.2,
    height: (x, y) => noise(x * 48, y * 48, 48) * 0.3 + noise(x * 9, y * 9 % 9, 9) * 0.55 * Math.sin(y * Math.PI) + hash(x * 128, y * 128) * 0.25 },
  toile: { tile: 14, scale: 0.7, rough: 0.85, sheen: 0.15, strength: 1.6,
    height: (x, y) => { const a = Math.sin(x * Math.PI * 64), b = Math.sin(y * Math.PI * 64); return (a * b > 0 ? Math.abs(a) : Math.abs(b)) * 0.6 + hash(x * 128, y * 128) * 0.2; } },
  jean: { tile: 12, scale: 0.8, rough: 0.9, sheen: 0, strength: 1.7,
    height: (x, y) => Math.abs(Math.sin((x + y) * Math.PI * 40)) * 0.6 + hash(x * 128, y * 128) * 0.35 },
  maille: { tile: 16, scale: 0.9, rough: 0.95, sheen: 0.35, strength: 2.6,
    height: (x, y) => {
      // Point jersey : colonnes de « V ».
      const c = x * 8, f = c - Math.floor(c), s = Math.abs(f - 0.5) * 2;
      const v = y * 10 + s * 0.55, g = v - Math.floor(v);
      return Math.sin(g * Math.PI) * 0.75 * Math.sin(Math.min(1, s * 1.35 + 0.12) * Math.PI);
    } },
  satin: { tile: 8, scale: 0.25, rough: 0.42, sheen: 0.3, strength: 1,
    height: (x, y) => noise(x * 6, y * 24, 6) * 0.3 },
  cuir: { tile: 12, scale: 0.13, rough: 0.42, sheen: 0, strength: 2.4,
    height: (x, y) => Math.abs(noise(x * 22, y * 22, 22)) + hash(x * 128, y * 128) * 0.08 },
  matelasse: { tile: 5, scale: 0.35, rough: 0.7, sheen: 0.4, strength: 2,
    height: (x, y) => noise(x * 14, y * 14, 14) * 0.5 + hash(x * 128, y * 128) * 0.15 },
};

function repeat(t: THREE.Texture, u: number, v: number): THREE.Texture {
  const c = t.clone();
  c.repeat.set(Math.max(1, Math.round(u)), Math.max(1, v));
  c.needsUpdate = true;
  return c;
}

/** Motif de couleur dessiné sur tout le vêtement (tour × longueur). */
function patternMap(p: Pattern): THREE.Texture {
  return once(JSON.stringify(p), () => {
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    if (p.type === 'rayures') {
      c.width = 4; c.height = 512;
      const h = c.height / p.count;
      for (let i = 0; i < p.count; i++) { g.fillStyle = p.colors[i % 2]; g.fillRect(0, i * h, 4, h + 1); }
    } else jacquard(c, g, p.colors);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (p.type === 'jacquard') t.magFilter = THREE.LinearFilter;
    return t;
  });
}

/** Pull de Noël : frises tricotées (rennes, sapins, flocons), une maille = une case. */
function jacquard(c: HTMLCanvasElement, g: CanvasRenderingContext2D, [base, a, b, d]: string[]): void {
  const W = 128, H = 80, S = 8;
  c.width = W * S; c.height = H * S;
  g.fillStyle = base;
  g.fillRect(0, 0, c.width, c.height);
  const dot = (x: number, y: number, col: string) => {
    g.fillStyle = col;
    // Maille en « V » : deux petites jambes penchées.
    const X = (((x % W) + W) % W) * S, Y = y * S;
    g.beginPath(); g.moveTo(X, Y); g.lineTo(X + S / 2, Y + S * 0.45); g.lineTo(X + S / 2, Y + S * 1.35); g.lineTo(X, Y + S * 0.9); g.fill();
    g.beginPath(); g.moveTo(X + S, Y); g.lineTo(X + S / 2, Y + S * 0.45); g.lineTo(X + S / 2, Y + S * 1.35); g.lineTo(X + S, Y + S * 0.9); g.fill();
  };
  const stamp = (art: string[], x0: number, y0: number, col: Record<string, string>) =>
    art.forEach((row, y) => [...row].forEach((ch, x) => { if (col[ch]) dot(x0 + x, y0 + y, col[ch]); }));
  const deer = ['x.x....x.x', '.xx.x..xx.', '..xxx.xx..', '...xxxx...', '...xxo....', '....xxx...', '....xxxxxx', '....xxxxxx', '....xxxxxx', '....x.x..x', '....x.x..x'].map((r) => r.replace('o', 'n'));
  const fir = ['....x....', '...xxx...', '..xxxxx..', '...xxx...', '..xoxxx..', '.xxxxxxx.', '..xxxox..', '.xoxxxxx.', 'xxxxxxxxx', '....t....', '....t....'];
  const flake = ['x..x..x', '.x.x.x.', '..xxx..', 'xxxxxxx', '..xxx..', '.x.x.x.', 'x..x..x'];
  const zig = (y: number, col: string, amp = 3) => { for (let x = 0; x < W; x++) { const k = x % (amp * 2); dot(x, y + (k < amp ? k : amp * 2 - k), col); } };
  const line = (y: number, col: string, step = 1) => { for (let x = 0; x < W; x += step) dot(x, y, col); };
  // De haut (épaules) en bas (taille).
  for (let y = 0; y < 14; y += 4) for (let x = (y / 4) % 2 * 4; x < W; x += 8) dot(x, y + 1, a);
  line(15, b); zig(17, a); line(22, b);
  for (let x = 0; x < W; x += 16) stamp(flake, x + 4, 25, { x: a });
  line(34, b); line(35, b, 2); 
  for (let x = 0; x < W; x += 32) {
    stamp(deer, x + 3, 38, { x: a, n: d });
    stamp(fir, x + 18, 38, { x: b, o: d, t: a });
  }
  line(51, b, 2); line(52, b); zig(55, a); line(60, b);
  for (let y = 63; y < H; y += 4) for (let x = ((y - 63) / 4) % 2 * 4; x < W; x += 8) dot(x, y, a);
}

/** Tissu d'une pièce ; `u` et `v` = dimensions réelles (m) du vêtement déplié. */
export function cloth(color: string, fabric: Fabric, u: number, v: number, pattern?: Pattern): THREE.MeshPhysicalMaterial {
  const f = FABRICS[fabric];
  const n = once('n-' + fabric, () => normalFrom(128, f.strength * 3, f.height));
  const m = new THREE.MeshPhysicalMaterial({
    color: pattern ? 0xffffff : color, roughness: f.rough, metalness: 0, vertexColors: true, side: THREE.DoubleSide,
    // Pull à motifs : une maille en relief par maille de couleur.
    normalMap: pattern?.type === 'jacquard' ? repeat(n, 16, 8) : repeat(n, u * f.tile, v * f.tile),
    sheen: f.sheen, sheenRoughness: 0.45,
  });
  m.normalScale.setScalar(f.scale);
  if (f.sheen) m.sheenColor.set(color).lerp(new THREE.Color(0xffffff), 0.25);
  if (pattern) m.map = patternMap(pattern);
  m.envMapIntensity = 0.7;
  return m;
}

export function metal(color: string): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, metalness: 0.85, roughness: 0.28, vertexColors: true });
}
export function plain(color: string, roughness = 0.6): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, vertexColors: true, side: THREE.DoubleSide });
}

/**
 * Fourrure et barbe en couches : la même surface est répétée de la peau vers l'extérieur (attribut aShell),
 * et chaque couche ne garde que les poils assez longs pour l'atteindre.
 */
export function fur(color: string, long = false): THREE.MeshStandardMaterial {
  const strands = once('poils', () => {
    const S = 128, N = 32, k = S / N;
    return pixels(S, (x, y) => {
      let best = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = Math.floor(x / k) + i, cy = Math.floor(y / k) + j, mx = (cx + N) % N, my = (cy + N) % N;
        const px = (cx + 0.5 + (hash(mx, my) - 0.5) * 0.8) * k, py = (cy + 0.5 + (hash(mx + 40, my) - 0.5) * 0.8) * k;
        best = Math.max(best, (1 - Math.hypot(x + 0.5 - px, y + 0.5 - py) / (k * 0.85)) * (0.55 + 0.45 * hash(mx, my + 77)));
      }
      const tuft = 0.5 + 0.5 * noise((x / S) * 7, (y / S) * 7, 7);
      return [best * 255, tuft * 255, 0];
    });
  });
  const m = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  m.envMapIntensity = 0.45;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uStrands = { value: strands };
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'attribute float aShell; attribute vec2 aFur; varying float vShell; varying vec2 vFur;\nvoid main() {\n  vShell = aShell; vFur = aFur;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform sampler2D uStrands; varying float vShell; varying vec2 vFur;\nvoid main() {')
      .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec4 s = texture2D(uStrands, vFur, -1.0);
    float tuft = texture2D(uStrands, vFur * ${long ? 'vec2(0.23, 0.11)' : 'vec2(0.25)'}).g;
    if (vShell > 0.01 && s.r * 1.25 * (0.72 + 0.5 * tuft) < vShell) discard;
    diffuseColor.rgb *= mix(${long ? '0.62' : '0.72'}, 1.06, smoothstep(0.0, 0.85, vShell)) * (0.84 + 0.24 * tuft);
  }`);
  };
  m.customProgramCacheKey = () => 'fourrure-' + long;
  return m;
}
