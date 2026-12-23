import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Appearance } from './appearance';
import type { CharacterRig } from './rig';
import { MANNEQUIN_BONES, SkeletonDriver } from './skeletonDriver';
import { loadMoves, moveSetFor, MocapAnimator } from './mocap';
import { FootLock } from './footLock';
import { groundRing } from './stylized';
import { gearKey, wearOf } from '../shop/catalog';
import { dress, type Dressed } from './costume/build';
import { PEOPLE, hairsFor, personById, type Person } from './people';
import { analyse, fitHair, graft, hairFits, mixShader, mixUniforms, type MixUniforms, type PersonParts } from './realMix';

/**
 * Personnage réaliste : une vraie personne scannée et texturée (visage, peau, cheveux, vêtements photo),
 * tirée de la banque d'avatars « Microsoft Rocketbox » (licence MIT), convertie par tools/rocketbox/.
 *
 * Le squelette des avatars a été renommé à la conversion comme celui des clips de mouvement (mannequin) :
 * les mêmes clips capturés (mocap.ts), le même moteur de démarche (gait.ts) et les mêmes pieds ancrés
 * (footLock.ts) que les personnages stylisés s'appliquent tels quels.
 * En plus : clignement des yeux et regard qui bouge, par les os du visage des avatars.
 */

const loader = new GLTFLoader();
const cache = new Map<string, Promise<THREE.Group>>();

function loadPerson(p: Person): Promise<THREE.Group> {
  let pr = cache.get(p.id);
  if (!pr) {
    const url = `./models/people/${p.id}.glb`;
    pr = loader
      .loadAsync(url)
      .catch(() => loader.loadAsync(url.replace(/\.glb$/, '.json')))
      .then((g) => {
        prepare(g.scene);
        return g.scene;
      });
    cache.set(p.id, pr);
  }
  return pr;
}

/** Réglages des matériaux, faits une fois par modèle chargé (partagés par toutes ses copies). */
function prepare(scene: THREE.Object3D): void {
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.frustumCulled = false;
    m.castShadow = true;
    const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
    for (const mat of mats) {
      mat.metalness = 0;
      if (mat.normalMap) mat.normalScale.set(1, 1);
      if (mat.name === 'opacity') {
        // Cheveux, cils, sourcils : découpe nette (pas de tri de transparence), lissée par l'anticrénelage.
        mat.transparent = false;
        mat.alphaTest = 0.4;
        mat.alphaToCoverage = true;
        mat.side = THREE.DoubleSide;
        mat.depthWrite = true;
        // Cheveux mats (sinon le ciel s'y reflète en plaques grises), à peine sensibles aux reflets.
        mat.roughness = 0.85;
        mat.envMapIntensity = 0.35;
      } else if (mat.name === 'head' || mat.name === 'body') {
        skinShader(mat);
      }
    }
  });
}

/**
 * Peau un peu plus vivante : la lumière « déborde » légèrement dans l'ombre avec une teinte chaude
 * (imitation bon marché de la lumière qui traverse la peau), seulement sur les zones couleur chair.
 */
function skinShader(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      {
        vec3 c = diffuseColor.rgb;
        // Teinte chair : rouge > vert > bleu, assez saturée.
        float skinK = smoothstep(0.02, 0.10, c.r - c.g) * smoothstep(0.0, 0.05, c.g - c.b);
        reflectedLight.indirectDiffuse += c * vec3(0.20, 0.07, 0.04) * skinK;
      }`,
    );
  };
  mat.customProgramCacheKey = () => 'peau-realiste';
}

/** Ce qui oblige à réassembler la personne (les couleurs et la taille se changent sans reconstruire). */
function mixKey(a: Appearance): string {
  return [a.person, a.realHead ?? '', a.realHair ?? ''].join('|');
}

/** Éclaircissement de la peau réglé dans l'éditeur (1 = d'origine). */
const skinTint = (a: Appearance) => 1 + THREE.MathUtils.clamp(a.realSkin ?? 0, -1, 1) * 0.32;

/** Couleur moyenne de la peau visible sur la texture d'une pièce (mains, visage). */
const skinCache = new WeakMap<THREE.Texture, THREE.Color>();
function skinAverage(mesh: THREE.SkinnedMesh): THREE.Color {
  const tex = (mesh.material as THREE.MeshStandardMaterial).map;
  const fallback = new THREE.Color(0.6, 0.42, 0.33);
  if (!tex) return fallback;
  const hit = skinCache.get(tex);
  if (hit) return hit;
  const img = tex.image as CanvasImageSource & { width: number };
  if (!img || !img.width) return fallback;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const g = cv.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, 64, 64);
  const d = g.getImageData(0, 0, 64, 64).data;
  let r = 0, gg = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255;
    if (R - G > 0.06 && G - B > 0.02 && R > 0.25) { r += R; gg += G; b += B; n++; }
  }
  const c = n > 20 ? new THREE.Color().setRGB(r / n, gg / n, b / n, THREE.SRGBColorSpace) : fallback;
  skinCache.set(tex, c);
  return c;
}

export async function preloadRealistic(id: string): Promise<void> {
  await Promise.all([loadPerson(personById(id)), loadMoves().catch(() => null)]);
}

/** Taille de référence des avatars (m), pour régler la taille choisie dans le créateur. */
const REF_HEIGHT = 1.78;

export class RealisticCharacter implements CharacterRig {
  readonly object = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private driver: SkeletonDriver | null = null;
  private mocap: MocapAnimator | null = null;
  private feet: FootLock | null = null;
  private lastSpeed = 0;
  private lean = 0;
  private look = 0;
  private lastYaw: number | null = null;
  private personId = '';
  /** Pièces assemblées (corps/tenue, visage, coiffure) : on reconstruit seulement si elles changent. */
  private key = '';
  private parts: { body: PersonParts; face: PersonParts; hair: PersonParts } | null = null;
  private bodyU: MixUniforms = mixUniforms();
  private headU: MixUniforms = mixUniforms();
  private hairU: MixUniforms = mixUniforms();
  private building: Promise<void> | null = null;
  private pending: Appearance | null = null;
  private lids: { top: THREE.Bone; bottom: THREE.Bone; topRest: THREE.Vector3; botRest: THREE.Vector3 }[] = [];
  private eyes: { bone: THREE.Bone; rest: THREE.Quaternion }[] = [];
  private dressed: Dressed | null = null;
  private worn = '||';
  private blinkIn = 2;
  private blinkT = -1;
  private gazeIn = 1;
  private gaze = new THREE.Vector2();
  private gazeTarget = new THREE.Vector2();

  private constructor(private readonly withRing: boolean) {}

  static async create(a: Appearance, withRing = true): Promise<RealisticCharacter> {
    const c = new RealisticCharacter(withRing);
    await c.build(a);
    return c;
  }

  get person(): string {
    return this.personId;
  }

  /** Tête et coiffure greffées sur le squelette du corps. */
  private assemble(model: THREE.Object3D, F: PersonParts, H: PersonParts): void {
    const headMat = (F.head.material as THREE.MeshStandardMaterial).clone();
    skinShader(headMat);
    mixShader(headMat, 'head', this.headU);
    model.add(graft(F.head.geometry, headMat, F.head, F.head, model));
    for (const x of F.extras) model.add(graft(x.geometry, x.material as THREE.Material, x, x, model));
    const hairMat = F.opacity ? (F.opacity.material as THREE.MeshStandardMaterial).clone() : null;
    if (hairMat) mixShader(hairMat, 'hair', this.hairU);
    if (F.opacity && hairMat && F.faceHair) model.add(graft(F.faceHair, hairMat, F.opacity, F.opacity, model));
    if (H === F) {
      if (F.opacity && hairMat && F.hairOnly) model.add(graft(F.hairOnly, hairMat, F.opacity, F.opacity, model));
    } else if (H.opacity && H.hairOnly) {
      // Coiffure d'une autre personne : mèches recalées sur ce crâne, avec leur propre texture.
      const otherMat = (H.opacity.material as THREE.MeshStandardMaterial).clone();
      mixShader(otherMat, 'hair', this.hairU);
      model.add(graft(fitHair(H, F), otherMat, H.opacity, F.opacity ?? F.head, model));
    }
  }

  private async build(a: Appearance): Promise<void> {
    const bodyP = personById(a.person);
    const faceP = personById(a.realHead ?? bodyP.id);
    const hairP = personById(a.realHair && hairsFor(faceP.id).includes(a.realHair) ? a.realHair : faceP.id);
    const [bS, fS, hS, moves] = await Promise.all([loadPerson(bodyP), loadPerson(faceP), loadPerson(hairP), loadMoves().catch(() => null)]);
    const B = analyse(bS);
    // Visage et coiffure d'une autre personne seulement si leurs pièces sont séparables ; sinon celles du corps.
    const F = (B && analyse(fS)) || B;
    const Hx = (F && analyse(hS)) || F;
    const H = Hx && F && (Hx === F || (Hx.hairOnly && hairFits(Hx, F))) ? Hx : F;
    if (this.model) this.object.remove(this.model);
    this.object.clear();
    this.mocap?.dispose();
    this.dressed?.remove();
    this.dressed = null;
    this.worn = '||';
    this.personId = bodyP.id;
    this.key = mixKey(a);
    this.parts = B && F && H ? { body: B, face: F, hair: H } : null;
    const model = SkeletonUtils.clone(bS);
    this.model = model;
    // Corps et tenue : ceux de la personne choisie ; sa tête et ses cheveux sont remplacés par les pièces greffées.
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || !B) return;
      const name = (m.material as THREE.Material).name;
      if (name === 'body') {
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        skinShader(mat);
        mixShader(mat, 'body', this.bodyU);
        m.material = mat;
      } else m.visible = false;
    });
    if (B && F && H) this.assemble(model, F, H);
    this.object.add(model);
    if (this.withRing) this.object.add(groundRing());
    this.driver = SkeletonDriver.tryCreate(model, this.object, MANNEQUIN_BONES);
    if (this.driver) this.driver.curlAxis.set(0, 0, 1);
    this.mocap = moves && this.driver ? new MocapAnimator(model, moveSetFor(moves, bS)) : null;
    this.feet = this.mocap && this.driver ? new FootLock(this.object, this.driver) : null;
    // Os du visage : paupières (clignement) et yeux (regard).
    const bone = (n: string) => model.getObjectByName(n) as THREE.Bone | undefined;
    this.lids = [];
    this.eyes = [];
    for (const s of ['L', 'R']) {
      const top = bone(`face_${s}EyeBlinkTop`), bottom = bone(`face_${s}EyeBlinkBottom`);
      if (top && bottom) this.lids.push({ top, bottom, topRest: top.position.clone(), botRest: bottom.position.clone() });
      const eye = bone(`face_${s}Eye`);
      if (eye) this.eyes.push({ bone: eye, rest: eye.quaternion.clone() });
    }
    this.applyAppearance(a);
  }

  applyAppearance(a: Appearance): void {
    if (mixKey(a) !== this.key) {
      // Une reconstruction à la fois ; la dernière demande gagne.
      this.pending = a;
      if (!this.building) {
        this.building = (async () => {
          while (this.pending) {
            const next = this.pending;
            this.pending = null;
            await this.build(next).catch((e) => console.warn('[IRL] Assemblage du personnage impossible.', e));
          }
          this.building = null;
        })();
      }
      return;
    }
    const h = THREE.MathUtils.clamp(a.height, 1.5, 2.0) / REF_HEIGHT;
    this.model?.scale.setScalar(h);
    // Les oreilles de lutin prennent la teinte du visage : elles suivent le réglage de peau.
    const wear = wearOf(a.gear), head = wear?.head ?? wear?.costume?.head;
    const tone = head?.type === 'lutin' && head.ears ? skinTint(a) : 1;
    const key = gearKey(a.gear) + (tone === 1 ? '' : '|' + tone.toFixed(2));
    if (this.model && key !== this.worn) {
      this.worn = key;
      this.dressed?.remove();
      try {
        this.dressed = wear ? dress(this.host(), wear, this.withRing, this.skinTone(tone)) : null;
      } catch (err) {
        console.warn('[IRL] Tenue non construite, tenue d’origine gardée.', err);
        this.dressed = null;
      }
    }
    this.colors(a);
  }

  /** Couleur de la joue, lue dans la photo du visage (oreilles de lutin). */
  private skinTone(gain: number): string | undefined {
    const head = this.host().head[0], cheek = this.model!.getObjectByName('face_LCheek') as THREE.Bone | undefined;
    const map = (head?.material as THREE.MeshStandardMaterial | undefined)?.map;
    if (!map?.image || !cheek) return undefined;
    const c = new THREE.Vector3().setFromMatrixPosition(head.skeleton.boneInverses[head.skeleton.bones.indexOf(cheek)].clone().invert());
    const { position, uv } = head.geometry.attributes, p = new THREE.Vector3();
    let best = 0, d = 9;
    for (let i = 0; i < position.count; i++) {
      const k = p.fromBufferAttribute(position, i).distanceTo(c);
      if (k < d) { d = k; best = i; }
    }
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const g = cv.getContext('2d')!, img = map.image as ImageBitmap;
    const x = (uv.getX(best) % 1) * img.width, y = (uv.getY(best) % 1) * img.height;
    g.drawImage(img, x - 6, y - 6, 12, 12, 0, 0, 1, 1);
    const [r, v, b] = g.getImageData(0, 0, 1, 1).data;
    return `rgb(${[r, v, b].map((c) => Math.min(255, Math.round(c * Math.pow(gain, 1 / 2.2)))).join(',')})`;
  }

  /** Pièces du modèle que les tenues de la boutique recouvrent. */
  private host() {
    const all: THREE.SkinnedMesh[] = [];
    // Les pièces d'une tenue déjà portée n'ont pas de nom de matière : elles ne comptent pas.
    this.model!.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && m.visible && (m.material as THREE.Material).name) all.push(m); });
    const of = (name: string) => all.filter((m) => (m.material as THREE.Material).name === name);
    const body = of('body');
    // Une personne entièrement voilée est faite d'une seule pièce : elle sert de corps et de tête.
    return { body: body.length ? body : all, head: of('head'), hair: of('opacity'), extras: [], hairExtras: [] };
  }

  /** Couleurs : peau (raccord visage / mains), yeux, cheveux, haut et bas. */
  private colors(a: Appearance): void {
    const p = this.parts;
    if (!p) return;
    const tone = skinTint(a);
    const faceSkin = skinAverage(p.face.head), bodySkin = p.body.handSkin ?? skinAverage(p.body.body);
    // Les mains du corps prennent la teinte du visage greffé.
    this.bodyU.uSkinGain.value.set(faceSkin.r / bodySkin.r, faceSkin.g / bodySkin.g, faceSkin.b / bodySkin.b).multiplyScalar(tone);
    this.headU.uSkinGain.value.setScalar(tone);
    this.bodyU.uOwnSkin.value.copy(bodySkin);
    this.headU.uOwnSkin.value.copy(faceSkin);
    const tint = (v: THREE.Vector4, hex: string | undefined) => {
      if (!hex) return v.setW(0);
      const c = new THREE.Color(hex);
      return v.set(c.r, c.g, c.b, 1);
    };
    tint(this.bodyU.uTop.value, a.realTop);
    tint(this.bodyU.uBottom.value, a.realBottom);
    this.bodyU.uHipY.value = p.body.hipY;
    tint(this.hairU.uHair.value, a.realHairTint);
    this.headU.uEyeY.value = p.face.eyeY;
    this.headU.uEyeZ.value = p.face.eyeZ;
    tint(this.headU.uIris.value, a.realEyes);
    // Crâne repeint si la coiffure vient d'une autre personne (ou si les cheveux changent de couleur).
    const scalp = a.realHairTint ?? (p.hair !== p.face ? '#' + p.hair.hairColor.getHexString() : undefined);
    tint(this.headU.uScalp.value, scalp);
  }

  private face(dt: number): void {
    // Clignement toutes les 2 à 5 s (0,15 s) : les paupières se rejoignent au milieu de l'œil.
    this.blinkIn -= dt;
    if (this.blinkIn <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.blinkIn = 2 + Math.random() * 3;
    }
    let close = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      close = Math.sin(Math.min(1, this.blinkT / 0.15) * Math.PI);
      if (this.blinkT > 0.15) this.blinkT = -1;
    }
    for (const l of this.lids) {
      const mid = l.topRest.clone().lerp(l.botRest, 0.62);
      l.top.position.copy(l.topRest).lerp(mid, close);
      l.bottom.position.copy(l.botRest).lerp(mid, close * 0.35);
    }
    // Regard : petits sauts des yeux de temps en temps, comme quelqu'un qui observe la rue.
    this.gazeIn -= dt;
    if (this.gazeIn <= 0) {
      this.gazeIn = 0.8 + Math.random() * 2.2;
      this.gazeTarget.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.12);
    }
    this.gaze.lerp(this.gazeTarget, 1 - Math.exp(-25 * dt));
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.gaze.y, this.gaze.x, 0));
    for (const e of this.eyes) e.bone.quaternion.copy(e.rest).multiply(q);
  }

  update(dt: number, speed: number): void {
    if (!this.driver || !this.model) return;
    const yaw = this.object.rotation.y;
    let dYaw = this.lastYaw === null ? 0 : yaw - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = yaw;
    if (dt <= 0) return;
    if (this.mocap) {
      const h = this.model.scale.y;
      this.mocap.update(dt, speed / h);
      const accel = (speed - this.lastSpeed) / dt;
      this.lastSpeed = speed;
      const k = 1 - Math.exp(-6 * dt);
      this.lean += (THREE.MathUtils.clamp(accel * 0.035, -0.18, 0.16) - this.lean) * k;
      this.look += (THREE.MathUtils.clamp((dYaw / dt) * 0.18, -0.5, 0.5) - this.look) * k;
      this.driver.addLean(this.lean, this.look * 0.3, this.look);
      this.feet?.update(dt, speed);
    }
    this.face(dt);
  }

  dispose(): void {
    this.dressed?.remove();
    this.mocap?.dispose();
  }
}

export { PEOPLE };
