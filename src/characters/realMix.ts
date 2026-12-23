import * as THREE from 'three';

/**
 * Éditeur universel réaliste : on assemble une personne à partir des pièces des avatars Rocketbox.
 *
 * - corps et tenue d'une personne, visage d'une autre, coiffure d'une troisième ;
 * - la tête greffée garde ses propres matrices de liaison mais suit le squelette du corps (mêmes noms d'os) :
 *   elle se pose exactement sur le cou du corps choisi ;
 * - la coiffure est recalée sur le crâne du visage choisi (taille et position du crâne mesurées), et les
 *   cheveux peints sur le crâne du visage sont repeints à la couleur de la nouvelle coiffure ;
 * - couleurs (peau, yeux, cheveux, haut, bas) changées dans le shader en gardant le détail de la photo :
 *   nouvelle couleur × (luminosité du pixel / luminosité moyenne autour), donc plis, trames et ombres restent.
 */

/** Pièces d'un avatar chargé, analysées une fois. */
export type PersonParts = {
  scene: THREE.Group;
  body: THREE.SkinnedMesh;
  head: THREE.SkinnedMesh;
  /** Mèches, cils et sourcils en cartes transparentes ; null quand les cheveux courts sont peints sur la tête. */
  opacity: THREE.SkinnedMesh | null;
  /** Autres pièces de la tête (keffieh…), qui suivent le visage. */
  extras: THREE.SkinnedMesh[];
  /** Cils et sourcils (restent avec le visage) et mèches (vont avec la coiffure). */
  faceHair: THREE.BufferGeometry | null;
  hairOnly: THREE.BufferGeometry | null;
  /** Crâne en pose de liaison (au-dessus des yeux) : centre et taille. */
  skullC: THREE.Vector3;
  skullS: THREE.Vector3;
  /** Hauteur (et profondeur) des yeux et hauteur des hanches, en pose de liaison. */
  eyeY: number;
  eyeZ: number;
  hipY: number;
  /** Couleur de la peau des mains (référence de la peau du corps), si on a pu la lire. */
  handSkin: THREE.Color | null;
  /** Couleur moyenne des mèches (pour repeindre le crâne d'un autre visage). */
  hairColor: THREE.Color;
};

const parts = new WeakMap<THREE.Object3D, PersonParts>();

function boneWorld(mesh: THREE.SkinnedMesh, name: string): THREE.Vector3 | null {
  const i = mesh.skeleton.bones.findIndex((b) => b.name === name);
  if (i < 0) return null;
  return new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[i].clone().invert());
}

/** Sous-maillage : seulement les triangles dont le test est vrai (attributs partagés). */
function subset(geo: THREE.BufferGeometry, keep: (a: number, b: number, c: number) => boolean): THREE.BufferGeometry {
  const src = geo.index!;
  const out: number[] = [];
  for (let i = 0; i < src.count; i += 3) {
    const a = src.getX(i), b = src.getX(i + 1), c = src.getX(i + 2);
    if (keep(a, b, c)) out.push(a, b, c);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v] of Object.entries(geo.attributes)) g.setAttribute(k, v);
  g.setIndex(out);
  return g;
}

/** Couleur moyenne des pixels opaques de la texture des mèches. */
function averageHair(tex: THREE.Texture | null): THREE.Color {
  const img = tex?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const c = new THREE.Color(0.2, 0.14, 0.1);
  if (!img || !img.width) return c;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 32, 32);
  const d = g.getImageData(0, 0, 32, 32).data;
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++;
  }
  if (n) c.setRGB(r / n / 255, gg / n / 255, b / n / 255, THREE.SRGBColorSpace);
  return c;
}

/**
 * Peau visible du corps, sommet par sommet : texel de la même chrominance que la peau des mains et lisse (peu
 * de détail autour), lu dans la texture réduite à 256 px. Un pull beige, moins rouge et côtelé, n'en est pas.
 */
function skinVertices(mesh: THREE.SkinnedMesh, hand: Float32Array): { mask: Float32Array; skin: THREE.Color | null } {
  const uv = mesh.geometry.attributes.uv;
  const mask = new Float32Array(uv.count);
  const img = (mesh.material as THREE.MeshStandardMaterial).map?.image as (CanvasImageSource & { width: number }) | undefined;
  if (!img || !img.width) return { mask, skin: null };
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data;
  const at = (v: number) => {
    const x = Math.min(S - 1, Math.max(0, Math.floor(uv.getX(v) * S)));
    const y = Math.min(S - 1, Math.max(0, Math.floor(uv.getY(v) * S)));
    return { x, y, k: (y * S + x) * 4 };
  };
  // Référence : la peau des mains (toujours nues), en chrominance r/(r+g+b), g/(r+g+b).
  let hr = 0, hg = 0, hb = 0, hn = 0;
  for (let v = 0; v < uv.count; v++) {
    if (!hand[v]) continue;
    const { k } = at(v);
    if (d[k] - d[k + 1] < 10) continue;
    hr += d[k]; hg += d[k + 1]; hb += d[k + 2]; hn++;
  }
  if (hn < 10) return { mask, skin: null };
  const hs = hr + hg + hb, cr = hr / hs, cg = hg / hs;
  const lum = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) lum[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  for (let v = 0; v < uv.count; v++) {
    const { x, y, k } = at(v);
    const s = d[k] + d[k + 1] + d[k + 2];
    if (s < 60 || Math.hypot(d[k] / s - cr, d[k + 1] / s - cg) > 0.035 || Math.abs(s - hs / hn) > 0.3 * (hs / hn)) continue;
    let m = 0, m2 = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const l = lum[Math.min(S - 1, Math.max(0, y + dy)) * S + Math.min(S - 1, Math.max(0, x + dx))];
      m += l; m2 += l * l; n++;
    }
    m /= n;
    if (Math.sqrt(Math.max(0, m2 / n - m * m)) < 0.07) mask[v] = 1;
  }
  // Trous bouchés (tatouage, ombre peinte) : un sommet entouré surtout de peau en devient.
  const index = mesh.geometry.index!;
  for (let pass = 0; pass < 2; pass++) {
    const sum = new Float32Array(uv.count), cnt = new Float32Array(uv.count);
    for (let i = 0; i < index.count; i += 3) {
      const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      for (const a of t) for (const b of t) if (a !== b) { sum[a] += mask[b]; cnt[a]++; }
    }
    for (let v = 0; v < uv.count; v++) if (!mask[v] && cnt[v] && sum[v] / cnt[v] >= 0.5) mask[v] = 1;
  }
  return { mask, skin: new THREE.Color().setRGB(hr / hn / 255, hg / hn / 255, hb / hn / 255, THREE.SRGBColorSpace) };
}

/** null : avatar d'un seul tenant (sans tête ni cheveux séparés), qu'on ne peut pas mélanger. */
export function analyse(scene: THREE.Group): PersonParts | null {
  let p = parts.get(scene);
  if (p) return p;
  const meshes: Record<string, THREE.SkinnedMesh> = {};
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (m.isSkinnedMesh) meshes[(m.material as THREE.Material).name] = m;
  });
  const { body, head, opacity } = meshes;
  if (!body || !head) return null;
  const extras = Object.entries(meshes).filter(([k]) => k !== 'body' && k !== 'head' && k !== 'opacity').map(([, m]) => m);
  const eyeP = boneWorld(head, 'face_LEye');
  const eyeY = eyeP?.y ?? 1.65, eyeZ = eyeP?.z ?? 0.08;
  const hipY = boneWorld(body, 'thigh_l')?.y ?? 0.95;
  let faceHair: THREE.BufferGeometry | null = null, hairOnly: THREE.BufferGeometry | null = null;
  if (opacity) {
    // Cils et sourcils : triangles liés aux os des paupières ou des sourcils.
    const names = opacity.skeleton.bones.map((b) => b.name);
    const si = opacity.geometry.attributes.skinIndex, sw = opacity.geometry.attributes.skinWeight;
    const facial = (v: number) => {
      for (let k = 0; k < 4; k++) if (sw.getComponent(v, k) > 0.2 && /Eyebrow|EyeBlink|Eye$/.test(names[si.getComponent(v, k)])) return true;
      return false;
    };
    // Une mèche de frange peut être liée aux sourcils : on ne garde que les petites cartes à hauteur des yeux.
    const op = opacity.geometry.attributes.position;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const isFace = (a: number, b: number, c: number) => {
      if (!(facial(a) && facial(b) && facial(c))) return false;
      A.fromBufferAttribute(op, a); B.fromBufferAttribute(op, b); C.fromBufferAttribute(op, c);
      const y = (A.y + B.y + C.y) / 3 - eyeY;
      return y > -0.03 && y < 0.045 && Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)) < 0.035;
    };
    faceHair = subset(opacity.geometry, isFace);
    hairOnly = subset(opacity.geometry, (a, b, c) => !isFace(a, b, c));
  }
  // Crâne : peau de la tête au-dessus des yeux.
  const pos = head.geometry.attributes.position;
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (v.y > eyeY + 0.015) box.expandByPoint(v);
  }
  p = {
    scene, body, head, opacity: opacity ?? null, extras, faceHair, hairOnly, eyeY, eyeZ, hipY, handSkin: null,
    skullC: box.getCenter(new THREE.Vector3()),
    skullS: box.getSize(new THREE.Vector3()),
    hairColor: averageHair(opacity ? (opacity.material as THREE.MeshStandardMaterial).map : null),
  };
  // Hauteur de liaison de chaque sommet (zones haut / bas, crâne) : attribut aBind.
  for (const m of [body, head]) {
    const pa = m.geometry.attributes.position;
    const arr = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      arr[i * 3] = pa.getX(i);
      arr[i * 3 + 1] = pa.getY(i);
      arr[i * 3 + 2] = pa.getZ(i);
    }
    m.geometry.setAttribute('aBind', new THREE.BufferAttribute(arr, 3));
  }
  // Peau sûre du corps : mains et doigts (le reste est décidé par la couleur, proche de la peau du corps).
  {
    const bn = body.skeleton.bones.map((b) => b.name);
    const bi = body.geometry.attributes.skinIndex, bw = body.geometry.attributes.skinWeight;
    const hand = new Float32Array(bi.count);
    for (let i = 0; i < bi.count; i++) for (let k = 0; k < 4; k++) if (bw.getComponent(i, k) > 0.4 && /^(hand|thumb|index|middle|ring|pinky)_/.test(bn[bi.getComponent(i, k)])) hand[i] = 1;
    body.geometry.setAttribute('aHand', new THREE.BufferAttribute(hand, 1));
    const sv = skinVertices(body, hand);
    body.geometry.setAttribute('aSkin', new THREE.BufferAttribute(sv.mask, 1));
    p.handSkin = sv.skin;
  }
  // Globes oculaires : sommets liés aux os des yeux (pour la couleur de l'iris).
  {
    const hn = head.skeleton.bones.map((b) => b.name);
    const hi = head.geometry.attributes.skinIndex, hw = head.geometry.attributes.skinWeight;
    const eye = new Float32Array(hi.count);
    for (let i = 0; i < hi.count; i++) for (let k = 0; k < 4; k++) if (hw.getComponent(i, k) > 0.5 && /^face_[LR]Eye$/.test(hn[hi.getComponent(i, k)])) eye[i] = 1;
    head.geometry.setAttribute('aEye', new THREE.BufferAttribute(eye, 1));
  }
  parts.set(scene, p);
  return p;
}

/** Pièce d'un avatar liée au squelette d'un autre (par noms d'os), avec les matrices de liaison voulues. */
export function graft(geo: THREE.BufferGeometry, mat: THREE.Material, from: THREE.SkinnedMesh, bindOf: THREE.SkinnedMesh, target: THREE.Object3D): THREE.SkinnedMesh {
  const inv = new Map(bindOf.skeleton.bones.map((b, i) => [b.name, bindOf.skeleton.boneInverses[i]]));
  const bones = from.skeleton.bones.map((b) => (target.getObjectByName(b.name) as THREE.Bone) ?? (target.getObjectByName('Head') as THREE.Bone));
  const inverses = from.skeleton.bones.map((b, i) => (inv.get(b.name) ?? from.skeleton.boneInverses[i]).clone());
  const m = new THREE.SkinnedMesh(geo, mat);
  m.bind(new THREE.Skeleton(bones, inverses), new THREE.Matrix4());
  m.frustumCulled = false;
  m.castShadow = true;
  return m;
}

/** La coiffure H tient-elle sur le crâne du visage F ? (crânes de tailles proches, sinon les mèches flottent). */
export function hairFits(h: PersonParts, f: PersonParts): boolean {
  if (h === f) return true;
  const r = (a: number, b: number) => Math.abs(a / b - 1);
  return r(h.skullS.x, f.skullS.x) < 0.08 && r(h.skullS.y, f.skullS.y) < 0.1 && r(h.skullS.z, f.skullS.z) < 0.08;
}

/** Mèches de la coiffure H recalées sur le crâne du visage F (copie de la géométrie). */
export function fitHair(h: PersonParts, f: PersonParts): THREE.BufferGeometry {
  const g = h.hairOnly!.clone();
  const src = h.hairOnly!.attributes.position;
  const pos = new Float32Array(src.count * 3);
  const k = new THREE.Vector3(f.skullS.x / h.skullS.x, f.skullS.y / h.skullS.y, f.skullS.z / h.skullS.z);
  const clamp = (x: number) => THREE.MathUtils.clamp(x, 0.85, 1.18);
  k.set(clamp(k.x), clamp(k.y), clamp(k.z));
  const v = new THREE.Vector3();
  for (let i = 0; i < src.count; i++) {
    v.fromBufferAttribute(src, i).sub(h.skullC).multiply(k).add(f.skullC);
    // Un peu plus large que le crâne : les mèches restent par-dessus la peau.
    v.x = f.skullC.x + (v.x - f.skullC.x) * 1.02;
    v.z = f.skullC.z + (v.z - f.skullC.z) * 1.02;
    v.toArray(pos, i * 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** Réglages de couleur partagés avec les shaders (une copie par personnage). */
export type MixUniforms = {
  uSkinGain: { value: THREE.Vector3 };
  uTop: { value: THREE.Vector4 };
  uBottom: { value: THREE.Vector4 };
  uHipY: { value: number };
  uHair: { value: THREE.Vector4 };
  uScalp: { value: THREE.Vector4 };
  uEyeY: { value: number };
  uEyeZ: { value: number };
  uIris: { value: THREE.Vector4 };
  /** Peau propre de la pièce (couleur moyenne), pour ne pas prendre un pull beige pour de la peau. */
  uOwnSkin: { value: THREE.Color };
};

export function mixUniforms(): MixUniforms {
  return {
    uSkinGain: { value: new THREE.Vector3(1, 1, 1) },
    uTop: { value: new THREE.Vector4(0, 0, 0, 0) },
    uBottom: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHipY: { value: 0.95 },
    uHair: { value: new THREE.Vector4(0, 0, 0, 0) },
    uScalp: { value: new THREE.Vector4(0, 0, 0, 0) },
    uEyeY: { value: 1.65 },
    uEyeZ: { value: 0.08 },
    uIris: { value: new THREE.Vector4(0, 0, 0, 0) },
    uOwnSkin: { value: new THREE.Color(0.6, 0.42, 0.33) },
  };
}

const GLSL_COMMON = /* glsl */ `
uniform vec3 uSkinGain; uniform vec4 uTop; uniform vec4 uBottom; uniform float uHipY;
uniform vec4 uHair; uniform vec4 uScalp; uniform float uEyeY; uniform float uEyeZ; uniform vec4 uIris; uniform vec3 uOwnSkin;
varying vec3 vBind; varying float vEye; varying float vHand; varying float vSkin;
float skinOf(vec3 c) { return smoothstep(0.02, 0.10, c.r - c.g) * smoothstep(0.0, 0.05, c.g - c.b) * smoothstep(0.12, 0.25, c.r); }
// Nouvelle couleur en gardant le détail : luminosité du pixel rapportée à la luminosité moyenne autour.
vec3 recolor(vec3 c, vec3 target) {
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  vec3 avg = textureLod(map, vMapUv, 5.0).rgb;
  float la = max(dot(avg, vec3(0.299, 0.587, 0.114)), 0.03);
  return target * clamp(l / la, 0.0, 2.2);
}
`;

/** Shader des pièces : 'body' (peau des mains, haut, bas), 'head' (peau, crâne, yeux), 'hair' (mèches, sourcils). */
export function mixShader(mat: THREE.MeshStandardMaterial, kind: 'body' | 'head' | 'hair', u: MixUniforms): void {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${kind === 'hair' ? '' : 'attribute vec3 aBind;'}${kind === 'head' ? 'attribute float aEye;' : ''}${kind === 'body' ? 'attribute float aHand; attribute float aSkin;' : ''}\nvarying vec3 vBind; varying float vEye; varying float vHand; varying float vSkin;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBind = ${kind === 'hair' ? 'position' : 'aBind'}; vEye = ${kind === 'head' ? 'aEye' : '0.0'}; vHand = ${kind === 'body' ? 'aHand' : '0.0'}; vSkin = ${kind === 'body' ? 'aSkin' : '0.0'};`);
    const body =
      kind === 'body'
        ? `{
          vec3 c = diffuseColor.rgb;
          // Peau : les mains, ou une zone de peau visible (sommets repérés dans la texture), au pixel de la teinte de la peau.
          float near = 1.0 - smoothstep(0.1, 0.22, distance(c / max(dot(c, vec3(0.333)), 0.02), uOwnSkin / max(dot(uOwnSkin, vec3(0.333)), 0.02)) );
          float sk = max(vHand * skinOf(c), smoothstep(0.2, 0.7, vSkin) * smoothstep(0.0, 0.03, c.r - c.g)) * near;
          vec4 t = vBind.y > uHipY ? uTop : uBottom;
          if (t.w > 0.5) c = mix(recolor(c, t.rgb), c, sk);
          diffuseColor.rgb = mix(c, c * uSkinGain, sk);
        }`
        : kind === 'head'
          ? `{
          vec3 c = diffuseColor.rgb;
          // Peau : couleur chair, ou même teinte que la peau propre du visage (peaux foncées, peu saturées).
          float own = 1.0 - smoothstep(0.1, 0.2, distance(c / max(dot(c, vec3(0.333)), 0.02), uOwnSkin / max(dot(uOwnSkin, vec3(0.333)), 0.02)));
          float sk = max(skinOf(c), own * smoothstep(0.015, 0.04, dot(c, vec3(0.333))));
          // Iris : pixels colorés du globe oculaire (le blanc de l'œil et les reflets restent).
          if (vEye > 0.5 && uIris.w > 0.5) {
            float l = dot(c, vec3(0.299, 0.587, 0.114));
            float iris = (1.0 - smoothstep(0.35, 0.55, l)) * smoothstep(0.03, 0.08, l);
            c = mix(c, uIris.rgb * (l / 0.22), iris);
          }
          // Crâne : cheveux peints repeints à la couleur de la coiffure portée.
          // Crâne au-dessus du front, et arrière de la tête jusqu'à la nuque (cheveux courts peints).
          bool scalp = vBind.y > uEyeY + 0.035 || (vBind.y > uEyeY - 0.1 && vBind.z < uEyeZ - 0.075);
          if (uScalp.w > 0.5 && scalp && vEye < 0.5) c = mix(recolor(c, uScalp.rgb), c, sk);
          diffuseColor.rgb = mix(c, c * uSkinGain, sk * (1.0 - vEye));
        }`
          : `if (uHair.w > 0.5) diffuseColor.rgb = recolor(diffuseColor.rgb, uHair.rgb);`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${GLSL_COMMON}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${body}`);
  };
  mat.customProgramCacheKey = () => `mix-${kind}`;
}
