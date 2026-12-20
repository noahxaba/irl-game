import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_APPEARANCE, type Appearance } from './appearance';
import { Gait } from './gait';
import { INK, type CharacterRig } from './rig';
import { MANNEQUIN_BONES, SkeletonDriver } from './skeletonDriver';

/**
 * Personnage stylisé (rendu cartoon lisse) pour le joueur ET tous les PNJ.
 *
 * Base : « Universal Base Characters » de Quaternius (licence CC0), corps lisse homme et femme,
 * squelette type mannequin, formes du visage réglables. Tout le reste est construit en code :
 * - vêtements = « coques » du corps légèrement gonflées et découpées en shader (t-shirt, débardeur,
 *   sweat, pantalon, short), couleurs unies ;
 * - cheveux = coque du crâne (rasé, court, bouclé, afro) + mèches modelées (queue, long) ;
 * - barbe peinte ou en volume, baskets accrochées aux pieds, fin contour encré.
 * Les mouvements viennent du moteur de démarche (gait.ts) via skeletonDriver.ts.
 */

const BASES = { m: './models/ubc_male.glb', f: './models/ubc_female.glb' } as const;
type Sex = keyof typeof BASES;
const cache = new Map<Sex, Promise<THREE.Group>>();

function loadBase(sex: Sex): Promise<THREE.Group> {
  let p = cache.get(sex);
  if (!p) {
    const loader = new GLTFLoader();
    // Repli sur une copie .json (glTF texte) pour les aperçus qui ne servent pas les .glb.
    p = loader
      .loadAsync(BASES[sex])
      .catch(() => loader.loadAsync(BASES[sex].replace(/\.glb$/, '.json')))
      .then((g) => g.scene);
    cache.set(sex, p);
  }
  return p;
}

const ready = new Map<Sex, THREE.Group>();
/** Charge les deux corps de base (une fois) ; ensuite les personnages se créent sans attendre. */
export async function preloadStylized(): Promise<void> {
  const [m, f] = await Promise.all([loadBase('m'), loadBase('f')]);
  ready.set('m', m);
  ready.set('f', f);
}
export function stylizedReady(): boolean {
  return ready.size === 2;
}

/** Repères du corps en pose de repos (T), en mètres, lus sur le squelette. */
type Marks = {
  pelvisY: number;
  waistY: number;
  neckY: number;
  headY: number;
  headZ: number;
  browY: number;
  crownY: number;
  /** Demi-largeur du crâne et arrière du crâne (z), pour poser les cheveux. */
  skullX: number;
  skullBackZ: number;
  shoulderX: number;
  elbowX: number;
  wristX: number;
  armY: number;
  kneeY: number;
  ankleY: number;
};

function marks(model: THREE.Object3D, browY: number, body: THREE.SkinnedMesh): Marks {
  // Sommet, largeur et arrière du crâne lus sur les sommets du corps (pose de repos).
  const pos = body.geometry.attributes.position;
  let crownY = 0;
  for (let i = 0; i < pos.count; i++) crownY = Math.max(crownY, pos.getY(i));
  let skullX = 0, skullBackZ = 0;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > crownY - 0.15 && y < crownY - 0.08) {
      skullX = Math.max(skullX, Math.abs(pos.getX(i)));
      skullBackZ = Math.min(skullBackZ, pos.getZ(i));
    }
  }
  model.updateMatrixWorld(true);
  const p = (n: string) => model.getObjectByName(n)!.getWorldPosition(new THREE.Vector3());
  return {
    pelvisY: p('pelvis').y,
    waistY: p('spine_01').y,
    neckY: p('neck_01').y,
    headY: p('Head').y,
    headZ: p('Head').z,
    browY,
    crownY,
    skullX,
    skullBackZ,
    shoulderX: p('upperarm_l').x,
    elbowX: p('lowerarm_l').x,
    wristX: p('hand_l').x,
    armY: p('upperarm_l').y,
    kneeY: p('calf_l').y,
    ankleY: p('foot_l').y,
  };
}

type Uniforms = Record<string, { value: unknown }>;

/** Ajoute à un shader standard : position de repos (vBind), gonflement, découpe. */
function shellShader(shader: THREE.WebGLProgramParametersWithUniforms, u: Uniforms, inflate: string, keep: string, extraFrag = ''): void {
  Object.assign(shader.uniforms, u);
  const decl = Object.keys(u)
    .map((k) => `uniform ${typeof (u[k].value) === 'number' ? 'float' : (u[k].value as THREE.Color).isColor ? 'vec3' : 'vec4'} ${k};`)
    .join('\n');
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', `${decl}\nvarying vec3 vBind;\nvoid main() {\n  vBind = position;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed += normalize(objectNormal) * (${inflate});`);
  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    `${decl}\nvarying vec3 vBind;\nvoid main() {\n  if (!(${keep})) discard;\n${extraFrag}`,
  );
}

/** Ombrage cartoon net : ombres adoucies, liseré chaud sur les bords, couleurs franches. */
function stylize(shader: THREE.WebGLProgramParametersWithUniforms, rim: number): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `{
      vec3 nv = normalize(normal);
      float facing = clamp(dot(nv, normalize(vViewPosition)), 0.0, 1.0);
      float edge = pow(1.0 - facing, 4.0) * smoothstep(-0.2, 0.4, nv.y + 0.3);
      outgoingLight = max(outgoingLight, diffuseColor.rgb * 0.34);
      outgoingLight += vec3(1.0, 0.8, 0.72) * edge * ${rim.toFixed(2)};
      float l = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
      outgoingLight = mix(vec3(l), outgoingLight, 1.1);
    }
    #include <opaque_fragment>`,
  );
}

/** Zones des vêtements et des cheveux, en GLSL (coordonnées de repos, uniformes de repères). */
const GLSL_ZONES = {
  top: `(
    vBind.y > mix(uPelvisY, uWaistY, 0.3) &&
    (
      (abs(vBind.x) <= uShoulderX + 0.01 && vBind.y < uNeckY - 0.03 + 0.07 * smoothstep(0.055, 0.13, abs(vBind.x)) - (vBind.z > 0.0 ? 0.035 * (1.0 - smoothstep(0.0, 0.09, abs(vBind.x))) : 0.0)) ||
      (abs(vBind.x) > uShoulderX && abs(vBind.x) < uSleeveX && vBind.y > uArmY - 0.16)
    ) &&
    !(uTank > 0.5 && abs(vBind.x) > uShoulderX - 0.085 && vBind.y > uArmY - 0.13 && abs(vBind.x) > 0.095)
  )`,
  bottom: `(vBind.y < uWaistY + 0.02 && vBind.y > uHemY && abs(vBind.x) < 0.3)`,
  hair: `(
    vBind.y > mix(uHeadY - 0.02, uBrowY + 0.055, smoothstep(uHeadZ - 0.02, uHeadZ + 0.09, vBind.z)) - (abs(vBind.x) > 0.075 ? 0.03 : 0.0) &&
    vBind.y > uHeadY - 0.06 && (vBind.y > uHeadY + 0.01 || abs(vBind.x) < 0.062) && abs(vBind.x) < 0.1 && vBind.z > uHeadZ - 0.13
  )`,
  beard: `(vBind.y < uBrowY - 0.06 && vBind.y > uHeadY - 0.07 && vBind.z > uHeadZ + 0.03 && abs(vBind.x) < 0.075 &&
    !(vBind.y > uBrowY - 0.105 && abs(vBind.x) < 0.028))`,
};

/** Épaisseur de chevelure par coiffure (m) et relief (boucles). */
const HAIR_SHAPE: Record<Appearance['hairStyle'], { thick: number; bumps: number }> = {
  rase: { thick: 0.0025, bumps: 0 },
  court: { thick: 0.006, bumps: 0 },
  boucles: { thick: 0.008, bumps: 0 },
  afro: { thick: 0.01, bumps: 0 },
  queue: { thick: 0.005, bumps: 0 },
  long: { thick: 0.006, bumps: 0 },
};

export class StylizedCharacter implements CharacterRig {
  readonly object = new THREE.Group();
  private model: THREE.Object3D | null = null;
  private driver: SkeletonDriver | null = null;
  private readonly gait = new Gait();
  private lastYaw: number | null = null;
  private sex: Sex | null = null;
  private body: THREE.SkinnedMesh | null = null;
  private skinU: Uniforms = {};
  private topU: Uniforms = {};
  private bottomU: Uniforms = {};
  private hairU: Uniforms = {};
  private beardU: Uniforms = {};
  private beardMeshes: THREE.Object3D[] = [];
  private shoeMat = new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6 });
  private extraHair: THREE.Object3D | null = null;

  /** Les corps de base doivent être chargés (preloadStylized) avant de créer un personnage. */
  constructor(a: Appearance = DEFAULT_APPEARANCE, private readonly withRing = true) {
    this.build(a);
  }

  static async create(a: Appearance = DEFAULT_APPEARANCE, withRing = true): Promise<StylizedCharacter> {
    await preloadStylized();
    return new StylizedCharacter(a, withRing);
  }

  private build(a: Appearance): void {
    const sex: Sex = a.traits < 0.5 ? 'f' : 'm';
    const base = ready.get(sex);
    if (!base) throw new Error('Corps de base non chargé');
    if (this.model) this.object.remove(this.model);
    this.object.clear();
    this.sex = sex;
    const model = SkeletonUtils.clone(base);
    this.model = model;
    let body = null as THREE.SkinnedMesh | null;
    let browY = 1.7;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = false;
      m.material = (m.material as THREE.MeshStandardMaterial).clone();
      if (/^super/i.test(m.name)) body = m;
      if (/brow/i.test(m.name)) {
        m.geometry.computeBoundingBox();
        browY = m.geometry.boundingBox!.min.y;
      }
    });
    if (!body) throw new Error('Corps introuvable dans le modèle');
    this.body = body;
    const mk = marks(model, browY, body);
    const common = {
      uPelvisY: { value: mk.pelvisY },
      uWaistY: { value: mk.waistY },
      uNeckY: { value: mk.neckY },
      uHeadY: { value: mk.headY },
      uHeadZ: { value: mk.headZ },
      uBrowY: { value: mk.browY },
      uShoulderX: { value: mk.shoulderX },
      uArmY: { value: mk.armY },
    };

    // Peau : teinte du joueur, pieds cachés dans les baskets, barbe légère peinte.
    const skin = body.material as THREE.MeshStandardMaterial;
    this.bottomU = { ...common, uColor: { value: new THREE.Color() }, uHemY: { value: 0 } };
    this.topU = { ...common, uColor: { value: new THREE.Color() }, uSleeveX: { value: 0 }, uTank: { value: 0 } };
    skin.metalness = 0;
    skin.roughness = 0.55;
    skin.roughnessMap = null;
    this.skinU = {
      ...common,
      uSkin: { value: new THREE.Color(a.skin) },
      uStubble: { value: new THREE.Color(a.hairColor) },
      uStubbleK: { value: 0 },
      uAnkleY: { value: mk.ankleY + 0.035 },
      // Mêmes réglages que les vêtements (objets partagés) : la peau couverte n'est pas dessinée.
      uHemY: this.bottomU.uHemY,
      uSleeveX: this.topU.uSleeveX,
      uTank: this.topU.uTank,
    };
    skin.onBeforeCompile = (sh) => {
      shellShader(
        sh,
        this.skinU,
        '0.0',
        `vBind.y > uAnkleY && !${GLSL_ZONES.top} && !${GLSL_ZONES.bottom}`,
      );
      // La texture de base (peau foncée) devient un modelé en niveaux de gris, teinté à la couleur du joueur.
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        // Modelé atténué : peau lisse et nette, façon dessin animé.
        diffuseColor.rgb = uSkin * mix(1.0, clamp(0.55 + lum * 1.9, 0.6, 1.25), 0.45);
        // Barbe légère : zone aux bords fondus (pas de découpe nette sur la peau).
        float bw = smoothstep(uBrowY - 0.05, uBrowY - 0.075, vBind.y) * smoothstep(uHeadY - 0.08, uHeadY - 0.06, vBind.y)
          * smoothstep(uHeadZ + 0.015, uHeadZ + 0.045, vBind.z) * smoothstep(0.08, 0.06, abs(vBind.x))
          * (1.0 - smoothstep(0.035, 0.02, abs(vBind.x)) * smoothstep(uBrowY - 0.095, uBrowY - 0.1, vBind.y) * smoothstep(uBrowY - 0.125, uBrowY - 0.115, vBind.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, uStubble * 0.8, uStubbleK * bw);`,
      );
      stylize(sh, 0.3);
    };
    skin.customProgramCacheKey = () => 'style-peau';

    const shell = (u: Uniforms, inflate: string, keep: string, rim: number, key: string, extra = '') => {
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 });
      mat.onBeforeCompile = (sh) => {
        shellShader(sh, u, inflate, keep, extra);
        stylize(sh, rim);
      };
      mat.customProgramCacheKey = () => key;
      const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
      ink.onBeforeCompile = (sh) => shellShader(sh, u, `${inflate} + 0.0055`, keep);
      ink.customProgramCacheKey = () => key + '-contour';
      return [mat, ink] as const;
    };
    const skinned = (mat: THREE.Material) => {
      const m = new THREE.SkinnedMesh(body!.geometry, mat);
      m.morphTargetInfluences = body!.morphTargetInfluences;
      m.morphTargetDictionary = body!.morphTargetDictionary;
      body!.parent!.add(m);
      m.position.copy(body!.position);
      m.quaternion.copy(body!.quaternion);
      m.scale.copy(body!.scale);
      m.updateMatrixWorld(true);
      m.bind(body!.skeleton, body!.bindMatrix);
      m.frustumCulled = false;
      return m;
    };
    // Contour du corps (peau visible).
    const bodyInk = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
    bodyInk.onBeforeCompile = (sh) => shellShader(sh, this.skinU, '0.0055', 'vBind.y > uAnkleY');
    bodyInk.customProgramCacheKey = () => 'contour-peau';
    skinned(bodyInk);

    // Bas, puis haut par-dessus (plus gonflé).
    const [bm, bi] = shell(this.bottomU, '0.009', GLSL_ZONES.bottom, 0.2, 'bas', '');
    const [tm, ti] = shell(this.topU, '0.014', GLSL_ZONES.top, 0.22, 'haut');
    for (const [m, u] of [[bm, this.bottomU], [tm, this.topU]] as const) {
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>\n  diffuseColor.rgb = uColor;`,
        );
      };
      void u;
    }
    skinned(bi);
    skinned(bm);
    skinned(ti);
    skinned(tm);

    // Cheveux : coque du crâne, avec relief pour les boucles et l'afro.
    this.hairU = { ...common, uColor: { value: new THREE.Color() }, uThick: { value: 0.01 }, uBumps: { value: 0 } };
    const hairInflate = `uThick + uBumps * (0.5 + 0.5 * sin(position.x * 140.0) * sin(position.y * 130.0 + 1.3) * sin(position.z * 150.0 + 2.1)) + max(0.0, uThick - 0.03) * (position.y - uHeadY) * 6.0`;
    const [hm, hi] = shell(this.hairU, hairInflate, GLSL_ZONES.hair, 0.35, 'cheveux');
    const prevH = hm.onBeforeCompile;
    hm.onBeforeCompile = (sh, r) => {
      prevH.call(hm, sh, r);
      // Mèches : légères stries qui suivent le crâne, pour un aspect « peigné » cartoon.
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float strand = 0.88 + 0.12 * sin(vBind.x * 260.0 + vBind.z * 90.0) * sin(vBind.y * 60.0);
        diffuseColor.rgb = uColor * strand;`,
      );
    };
    hm.roughness = 0.6;
    skinned(hi);
    skinned(hm);
    // Barbe en volume.
    this.beardU = { ...common, uColor: { value: new THREE.Color() }, uOn: { value: 0 } };
    const [bdm, bdi] = shell(this.beardU, '0.006', `uOn > 0.5 && ${GLSL_ZONES.beard}`, 0.25, 'barbe');
    const prevB = bdm.onBeforeCompile;
    bdm.onBeforeCompile = (sh, r) => {
      prevB.call(bdm, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = uColor;');
    };
    // Barbe pleine seulement : sinon ses coques ne sont pas dessinées du tout (économie sur mobile).
    this.beardMeshes = [skinned(bdi), skinned(bdm)];

    // Sourcils et yeux : sourcils à la couleur des cheveux.
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === body) return;
      // Yeux un peu plus grands : regard plus lisible, plus « dessin animé ».
      const big = m.morphTargetDictionary?.Eyes_Large;
      if (big !== undefined && m.morphTargetInfluences) m.morphTargetInfluences[big] = 0.7;
      if (!/brow/i.test(m.name)) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.map = null;
      mat.normalMap = null;
      mat.userData.brows = true;
    });

    addSneakers(model, this.shoeMat);

    this.object.add(model);
    if (this.withRing) this.object.add(groundRing());
    this.driver = SkeletonDriver.tryCreate(model, this.object, MANNEQUIN_BONES);
    if (this.driver) this.driver.curlAxis.set(0, 0, 1);
    this.extraHair = null;
    this.style(a, mk);
  }

  private marks: Marks | null = null;

  private style(a: Appearance, mk?: Marks): void {
    if (mk) this.marks = mk;
    const m = this.marks!;
    // Taille et corpulence.
    const h = a.height / 1.8;
    const w = 0.93 + a.build * 0.14;
    this.model!.scale.set(h * w, h, h * w);
    this.driver?.measure();
    (this.skinU.uSkin.value as THREE.Color).set(a.skin);
    (this.skinU.uStubble.value as THREE.Color).set(a.hairColor);
    this.skinU.uStubbleK.value = a.beard === 'legere' ? 0.4 : 0;
    this.beardU.uOn.value = a.beard === 'pleine' ? 1 : 0;
    for (const m of this.beardMeshes) m.visible = a.beard === 'pleine';
    (this.beardU.uColor.value as THREE.Color).set(a.hairColor).multiplyScalar(0.9);
    const outfit = a.outfit === 'chemise' ? 'tshirt' : a.outfit;
    (this.topU.uColor.value as THREE.Color).set(a.topColor);
    this.topU.uTank.value = outfit === 'debardeur' ? 1 : 0;
    this.topU.uSleeveX.value = outfit === 'sweat' ? m.wristX - 0.03 : outfit === 'tshirt' ? (m.shoulderX + m.elbowX) / 2 : m.shoulderX;
    (this.bottomU.uColor.value as THREE.Color).set(a.pantsColor);
    this.bottomU.uHemY.value = a.bottom === 'short' ? m.kneeY + 0.05 : m.ankleY + 0.045;
    (this.hairU.uColor.value as THREE.Color).set(a.hairColor);
    const hs = HAIR_SHAPE[a.hairStyle];
    this.hairU.uThick.value = hs.thick;
    this.hairU.uBumps.value = hs.bumps;
    this.shoeMat.color.set(a.shoesColor);
    // Sourcils.
    this.model!.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mat?.userData?.brows) mat.color.set(a.hairColor).multiplyScalar(0.8);
    });
    // Formes du visage.
    const morph = this.body!.morphTargetDictionary!;
    const inf = this.body!.morphTargetInfluences!;
    const setM = (n: string, v: number) => {
      if (morph[n] !== undefined) inf[morph[n]] = THREE.MathUtils.clamp(v, 0, 1);
    };
    setM('Face_Round', 1 - a.face * 2);
    setM('Face_Square', a.face * 2 - 1);
    setM('Jaw_Narrow', 1 - a.jaw * 2);
    setM('Jaw_Broad', a.jaw * 2 - 1);
    setM('Nose_Wide', a.nose);
    setM('Mouth_Smile', a.smile);
    // Volume de la coiffure (mèches ou boucles), accroché à la tête.
    if (this.extraHair) this.extraHair.removeFromParent();
    this.extraHair = buildHairVolume(a, this.model!, m);
  }

  applyAppearance(a: Appearance): void {
    const sex: Sex = a.traits < 0.5 ? 'f' : 'm';

    if (sex !== this.sex) this.build(a);
    else this.style(a);
  }

  update(dt: number, speed: number): void {
    if (!this.driver) return;
    const yaw = this.object.rotation.y;
    let dYaw = this.lastYaw === null ? 0 : yaw - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = yaw;
    if (dt > 0) this.driver.apply(this.gait.update(dt, speed, dYaw));
  }
}

/** Petit hasard stable (même coiffure à chaque construction). */
const hash = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Volume de cheveux façon dessin animé : mèches lisses posées sur le crâne (court, long, queue)
 * ou boucles en grappes (bouclé, afro), fusionnées en un seul maillage avec son contour encré.
 */
function buildHairVolume(a: Appearance, model: THREE.Object3D, m: Marks): THREE.Object3D | null {
  if (a.hairStyle === 'rase') return null;
  const head = model.getObjectByName('Head');
  if (!head) return null;
  // Crâne approché par un ellipsoïde (rayons en x, y, z).
  const Ry = (m.crownY - m.browY) * 0.92;
  const Rad = new THREE.Vector3(m.skullX, Ry, Ry * 0.95);
  const C = new THREE.Vector3(0, m.crownY - Ry, m.skullBackZ + Rad.z);
  /** Point du crâne dans la direction d, décollé de `lift` le long de d. */
  const onSkull = (d: THREE.Vector3, lift: number) =>
    new THREE.Vector3(d.x * Rad.x, d.y * Rad.y, d.z * Rad.z).add(C).addScaledVector(d, lift);
  const unit = new THREE.SphereGeometry(1, 12, 9);
  const parts: THREE.BufferGeometry[] = [];
  const mat4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const put = (g: THREE.BufferGeometry, pos: THREE.Vector3, rot: THREE.Quaternion, sc: THREE.Vector3) => {
    parts.push(g.clone().applyMatrix4(mat4.compose(pos, rot, sc)));
  };
  /** Direction sur le crâne : phi depuis le sommet, theta autour (0 = devant). */
  const dir = (phi: number, theta: number) =>
    new THREE.Vector3(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta));
  /** Limite basse de la chevelure : dégage le front et le visage, descend sur les côtés et la nuque. */
  const maxPhi = (theta: number) => {
    const front = Math.cos(theta); // 1 devant, -1 derrière
    return front > 0 ? THREE.MathUtils.lerp(1.62, 0.9, front) : THREE.MathUtils.lerp(1.62, 1.95, -front);
  };
  const curly = a.hairStyle === 'boucles' || a.hairStyle === 'afro';
  if (curly) {
    // Grappes de boucles réparties régulièrement (spirale de Fibonacci) sur la calotte.
    const afro = a.hairStyle === 'afro';
    const n = afro ? 90 : 70;
    const r = afro ? 0.045 : 0.026;
    const lift = afro ? 0.03 : 0.0;
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + 0.5) / n * 1.6;
      const phi = Math.acos(THREE.MathUtils.clamp(y, -1, 1));
      const theta = i * 2.39996;
      if (phi > maxPhi(theta) + (afro ? 0.12 : 0)) continue;
      const d = dir(phi, theta);
      const rr = r * (0.8 + 0.4 * hash(i));
      const up = afro ? lift * (0.6 + 0.6 * Math.max(0, d.y)) : lift;
      put(unit, onSkull(d, up), q.identity(), new THREE.Vector3(rr, rr, rr));
    }
  } else {
    // Mèches lisses en éventail depuis le sommet, plus longues derrière pour les cheveux longs.
    const long = a.hairStyle === 'long';
    const queue = a.hairStyle === 'queue';
    // Court et queue : mèches plaquées, plus larges et plates ; long : mèches plus épaisses.
    const rows = long ? [0.25, 0.62, 0.98, 1.34, 1.7] : [0.2, 0.55, 0.9, 1.22, 1.5];
    let k = 0;
    for (const [ri, phi] of rows.entries()) {
      const count = ri === 0 ? 5 : 9 + ri * 2;
      for (let j = 0; j < count; j++) {
        k++;
        const theta = (j / count) * Math.PI * 2 + ri * 0.31 + (hash(k) - 0.5) * 0.2;
        if (phi > maxPhi(theta)) continue;
        const d = dir(phi, theta);
        // Axe long de la mèche : vers le bas de la pente (du sommet vers le bord), plaquée au crâne.
        const flow = dir(phi + 0.3, theta).sub(d).normalize();
        const side = new THREE.Vector3().crossVectors(d, flow).normalize();
        const basis = new THREE.Matrix4().makeBasis(side, d, flow);
        q.setFromRotationMatrix(basis);
        const len = (long ? 0.065 : 0.05) * (0.85 + 0.3 * hash(k + 7));
        const thick = long ? 0.016 : 0.011;
        put(unit, onSkull(d, thick * 0.3).addScaledVector(flow, len * 0.3), q, new THREE.Vector3(long ? 0.036 : 0.046, thick, len));
      }
    }
    if (long) {
      // Longues mèches derrière et sur les côtés, jusqu'aux épaules.
      for (let j = 0; j < 9; j++) {
        const theta = Math.PI + (j - 4) * 0.34;
        const d = dir(1.75, theta);
        const top = onSkull(d, 0.012);
        const lenL = 0.13 + 0.03 * hash(j + 40);
        const pos = top.clone().add(new THREE.Vector3(0, -lenL * 0.75, 0)).addScaledVector(new THREE.Vector3(d.x, 0, d.z).normalize(), 0.012);
        const yaw = Math.atan2(d.x, d.z);
        q.setFromEuler(new THREE.Euler(0, yaw, 0));
        put(unit, pos, q, new THREE.Vector3(0.045, lenL, 0.022));
      }
    }
    if (queue) {
      const tail = new THREE.CapsuleGeometry(0.032, 0.2, 6, 12);
      const knotPos = onSkull(dir(1.9, Math.PI), 0.02);
      put(unit, knotPos, q.identity(), new THREE.Vector3(0.035, 0.035, 0.035));
      q.setFromEuler(new THREE.Euler(0.35, 0, 0));
      put(tail, knotPos.clone().add(new THREE.Vector3(0, -0.12, -0.04)), q, new THREE.Vector3(1, 1, 1));
    }
  }
  if (!parts.length) return null;
  const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  const mat = new THREE.MeshStandardMaterial({ color: a.hairColor, roughness: 0.55 });
  mat.onBeforeCompile = (sh) => stylize(sh, 0.4);
  mat.customProgramCacheKey = () => 'meches';
  const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  ink.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.005;');
  };
  ink.customProgramCacheKey = () => 'meches-contour';
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, ink));
  model.add(g);
  model.updateMatrixWorld(true);
  head.attach(g);
  return g;
}

/** Baskets en code : semelle claire, tige colorée, accrochées à l'os du pied. */
function addSneakers(model: THREE.Object3D, upper: THREE.MeshStandardMaterial): void {
  const sole = new THREE.MeshStandardMaterial({ color: '#f4efe8', roughness: 0.8 });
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
    g.rotateX(Math.PI / 2);
    g.translate(0, h + bevel, 0);
    return g;
  };
  const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  model.updateMatrixWorld(true);
  for (const s of ['l', 'r']) {
    const foot = model.getObjectByName(`foot_${s}`);
    const toe = model.getObjectByName(`ball_${s}`);
    if (!foot || !toe) continue;
    const ankle = foot.getWorldPosition(new THREE.Vector3());
    const tip = toe.getWorldPosition(new THREE.Vector3());
    const len = (tip.z - ankle.z) * 1.95, w = len * 0.38;
    const shoe = new THREE.Group();
    const soleGeo = slab(w, len, 0.02, 0.006);
    const upperGeo = slab(w * 0.88, len * 0.93, 0.045, 0.022);
    upperGeo.translate(0, 0.022, -0.006);
    const collar = new THREE.CylinderGeometry(0.048, 0.056, 0.07, 16);
    collar.translate(0, 0.1, -len * 0.25);
    for (const [geo, mat] of [[soleGeo, sole], [upperGeo, upper], [collar, upper]] as const) {
      const mesh = new THREE.Mesh(geo, mat);
      const edge = new THREE.Mesh(geo, ink);
      edge.scale.setScalar(1.04);
      mesh.add(edge);
      mesh.frustumCulled = edge.frustumCulled = false;
      shoe.add(mesh);
    }
    shoe.position.set(ankle.x, 0, ankle.z - len * 0.27 + len / 2);
    model.add(shoe);
    shoe.updateMatrixWorld(true);
    foot.attach(shoe);
  }
}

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

