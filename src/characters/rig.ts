import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Un personnage affichable : un objet 3D (1 unité = 1 m, regarde vers +z) et son animation. */
export interface CharacterRig {
  readonly object: THREE.Object3D;
  /** dt en secondes, speed en m/s. */
  update(dt: number, speed: number): void;
  dispose?(): void;
}

const INK = 0x2a1640;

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
function outlineMaterial(thickness: number): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\ntransformed += normalize(objectNormal) * ${thickness.toFixed(4)};`,
    );
  };
  return m;
}

// ---------------------------------------------------------------------------
// Personnage provisoire, construit en code.
// ---------------------------------------------------------------------------
export class ProceduralCharacter implements CharacterRig {
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private walk = 0;

  constructor() {
    const ramp = toonRamp();
    const outline = outlineMaterial(0.02);
    const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: ramp });
    const skin = toon(0xd99a6c), hair = toon(0x2b1b2e), jacket = toon(0x1fb5a8);
    const tee = toon(0xfff4ea), pants = toon(0x2d2a5a), shoes = toon(0xff8a3d);
    const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.add(new THREE.Mesh(geo, outline));
      this.body.add(mesh);
    };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    part(box(0.2, 0.12, 0.32), shoes, -0.12, 0.06, 0.04);
    part(box(0.2, 0.12, 0.32), shoes, 0.12, 0.06, 0.04);
    part(box(0.19, 0.78, 0.21), pants, -0.12, 0.5);
    part(box(0.19, 0.78, 0.21), pants, 0.12, 0.5);
    part(box(0.5, 0.62, 0.26), tee, 0, 1.2);
    part(box(0.2, 0.64, 0.3), jacket, -0.2, 1.21);
    part(box(0.2, 0.64, 0.3), jacket, 0.2, 1.21);
    part(box(0.15, 0.6, 0.17), jacket, -0.37, 1.2);
    part(box(0.15, 0.6, 0.17), jacket, 0.37, 1.2);
    part(new THREE.SphereGeometry(0.19, 16, 12), skin, 0, 1.74);
    part(new THREE.SphereGeometry(0.2, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.78, -0.02);
    this.object.add(this.body, groundRing());
  }

  update(dt: number, speed: number): void {
    this.walk = speed > 0.3 ? this.walk + dt * (4 + speed * 0.6) : 0;
    this.body.position.y = Math.abs(Math.sin(this.walk * 2)) * 0.08;
    this.body.rotation.x = Math.min(0.25, speed * 0.015); // se penche en courant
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
  aiming = false;

  private constructor(model: THREE.Object3D, clips: THREE.AnimationClip[], private readonly opts: Required<GltfOptions>) {
    // Mise à l'échelle et pieds au sol.
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model, true);
    const h = box.max.y - box.min.y || 1;
    const s = opts.height / h;
    model.scale.setScalar(s);
    model.position.y = -box.min.y * s;
    this.object.add(model, groundRing());
    console.info('[IRL] Modèle : hauteur d’origine', h.toFixed(3), '→ échelle', s.toFixed(3));

    if (opts.illustrated) illustrate(model, s);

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

  update(dt: number, speed: number): void {
    let next: ClipName = 'idle';
    if (this.aiming && this.actions.aim) next = 'aim';
    else if (speed > 3.2 && this.actions.run) next = 'run';
    else if (speed > 0.3) next = this.actions.walk ? 'walk' : this.actions.run ? 'run' : 'idle';
    this.play(next, 0.25);
    const a = this.current ? this.actions[this.current] : undefined;
    if (a) {
      if (next === 'run') a.timeScale = Math.min(2.2, Math.max(0.8, speed / this.opts.runSpeed));
      else if (next === 'walk') a.timeScale = Math.min(1.8, Math.max(0.6, speed / this.opts.walkSpeed));
      else a.timeScale = 1;
    }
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
    const skinned = mesh as THREE.SkinnedMesh;
    const shell = skinned.isSkinnedMesh
      ? (() => {
          const sm = new THREE.SkinnedMesh(skinned.geometry, outline);
          sm.bind(skinned.skeleton, skinned.bindMatrix);
          return sm;
        })()
      : new THREE.Mesh(mesh.geometry, outline);
    shell.frustumCulled = false;
    mesh.add(shell);
  }
}
