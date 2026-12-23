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
import { PEOPLE, personById, type Person } from './people';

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

  private async build(a: Appearance): Promise<void> {
    const person = personById(a.person);
    const [base, moves] = await Promise.all([loadPerson(person), loadMoves().catch(() => null)]);
    if (this.model) this.object.remove(this.model);
    this.object.clear();
    this.mocap?.dispose();
    this.personId = person.id;
    const model = SkeletonUtils.clone(base);
    this.dressed?.remove();
    this.dressed = null;
    this.worn = '||';
    this.model = model;
    this.object.add(model);
    if (this.withRing) this.object.add(groundRing());
    this.driver = SkeletonDriver.tryCreate(model, this.object, MANNEQUIN_BONES);
    if (this.driver) this.driver.curlAxis.set(0, 0, 1);
    this.mocap = moves && this.driver ? new MocapAnimator(model, moveSetFor(moves, base)) : null;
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
    if (personById(a.person).id !== this.personId) {
      void this.build(a);
      return;
    }
    const h = THREE.MathUtils.clamp(a.height, 1.5, 2.0) / REF_HEIGHT;
    this.model?.scale.setScalar(h);
    const key = gearKey(a.gear);
    if (this.model && key !== this.worn) {
      this.worn = key;
      this.dressed?.remove();
      const wear = wearOf(a.gear);
      try {
        this.dressed = wear ? dress(this.host(), wear, this.withRing, this.skinTone()) : null;
      } catch (err) {
        console.warn('[IRL] Tenue non construite, tenue d’origine gardée.', err);
        this.dressed = null;
      }
    }
  }

  /** Couleur de la joue, lue dans la photo du visage (oreilles de lutin). */
  private skinTone(): string | undefined {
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
    return `rgb(${r},${v},${b})`;
  }

  /** Pièces du modèle que les tenues de la boutique recouvrent. */
  private host() {
    const all: THREE.SkinnedMesh[] = [];
    // Les pièces d'une tenue déjà portée n'ont pas de nom de matière : elles ne comptent pas.
    this.model!.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh && (m.material as THREE.Material).name) all.push(m); });
    const of = (name: string) => all.filter((m) => (m.material as THREE.Material).name === name);
    const body = of('body');
    // Une personne entièrement voilée est faite d'une seule pièce : elle sert de corps et de tête.
    return { body: body.length ? body : all, head: of('head'), hair: of('opacity'), extras: [], hairExtras: [] };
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
