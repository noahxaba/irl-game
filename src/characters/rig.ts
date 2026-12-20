import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DEFAULT_APPEARANCE, type Appearance } from './appearance';
import { BODY, Gait, type GaitPose } from './gait';
import { SkeletonDriver } from './skeletonDriver';

/** Un personnage affichable : un objet 3D (1 unité = 1 m, regarde vers +z) et son animation. */
export interface CharacterRig {
  readonly object: THREE.Object3D;
  /** dt en secondes, speed en m/s. */
  update(dt: number, speed: number): void;
  dispose?(): void;
}

export const INK = 0x2a1640;

/** Dégradé à 3 paliers : donne l'ombrage "illustré" (cel-shading). */
export function toonRamp(): THREE.DataTexture {
  const data = new Uint8Array([110, 110, 110, 255, 190, 190, 190, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Contour sombre : la surface est poussée le long des normales et rendue de l'intérieur. Marche aussi sur les modèles animés. */
export function outlineMaterial(thickness: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\ntransformed += normalize(normal) * ${thickness.toFixed(4)};`,
    );
  };
  return m;
}

// ---------------------------------------------------------------------------
// Personnage simple, construit en code à partir de l'apparence du joueur,
// animé par le moteur de démarche (gait.ts) : articulations hanche/genou/cheville, épaule/coude.
// ---------------------------------------------------------------------------
export class ProceduralCharacter implements CharacterRig {
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly pelvis = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly chest = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly legs: { thigh: THREE.Group; knee: THREE.Group; foot: THREE.Group }[] = [];
  private readonly arms: { shoulder: THREE.Group; elbow: THREE.Group; side: number }[] = [];
  private readonly gait = new Gait();
  private lastYaw: number | null = null;

  constructor(a: Appearance = DEFAULT_APPEARANCE, withRing = true) {
    const ramp = toonRamp();
    const outline = outlineMaterial(0.018);
    const toon = (color: string) => new THREE.MeshToonMaterial({ color: new THREE.Color(color), gradientMap: ramp });
    const skin = toon(a.skin), hair = toon(a.hairColor), top = toon(a.topColor);
    const jacket = toon(a.jacketColor), pants = toon(a.pantsColor), shoes = toon(a.shoesColor);
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.add(new THREE.Mesh(geo, outline));
      parent.add(mesh);
      return mesh;
    };
    const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
    const joint = (parent: THREE.Object3D, x: number, y: number, z = 0, order: THREE.EulerOrder = 'XYZ') => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.order = order;
      parent.add(g);
      return g;
    };

    const k = 0.85 + a.build * 0.35; // épaisseur générale
    const sh = 0.2 + a.shoulders * 0.035 + a.build * 0.03; // demi-largeur d'épaules
    const hp = 0.11 + a.hips * 0.03 + a.build * 0.015; // demi-largeur de bassin
    const { thigh: lt, shin: ls, ankleH } = BODY;

    // Jambes : hanche → genou → cheville, positionnées chaque image par cinématique inverse.
    for (let i = 0; i < 2; i++) {
      const thigh = joint(this.body, 0, BODY.restHip, 0, 'ZXY');
      add(thigh, cap(0.088 * k, lt - 0.12), pants, 0, -lt / 2);
      const knee = joint(thigh, 0, -lt);
      add(knee, cap(0.07 * k, ls - 0.1), pants, 0, -ls / 2);
      const foot = joint(knee, 0, -ls);
      add(foot, new THREE.BoxGeometry(0.13 * k, 0.09, BODY.heel + BODY.toe + 0.06), shoes, 0, -ankleH + 0.045, (BODY.toe - BODY.heel) / 2);
      this.legs.push({ thigh, knee, foot });
    }
    // Bassin.
    this.pelvis.position.y = BODY.restHip;
    this.pelvis.rotation.order = 'YXZ';
    add(this.pelvis, new THREE.BoxGeometry((hp + 0.07) * 2, 0.22, 0.24 * k), pants, 0, -0.01);
    this.body.add(this.pelvis);
    // Buste (part des hanches) : torse, veste, puis épaules, bras et tête.
    this.spine.position.y = BODY.restHip;
    this.spine.rotation.order = 'YXZ';
    this.body.add(this.spine);
    const torso = new THREE.CylinderGeometry(sh, hp + 0.06, 0.5, 12);
    torso.scale(1, 1, 0.62 * k);
    add(this.spine, torso, top, 0, 0.27);
    if (a.jacket) {
      const j = new THREE.CylinderGeometry(sh + 0.035, hp + 0.09, 0.54, 12, 1, true, Math.PI * 0.12, Math.PI * 1.76);
      j.scale(1, 1, 0.68 * k);
      add(this.spine, j, jacket, 0, 0.27);
    }
    this.chest.position.y = 0.5;
    this.spine.add(this.chest);
    for (const side of [1, -1]) {
      const shoulder = joint(this.chest, side * (sh + 0.05), 0.02, 0, 'ZXY');
      add(shoulder, new THREE.SphereGeometry(0.075 * k, 10, 8), a.jacket ? jacket : top, 0, 0);
      add(shoulder, cap(0.062 * k, 0.2), a.jacket ? jacket : skin, 0, -0.15);
      const elbow = joint(shoulder, 0, -0.3);
      add(elbow, cap(0.054 * k, 0.17), a.jacket ? jacket : skin, 0, -0.12);
      add(elbow, new THREE.SphereGeometry(0.055, 10, 8), skin, 0, -0.27);
      this.arms.push({ shoulder, elbow, side });
    }
    add(this.chest, cap(0.05, 0.08), skin, 0, 0.14);
    this.head.position.set(0, 0.3, 0);
    this.head.rotation.order = 'YXZ';
    const skull = new THREE.SphereGeometry(0.135, 18, 14);
    skull.scale(0.92, 1.1, 1);
    add(this.head, skull, skin, 0, 0);
    addHair(this.head, a, hair, add);
    if (a.beard !== 'aucune') {
      const beard = new THREE.SphereGeometry(0.128, 16, 10, 0, Math.PI * 2, Math.PI * 0.55, Math.PI * 0.35);
      const m = a.beard === 'pleine' ? hair : new THREE.MeshToonMaterial({ color: new THREE.Color(a.hairColor), gradientMap: ramp, transparent: true, opacity: 0.55 });
      const b = new THREE.Mesh(beard, m);
      b.scale.set(0.96, 1.12, 1.03);
      this.head.add(b);
    }
    // Yeux (petits points sombres), pour donner une direction au regard.
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), new THREE.MeshBasicMaterial({ color: 0x2a1640 }));
      eye.position.set(side * 0.045, 0.02, 0.122);
      this.head.add(eye);
    }
    this.chest.add(this.head);

    this.body.scale.setScalar(a.height / 1.8);
    this.object.add(this.body);
    if (withRing) this.object.add(groundRing());
  }

  update(dt: number, speed: number): void {
    // La rotation du corps se lit sur l'objet (le jeu l'oriente) : les pieds posés compensent.
    const yaw = this.object.rotation.y;
    let dYaw = this.lastYaw === null ? 0 : yaw - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = yaw;
    if (dt <= 0) return;
    const pose = this.gait.update(dt, speed, dYaw);
    this.applyPose(pose);
  }

  private applyPose(p: GaitPose): void {
    const { thigh: l1, shin: l2 } = BODY;
    this.pelvis.position.set(p.hipX, p.hipY, 0);
    this.pelvis.rotation.set(0, p.pelvisYaw, p.pelvisRoll);
    this.spine.position.set(p.hipX, p.hipY, 0);
    this.spine.rotation.set(p.spinePitch, p.spineYaw, p.spineRoll);
    this.chest.scale.set(1 + p.breath * 0.012, 1, 1 + p.breath * 0.018);
    this.head.rotation.set(p.headPitch, p.headYaw, -p.spineRoll * 0.5);

    p.legs.forEach((leg, i) => {
      const { thigh, knee, foot } = this.legs[i];
      const side = i === 0 ? 1 : -1;
      // Articulation de hanche, entraînée par la rotation et la bascule du bassin.
      const jx = p.hipX + side * BODY.hipHalf * Math.cos(p.pelvisYaw);
      const jy = p.hipY + side * BODY.hipHalf * Math.sin(p.pelvisRoll);
      const jz = -side * BODY.hipHalf * Math.sin(p.pelvisYaw);
      thigh.position.set(jx, jy, jz);
      const rx = leg.ankle.x - jx, ry = leg.ankle.y - jy, rz = leg.ankle.z - jz;
      // Cinématique inverse à deux segments : le genou plie toujours vers l'avant.
      const ab = Math.atan2(rx, -ry);
      const down = Math.hypot(rx, ry);
      const d = THREE.MathUtils.clamp(Math.hypot(down, rz), 0.25, l1 + l2 - 1e-4);
      const phi = Math.atan2(rz, down);
      const beta = Math.acos(THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
      const kneeBend = Math.PI - Math.acos(THREE.MathUtils.clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
      const alpha = phi + beta;
      thigh.rotation.set(-alpha, leg.yaw * 0.8, ab);
      knee.rotation.x = kneeBend;
      foot.rotation.x = leg.pitch + alpha - kneeBend;
    });
    p.arms.forEach((arm, i) => {
      const { shoulder, elbow, side } = this.arms[i];
      // Les bras sont attachés au buste : on retire sa propre inclinaison pour qu'ils pendent naturellement.
      shoulder.rotation.set(-arm.pitch + p.spinePitch * 0.6, 0, side * arm.roll);
      elbow.rotation.x = -arm.elbow;
    });
  }
}

type AddFn = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z?: number) => THREE.Mesh;

function addHair(head: THREE.Group, a: Appearance, hair: THREE.Material, add: AddFn): void {
  const dome = (r: number, cut = 0.5) => new THREE.SphereGeometry(r, 18, 12, 0, Math.PI * 2, 0, Math.PI * cut);
  // Les coupes récentes reprennent la forme la plus proche pour ce personnage simple.
  const near: Partial<Record<Appearance['hairStyle'], Appearance['hairStyle']>> = { degrade: 'rase', tresses: 'long', chignon: 'queue' };
  const style: Appearance['hairStyle'] = near[a.hairStyle] ?? a.hairStyle;
  switch (style) {
    case 'rase':
      add(head, dome(0.14, 0.42), hair, 0, 0.015, -0.005).scale.set(0.93, 1.1, 1.01);
      break;
    case 'court':
      add(head, dome(0.148, 0.45), hair, 0, 0.03, -0.01).scale.set(0.95, 1.05, 1.02);
      break;
    case 'boucles':
      add(head, dome(0.15, 0.45), hair, 0, 0.03, -0.01).scale.set(0.95, 1.05, 1.02);
      for (let i = 0; i < 9; i++) {
        const t = (i / 9) * Math.PI * 2;
        add(head, new THREE.SphereGeometry(0.045, 8, 6), hair, Math.cos(t) * 0.07, 0.13, Math.sin(t) * 0.07 - 0.01);
      }
      break;
    case 'afro':
      add(head, new THREE.SphereGeometry(0.21, 16, 12), hair, 0, 0.09, -0.04);
      break;
    case 'queue': {
      add(head, dome(0.148, 0.5), hair, 0, 0.02, -0.01).scale.set(0.95, 1.08, 1.02);
      const tail = add(head, new THREE.CapsuleGeometry(0.045, 0.2, 4, 8), hair, 0, -0.02, -0.17);
      tail.rotation.x = 0.5;
      break;
    }
    case 'long':
      add(head, dome(0.15, 0.55), hair, 0, 0.02, -0.01).scale.set(0.97, 1.08, 1.04);
      add(head, new THREE.BoxGeometry(0.28, 0.34, 0.08), hair, 0, -0.14, -0.09);
      break;
  }
}

/** Halo au sol et flèche de direction, pour repérer le joueur. */
function groundRing(): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.05, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.45, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.03, 1.25);
  g.add(ring, arrow);
  return g;
}

// ---------------------------------------------------------------------------
// Modèle 3D détaillé (glTF / GLB, riggé et animé).
// ---------------------------------------------------------------------------

/** Mots-clés reconnus dans les noms d'animations du fichier GLB. */
const CLIP_KEYS = {
  idle: ['idle', 'repos', 'stand'],
  walk: ['walk', 'marche'],
  run: ['run', 'course', 'sprint'],
  aim: ['aim', 'visee', 'pistol', 'shoot'],
} as const;
type ClipName = keyof typeof CLIP_KEYS;

export type GltfOptions = {
  /** Taille du personnage en mètres (le modèle est mis à l'échelle). */
  height?: number;
  /** Convertit les matériaux en cel-shading + contour (style illustré). */
  illustrated?: boolean;
  /** Vitesses (m/s) où l'animation de marche / course joue à vitesse normale. */
  walkSpeed?: number;
  runSpeed?: number;
};

export class GltfCharacter implements CharacterRig {
  readonly object = new THREE.Group();
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Partial<Record<ClipName, THREE.AnimationAction>> = {};
  private current: ClipName | null = null;
  private readonly model: THREE.Object3D;
  private readonly baseScale: number;
  /** Pièces du modèle (corps, coiffures, vêtements) par nom, et leurs matériaux. */
  private readonly parts = new Map<string, THREE.Mesh>();
  private body: THREE.Mesh | null = null;
  private baseWeights: number[] = [];
  aiming = false;
  private readonly driver: SkeletonDriver | null;
  private readonly shoes: THREE.MeshStandardMaterial | null;
  private readonly gait = new Gait();
  private lastYaw: number | null = null;

  private constructor(model: THREE.Object3D, clips: THREE.AnimationClip[], private readonly opts: Required<GltfOptions>) {
    // Mise à l'échelle et pieds au sol.
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = box.max.y - box.min.y || 1;
    const s = opts.height / h;
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s;
    this.model = model;
    this.baseScale = s;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.outline) return;
      const key = m.name.replace(/^Human[._]?/, '').toLowerCase() || 'body';
      if (!this.parts.has(key)) this.parts.set(key, m);
      if (m.morphTargetDictionary && Object.keys(m.morphTargetDictionary).length && !this.body) {
        this.body = m;
        this.baseWeights = [...(m.morphTargetInfluences ?? [])];
      }
    });
    this.object.add(model, groundRing());
    console.info('[IRL] Modèle : hauteur d’origine', h.toFixed(3), '→ échelle', s.toFixed(3));

    if (opts.illustrated) illustrate(model, s);
    else realistic(model, s);
    this.shoes = model.getObjectByName('footL') ? addSneakers(model) : null;

    // Mouvements procéduraux (moteur de démarche) si le squelette est reconnu ; sinon animations du fichier.
    this.object.updateMatrixWorld(true);
    this.driver = SkeletonDriver.tryCreate(model, this.object);
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of clips) {
      const n = clip.name.toLowerCase();
      for (const key of Object.keys(CLIP_KEYS) as ClipName[]) {
        if (!this.actions[key] && CLIP_KEYS[key].some((k) => n.includes(k))) this.actions[key] = this.mixer.clipAction(clip);
      }
    }
    if (!this.actions.idle && clips[0]) this.actions.idle = this.mixer.clipAction(clips[0]);
    this.play('idle', 0);
  }

  /**
   * Applique l'apparence du joueur au modèle détaillé :
   * traits (formes du visage et du corps), couleur de peau, taille, corpulence, coiffure.
   */
  applyAppearance(a: Appearance): void {
    // Taille et corpulence.
    const k = a.height / this.opts.height;
    const w = 0.92 + a.build * 0.16;
    this.model.scale.set(this.baseScale * k * w, this.baseScale * k, this.baseScale * k * w);
    this.driver?.measure();
    // Traits : les formes MakeHuman « $fe » (féminines) et « $ma » (masculines).
    const body = this.body;
    if (body?.morphTargetDictionary && body.morphTargetInfluences) {
      for (const [name, i] of Object.entries(body.morphTargetDictionary)) {
        const base = this.baseWeights[i] ?? 0;
        if (name.includes('$fe')) body.morphTargetInfluences[i] = base * (1 - a.traits) * 2;
        else if (name.includes('$ma')) body.morphTargetInfluences[i] = base * a.traits * 2;
      }
    }
    // Couleur de peau : la texture de base est une peau claire, on la teinte.
    if (body) tint(body, a.skin, SKIN_TEXTURE_AVG);
    // Coiffure : on montre la pièce la plus proche du choix du joueur.
    const hairParts = [...this.parts.keys()].filter((n) => HAIR_PART_NAMES.some((h) => n.startsWith(h)));
    const wanted = HAIR_FOR_STYLE[a.hairStyle].find((h) => hairParts.some((n) => n.startsWith(h)));
    for (const n of hairParts) {
      const part = this.parts.get(n)!;
      part.visible = !!wanted && n.startsWith(wanted);
      if (part.visible) tint(part, a.hairColor, HAIR_TEXTURE_AVG);
    }
    // Vêtements : couleur du haut (ou de la veste) et du bas.
    for (const part of this.parts.values()) {
      const u = part.userData.recolor as { uTop: { value: THREE.Color }; uBottom: { value: THREE.Color } } | undefined;
      if (!u) continue;
      u.uTop.value.set(a.outfit === 'chemise' && a.jacket ? a.jacketColor : a.topColor);
      u.uBottom.value.set(a.pantsColor);
    }
    // Musculature (forme « muscle » du corps et des vêtements) selon la corpulence.
    for (const part of this.parts.values()) {
      const i = part.morphTargetDictionary?.muscle;
      if (i !== undefined && part.morphTargetInfluences) part.morphTargetInfluences[i] = 0.15 + a.build * 0.85;
      const u = part.userData.recolor as { uTank: { value: number } } | undefined;
      if (u) u.uTank.value = a.outfit === 'debardeur' ? 1 : 0;
    }
    this.shoes?.color.set(a.shoesColor);
    // Sourcils de la couleur des cheveux.
    for (const [n, part] of this.parts) if (n.startsWith('eyebrow')) tint(part, a.hairColor, HAIR_TEXTURE_AVG);
  }

  /** Liste des animations trouvées (utile pour vérifier un nouveau modèle). */
  get availableClips(): string[] {
    return Object.keys(this.actions);
  }

  static async load(url: string, options: GltfOptions = {}): Promise<GltfCharacter> {
    const gltf = await new GLTFLoader().loadAsync(url);
    const model = SkeletonUtils.clone(gltf.scene);
    return new GltfCharacter(model, gltf.animations, {
      height: options.height ?? 1.8,
      illustrated: options.illustrated ?? true,
      walkSpeed: options.walkSpeed ?? 1.6,
      runSpeed: options.runSpeed ?? 5.5,
    });
  }

  /** Phase commune marche/course (0..1) : les pieds restent synchronisés pendant le fondu. */
  private phase = 0;
  private locoStarted = false;
  private smoothSpeed = 0;

  /**
   * Locomotion fondue : repos, marche et course jouent ensemble, avec des poids qui suivent la vitesse.
   * Pas de bascule brusque d'une animation à l'autre, et la cadence des pas colle à la vitesse réelle.
   */
  update(dt: number, speed: number): void {
    if (this.driver && !this.aiming) {
      const yaw = this.object.rotation.y;
      let dYaw = this.lastYaw === null ? 0 : yaw - this.lastYaw;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
      this.lastYaw = yaw;
      if (dt > 0) this.driver.apply(this.gait.update(dt, speed, dYaw));
      return;
    }
    const { idle, walk, run, aim } = this.actions;
    if (this.aiming && aim) {
      if (this.locoStarted) {
        this.locoStarted = false;
        for (const a of [idle, walk, run]) a?.fadeOut(0.25);
      }
      this.play('aim', 0.25);
      this.mixer.update(dt);
      return;
    }
    if (!walk || !run || !idle) {
      // Modèle incomplet : ancien comportement par paliers.
      let next: ClipName = 'idle';
      if (speed > 3.2 && run) next = 'run';
      else if (speed > 0.3) next = walk ? 'walk' : run ? 'run' : 'idle';
      this.play(next, 0.25);
      this.mixer.update(dt);
      return;
    }
    if (!this.locoStarted) {
      this.locoStarted = true;
      this.current = null;
      this.mixer.stopAllAction();
      for (const a of [idle, walk, run]) a.reset().setEffectiveWeight(0).play();
      idle.setEffectiveWeight(1);
      walk.timeScale = run.timeScale = 0; // la phase est pilotée à la main
    }
    // Vitesse lissée (évite qu'un à-coup de vitesse se voie dans les jambes).
    this.smoothSpeed += (speed - this.smoothSpeed) * Math.min(1, dt * 10);
    const v = this.smoothSpeed;
    const sm = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const move = sm(0.05, 0.9, v);
    const r = sm(this.opts.walkSpeed * 1.15, this.opts.runSpeed * 0.75, v);
    idle.setEffectiveWeight(1 - move);
    walk.setEffectiveWeight(move * (1 - r));
    run.setEffectiveWeight(move * r);
    // Cadence : cycles par seconde, interpolée entre celle de la marche et celle de la course.
    const wd = walk.getClip().duration, rd = run.getClip().duration;
    const walkRate = Math.max(0.5, v / this.opts.walkSpeed) / wd;
    const runRate = Math.max(0.6, v / this.opts.runSpeed) / rd;
    this.phase = (this.phase + dt * (walkRate + (runRate - walkRate) * r) * (move > 0.01 ? 1 : 0)) % 1;
    walk.time = this.phase * wd;
    run.time = this.phase * rd;
    idle.timeScale = 1;
    this.mixer.update(dt);
  }

  private play(name: ClipName, fade: number): void {
    if (this.current === name) return;
    const next = this.actions[name];
    if (!next) return;
    const prev = this.current ? this.actions[this.current] : undefined;
    next.reset().setEffectiveWeight(1).fadeIn(fade).play();
    prev?.fadeOut(fade);
    this.current = name;
  }

  dispose(): void {
    this.mixer.stopAllAction();
  }
}

/** Couleur moyenne des textures MakeHuman de base (pour teinter sans tout assombrir). */
const SKIN_TEXTURE_AVG = new THREE.Color(0.807, 0.625, 0.517);
const HAIR_TEXTURE_AVG = new THREE.Color(0.35, 0.27, 0.2);
const HAIR_PART_NAMES = ['afro', 'short', 'bob', 'long', 'braid', 'ponytail'];
const HAIR_FOR_STYLE: Record<Appearance['hairStyle'], string[]> = {
  rase: ['short'],
  court: ['short', 'bob'],
  boucles: ['afro', 'short'],
  afro: ['afro'],
  queue: ['ponytail', 'braid', 'long', 'bob'],
  long: ['long', 'bob', 'braid'],
  degrade: ['short'],
  tresses: ['braid', 'long', 'bob'],
  chignon: ['ponytail', 'bob', 'short'],
};
const CLOTHES_PART_NAMES = ['suit', 'shirt', 'pants', 'jeans', 'tshirt', 'jacket', 'dress', 'hoodie'];

/**
 * Vêtement recolorable : la texture est passée en niveaux de gris (on garde plis et coutures),
 * puis teintée avec la couleur du haut au-dessus de la taille, et celle du bas en dessous.
 */
function makeRecolorable(mesh: THREE.Mesh): void {
  const mat = mesh.material as THREE.MeshToonMaterial | THREE.MeshStandardMaterial;
  const uniforms = {
    uTop: { value: new THREE.Color('#fff4ea') },
    uBottom: { value: new THREE.Color('#2d2a5a') },
    uWaist: { value: 0.93 },
    uTank: { value: 0 },
  };
  addPatch(mat, 'tissu', (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vBind;\nvoid main() {\n  vBind = position;')
      // Tissu légèrement gonflé : la peau ne traverse jamais, même musclée ou en mouvement.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(objectNormal) * 0.005;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform vec3 uTop;\nuniform vec3 uBottom;\nuniform float uWaist;\nuniform float uTank;\nvarying vec3 vBind;\nvoid main() {
        if (uTank > 0.5 && vBind.y > uWaist + 0.05 && ${TANK_CUT}) discard;`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        float shade = clamp(0.35 + lum * 1.6, 0.0, 1.15);
        // Débardeur : tissu uni (on estompe boutons et poches de la chemise d'origine).
        shade = mix(shade, 1.0, (uTank > 0.5 && vBind.y > uWaist + 0.02) ? 0.65 : 0.45);
        diffuseColor.rgb = mix(uBottom, uTop, smoothstep(uWaist - 0.02, uWaist + 0.02, vBind.y)) * shade;`,
      );
  });
  mat.color.set(0xffffff);
  mesh.userData.recolor = uniforms;
}

/**
 * Découpe du débardeur dans la chemise (coordonnées de la pose de repos, en A, regard vers +z) :
 * manches et épaules retirées, bretelles gardées, encolure dégagée.
 */
const TANK_CUT = `(
  abs(vBind.x) > 0.178 ||
  length(vec2((abs(vBind.x) - 0.2) / 0.085, (vBind.y - 1.29) / 0.13)) < 1.0 ||
  length(vec2(vBind.x / 0.085, (vBind.y - 1.40) / (vBind.z > 0.0 ? 0.15 : 0.08))) < 1.0
)`;

/**
 * Peau du modèle détaillé : un peu reculée en profondeur pour que les vêtements gagnent toujours
 * (la peau sous les habits est gardée pour la tenue débardeur), pieds masqués sous les baskets.
 */
function prepareSkin(mesh: THREE.Mesh): void {
  const mat = mesh.material as THREE.MeshStandardMaterial;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = 2;
  mat.polygonOffsetUnits = 4;
  addPatch(mat, 'peau', (shader) => {
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vBind;\nvoid main() {\n  vBind = position;');
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'varying vec3 vBind;\nvoid main() {\n  if (vBind.y < 0.11) discard;');
  });
}

type Patch = (shader: THREE.WebGLProgramParametersWithUniforms) => void;
/**
 * Plusieurs retouches de shader sur un même matériau, appliquées dans l'ordre.
 * La clé de cache distingue les combinaisons (sinon Three.js réutiliserait le mauvais programme).
 */
function addPatch(mat: THREE.Material, name: string, patch: Patch): void {
  const list = ((mat.userData.patches as { name: string; patch: Patch }[] | undefined) ??= []);
  list.push({ name, patch });
  mat.onBeforeCompile = (shader) => list.forEach((p) => p.patch(shader));
  mat.customProgramCacheKey = () => list.map((p) => p.name).join('+');
  mat.needsUpdate = true;
}

/**
 * Ombrage cartoon net : lumière qui enveloppe doucement les formes (pas de noirs bouchés),
 * liseré lumineux chaud sur les contours qui détache la silhouette du décor.
 */
function stylize(mat: THREE.MeshStandardMaterial, rim: number): void {
  addPatch(mat, `style${rim}`, (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `{
        vec3 nv = normalize(normal);
        float facing = clamp(dot(nv, normalize(vViewPosition)), 0.0, 1.0);
        float edge = pow(1.0 - facing, 4.0) * smoothstep(-0.2, 0.4, nv.y + 0.3);
        // Ombres adoucies : on remonte les zones sombres vers la couleur propre de la matière.
        outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.32);
        outgoingLight += vec3(1.0, 0.78, 0.7) * edge * ${rim.toFixed(2)};
        // Couleurs un peu plus franches.
        float l = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight = mix(vec3(l), outgoingLight, 1.12);
      }
      #include <opaque_fragment>`,
    );
  });
}

/** Contour d'un vêtement : découpé comme lui (débardeur), sinon on verrait le contour des manches. */
function tankOutline(ink: THREE.MeshBasicMaterial, u: { uTank: { value: number }; uWaist: { value: number } }): THREE.MeshBasicMaterial {
  const m = ink.clone();
  const base = ink.onBeforeCompile;
  m.onBeforeCompile = (shader, r) => {
    base.call(ink, shader, r);
    Object.assign(shader.uniforms, { uTank: u.uTank, uWaist: u.uWaist });
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vBind;\nvoid main() {\n  vBind = position;');
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      `uniform float uTank;\nuniform float uWaist;\nvarying vec3 vBind;\nvoid main() {\n  if (uTank > 0.5 && vBind.y > uWaist + 0.05 && ${TANK_CUT}) discard;`,
    );
  };
  m.customProgramCacheKey = () => 'contour-tissu';
  return m;
}

/** Version lissée d'une texture (grain photo retiré, couleurs et formes gardées). */
function smoothTexture(tex: THREE.Texture, blurPx: number): THREE.Texture {
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  if (!img?.width || typeof document === 'undefined') return tex;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d')!;
  g.filter = `blur(${blurPx}px)`;
  // On déborde un peu pour que le flou n'assombrisse pas les bords des îlots UV.
  g.drawImage(img, 0, 0);
  g.filter = 'none';
  g.globalAlpha = 0.35;
  g.drawImage(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = tex.colorSpace;
  t.flipY = tex.flipY;
  t.wrapS = tex.wrapS;
  t.wrapT = tex.wrapT;
  t.anisotropy = 8;
  return t;
}

/** Rendu réaliste doux : matières PBR du modèle (textures, relief des vêtements), peau satinée. */
function realistic(model: THREE.Object3D, scale: number): void {
  // Fin contour encré : silhouette lisible de loin, même sur un décor chargé.
  const ink = outlineMaterial(0.0055 / scale);
  const shells: [THREE.SkinnedMesh, THREE.Object3D][] = [];
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.metalness = 0;
    // Textures nettes même vues en biais (caméra inclinée du jeu).
    for (const t of [mat.map, mat.normalMap]) if (t) t.anisotropy = 8;
    const name = mesh.name.toLowerCase();
    if (CLOTHES_PART_NAMES.some((c) => name.includes(c))) {
      mat.roughness = 0.92;
      if (mat.normalMap) mat.normalScale.set(0.8, 0.8);
      if (mat.map) mat.map = smoothTexture(mat.map, 3);
      makeRecolorable(mesh);
      stylize(mat, 0.22);
    } else if (mesh.morphTargetDictionary && 'muscle' in mesh.morphTargetDictionary) {
      // Peau lisse : grain photo retiré, léger satiné.
      mat.roughness = 0.5;
      if (mat.map) mat.map = smoothTexture(mat.map, 4);
      prepareSkin(mesh);
      stylize(mat, 0.3);
    } else {
      mat.roughness = 0.75;
      if (mat.alphaTest === 0 && mat.transparent) {
        // Cheveux, cils, sourcils : bords nets au lieu d'un fondu qui bave.
        mat.alphaTest = 0.4;
        mat.transparent = false;
      }
      stylize(mat, 0.2);
    }
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh && !/eye|lash|brow|high-poly/.test(name) && !HAIR_PART_NAMES.some((h) => name.replace(/^human/, '').startsWith(h))) {
      const sk = mesh as THREE.SkinnedMesh;
      const recolor = mesh.userData.recolor as { uTank: { value: number }; uWaist: { value: number } } | undefined;
      const shell = new THREE.SkinnedMesh(sk.geometry, recolor ? tankOutline(ink, recolor) : ink);
      shell.frustumCulled = false;
      shell.userData.outline = true;
      // Le contour suit aussi la forme « muscle ».
      shell.morphTargetInfluences = sk.morphTargetInfluences;
      shell.morphTargetDictionary = sk.morphTargetDictionary;
      shells.push([shell, mesh]);
    }
  });
  for (const [shell, mesh] of shells) {
    // Le contour est un frère du maillage (même parent, même transformation) et partage son squelette.
    const sk = mesh as THREE.SkinnedMesh;
    sk.parent!.add(shell);
    shell.position.copy(sk.position);
    shell.quaternion.copy(sk.quaternion);
    shell.scale.copy(sk.scale);
    shell.updateMatrixWorld(true);
    shell.bind(sk.skeleton, sk.bindMatrix);
    shell.bindMode = sk.bindMode;
  }
}

/**
 * Baskets construites en code (le modèle MakeHuman est pieds nus) : semelle claire, tige colorée,
 * accrochées aux os des pieds pour suivre le déroulé du pas.
 */
function addSneakers(model: THREE.Object3D): THREE.MeshStandardMaterial {
  const upper = new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6 });
  const sole = new THREE.MeshStandardMaterial({ color: '#f4efe8', roughness: 0.8 });
  stylize(upper, 0.4);
  stylize(sole, 0.3);
  // Empreinte du pied (vue du dessus) : talon rond, avant-pied plus large, pointe arrondie.
  const outline = (w: number, l: number) => {
    const sh = new THREE.Shape();
    sh.moveTo(0, -l * 0.5);
    sh.bezierCurveTo(w * 0.55, -l * 0.5, w * 0.48, -l * 0.15, w * 0.52, l * 0.12);
    sh.bezierCurveTo(w * 0.58, l * 0.42, w * 0.3, l * 0.5, 0, l * 0.5);
    sh.bezierCurveTo(-w * 0.32, l * 0.5, -w * 0.5, l * 0.4, -w * 0.46, l * 0.12);
    sh.bezierCurveTo(-w * 0.42, -l * 0.15, -w * 0.55, -l * 0.5, 0, -l * 0.5);
    return sh;
  };
  const slab = (w: number, l: number, h: number, bevel: number) => {
    const g = new THREE.ExtrudeGeometry(outline(w, l), { depth: h, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 16 });
    g.rotateX(Math.PI / 2); // l'empreinte passe à plat, l'épaisseur vers le bas
    g.translate(0, h + bevel, 0);
    return g;
  };
  model.updateMatrixWorld(true);
  for (const s of ['L', 'R']) {
    const foot = model.getObjectByName(`foot${s}`) as THREE.Bone | undefined;
    const toe = model.getObjectByName(`toe1-1${s}`);
    if (!foot || !toe) continue;
    const ankle = foot.getWorldPosition(new THREE.Vector3());
    const tip = toe.getWorldPosition(new THREE.Vector3());
    const unit = ankle.y / 0.069; // échelle du modèle (cheville à 6,9 cm sur le modèle d'origine)
    const shoe = new THREE.Group();
    const len = 0.272 * unit, w = 0.1 * unit;
    const soleMesh = new THREE.Mesh(slab(w, len, 0.018 * unit, 0.005 * unit), sole);
    const upperGeo = slab(w * 0.86, len * 0.93, 0.036 * unit, 0.02 * unit);
    upperGeo.translate(0, 0.02 * unit, -0.006 * unit);
    const upperMesh = new THREE.Mesh(upperGeo, upper);
    // Col de la chaussure autour de la cheville.
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.043 * unit, 0.05 * unit, 0.055 * unit, 16), upper);
    collar.position.set(0, 0.075 * unit, -len * 0.27);
    shoe.add(soleMesh, upperMesh, collar);
    for (const m of [soleMesh, upperMesh, collar]) m.frustumCulled = false;
    // Centre de l'empreinte entre le talon et le bout des orteils, posé au sol, orienté vers la pointe.
    const mid = new THREE.Vector3((ankle.x + tip.x) / 2, 0, ankle.z - 0.075 * unit + len / 2);
    shoe.position.copy(mid);
    shoe.rotation.y = Math.atan2(tip.x - ankle.x, tip.z - ankle.z) * 0.6;
    model.add(shoe);
    shoe.updateMatrixWorld(true);
    foot.attach(shoe);
  }
  return upper;
}

/** Teinte un matériau texturé vers une couleur cible (multiplication, plafonnée à 1). */
function tint(mesh: THREE.Mesh, hex: string, textureAvg: THREE.Color): void {
  const mat = mesh.material as THREE.MeshToonMaterial | THREE.MeshStandardMaterial;
  if (!mat || !('color' in mat)) return;
  const target = new THREE.Color(hex);
  const c = mat.map
    ? new THREE.Color(
        Math.min(1.6, target.r / textureAvg.r),
        Math.min(1.6, target.g / textureAvg.g),
        Math.min(1.6, target.b / textureAvg.b),
      )
    : target;
  mat.color.copy(c);
}

/** Passe un modèle en style illustré : cel-shading qui garde les textures, plus un contour. */
function illustrate(model: THREE.Object3D, scale: number): void {
  const ramp = toonRamp();
  const outline = outlineMaterial(0.012 / scale);
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const src = mesh.material as THREE.MeshStandardMaterial;
    mesh.material = new THREE.MeshToonMaterial({
      color: src.color ?? new THREE.Color(0xffffff),
      map: src.map ?? null,
      normalMap: src.normalMap ?? null,
      transparent: src.transparent,
      alphaTest: src.alphaTest,
      gradientMap: ramp,
    });
    mesh.frustumCulled = false;
    if (CLOTHES_PART_NAMES.some((c) => mesh.name.toLowerCase().includes(c))) makeRecolorable(mesh);
    const skinned = mesh as THREE.SkinnedMesh;
    const shell = skinned.isSkinnedMesh
      ? (() => {
          const sm = new THREE.SkinnedMesh(skinned.geometry, outline);
          sm.bind(skinned.skeleton, skinned.bindMatrix);
          return sm;
        })()
      : new THREE.Mesh(mesh.geometry, outline);
    shell.frustumCulled = false;
    shell.userData.outline = true;
    mesh.add(shell);
  }
}
