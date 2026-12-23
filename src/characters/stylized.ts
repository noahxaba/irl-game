import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DEFAULT_APPEARANCE, type Appearance } from './appearance';
import { Gait } from './gait';
import { INK, type CharacterRig } from './rig';
import { MANNEQUIN_BONES, SkeletonDriver } from './skeletonDriver';
import { gearKey, wearOf } from '../shop/catalog';
import { dress, type Dressed } from './costume/build';
import { loadMoves, moveSetFor, MocapAnimator } from './mocap';
import { FootLock } from './footLock';

/**
 * Personnage stylisé (rendu cartoon lisse) pour le joueur ET tous les PNJ.
 *
 * Base : « Universal Base Characters » de Quaternius (licence CC0), corps lisse homme et femme,
 * squelette type mannequin, formes du visage réglables. Tout le reste est construit en code :
 * - vêtements = vrais maillages séparés (t-shirt, débardeur, sweat, veste, pantalon, short) modelés dans
 *   Blender sur chaque corps (tools/blender/build_clothes.py) : épaisseur, ourlets nets, tissu qui tombe ;
 *   couleurs, coutures et motifs dessinés en shader ;
 * - cheveux = coque du crâne (rasé, court, bouclé, afro) + mèches modelées (queue, long) ;
 * - barbe peinte ou en volume, baskets accrochées aux pieds, fin contour encré.
 * Les mouvements viennent de clips capturés (mocap.ts), corrigés par le moteur de démarche (gait.ts) :
 * buste penché en accélérant, regard dans les virages. ?anim=procedural = ancien mouvement 100 % calculé.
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

/**
 * Vrais vêtements (maillages séparés, avec épaisseur et ourlets), fabriqués dans Blender sur chaque corps
 * par tools/blender/build_clothes.py. Leur squelette est celui du corps : on recâble seulement les numéros d'os.
 */
const CLOTHES = { m: './models/clothes_m.glb', f: './models/clothes_f.glb' } as const;
/** Pièces disponibles (noms des maillages dans le fichier). */
type Garment = 'haut_tshirt' | 'haut_debardeur' | 'haut_long' | 'veste' | 'bas_long' | 'bas_court';
const GARMENTS: Garment[] = ['haut_tshirt', 'haut_debardeur', 'haut_long', 'veste', 'bas_long', 'bas_court'];

async function loadClothes(sex: Sex, base: THREE.Group): Promise<Map<Garment, THREE.BufferGeometry>> {
  const loader = new GLTFLoader();
  const g = await loader.loadAsync(CLOTHES[sex]).catch(() => loader.loadAsync(CLOTHES[sex].replace(/\.glb$/, '.json')));
  let body: THREE.SkinnedMesh | null = null;
  base.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && /^super/i.test(o.name)) body = o as THREE.SkinnedMesh;
  });
  const order = new Map<string, number>();
  (body as THREE.SkinnedMesh | null)?.skeleton.bones.forEach((b, i) => order.set(b.name, i));
  const out = new Map<Garment, THREE.BufferGeometry>();
  g.scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !GARMENTS.includes(m.name as Garment)) return;
    const geo = m.geometry;
    // Numéros d'os du fichier -> numéros d'os du corps (même squelette, ordre éventuellement différent).
    const remap = m.skeleton.bones.map((b) => order.get(b.name) ?? 0);
    const si = geo.attributes.skinIndex;
    const idx = new Uint16Array(si.count * 4);
    for (let i = 0; i < si.count; i++) for (let k = 0; k < 4; k++) idx[i * 4 + k] = remap[si.getComponent(i, k)];
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4));
    // Face intérieure du tissu (uv.x = 1), plus sombre.
    const uv = geo.attributes.uv;
    const inner = new Float32Array(geo.attributes.position.count);
    if (uv) for (let i = 0; i < inner.length; i++) inner[i] = uv.getX(i) > 0.5 ? 1 : 0;
    geo.setAttribute('aInner', new THREE.BufferAttribute(inner, 1));
    geo.deleteAttribute('uv');
    out.set(m.name as Garment, geo);
  });
  return out;
}

const ready = new Map<Sex, THREE.Group>();
const clothes = new Map<Sex, Map<Garment, THREE.BufferGeometry>>();
const PROCEDURAL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('anim') === 'procedural';
let moves: Awaited<ReturnType<typeof loadMoves>> | null = null;
/** Charge les deux corps de base et les clips de mouvement (une fois) ; ensuite les personnages se créent sans attendre. */
export async function preloadStylized(): Promise<void> {
  const [m, f, mv] = await Promise.all([
    loadBase('m'),
    loadBase('f'),
    PROCEDURAL ? null : loadMoves().catch((e) => (console.warn('Clips de mouvement indisponibles', e), null)),
  ]);
  ready.set('m', m);
  ready.set('f', f);
  moves = mv;
  if (!clothes.size) {
    const [cm, cf] = await Promise.all([loadClothes('m', m), loadClothes('f', f)]);
    clothes.set('m', cm);
    clothes.set('f', cf);
  }
}
export function stylizedReady(): boolean {
  return ready.size === 2 && clothes.size === 2;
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
  /** Axes du buste, des jambes et des bras (pose de repos), pour lisser le tissu autour d'eux. */
  torsoZ: number;
  hipX: number;
  legZ: number;
  armZ: number;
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
    torsoZ: p('spine_02').z,
    hipX: Math.abs(p('thigh_l').x),
    legZ: p('calf_l').z,
    armZ: p('lowerarm_l').z,
  };
}

type Uniforms = Record<string, { value: unknown }>;

/**
 * Normale « tissu » : la normale du corps tirée vers celle d'un tube autour du buste, des bras ou des jambes.
 * Le vêtement ne colle plus aux muscles (pectoraux, abdos) : il tombe en surfaces lisses, comme du vrai tissu.
 */
const CLOTH_NORMAL = `vec3 clothNormal(vec3 p, vec3 n) {
  vec3 r;
  if (abs(p.x) > uShoulderX + 0.02) r = vec3(0.0, p.y - uArmY + 0.02, p.z - uArmZ);
  else if (p.y < uPelvisY - 0.06) r = vec3(p.x - sign(p.x) * uHipX, 0.0, p.z - uLegZ);
  else r = vec3(p.x * 0.75, 0.0, p.z - uTorsoZ);
  if (length(r) < 1e-4) return n;
  return normalize(mix(n, normalize(r), uSmooth));
}`;

/** Ajoute à un shader standard : position de repos (vBind), gonflement, découpe. */
function shellShader(shader: THREE.WebGLProgramParametersWithUniforms, u: Uniforms, inflate: string, keep: string, extraFrag = ''): void {
  Object.assign(shader.uniforms, u);
  const decl = Object.keys(u)
    .map((k) => `uniform ${typeof (u[k].value) === 'number' ? 'float' : (u[k].value as THREE.Color).isColor ? 'vec3' : 'vec4'} ${k};`)
    .join('\n');
  shader.vertexShader = shader.vertexShader
    .replace('void main() {', `${decl}\nvarying vec3 vBind;\nvarying vec3 vBindN;\n${'uSmooth' in u ? CLOTH_NORMAL : ''}\nvoid main() {\n  vBind = position;\n  vBindN = normal;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n  transformed += normalize(objectNormal) * (${inflate});`);
  if ('uSmooth' in u) {
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  objectNormal = clothNormal(position, objectNormal);');
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    'void main() {',
    `${decl}\nvarying vec3 vBind;\nvarying vec3 vBindN;\nvoid main() {\n  if (!(${keep})) discard;\n${extraFrag}`,
  );
}

/** Ombrage cartoon net : ombres adoucies, liseré chaud sur les bords, couleurs franches. */
function stylize(shader: THREE.WebGLProgramParametersWithUniforms, rim: number, skin = false): void {
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <opaque_fragment>',
    `{
      vec3 nv = normalize(normal);
      float facing = clamp(dot(nv, normalize(vViewPosition)), 0.0, 1.0);
      float edge = pow(1.0 - facing, 4.0) * smoothstep(-0.2, 0.4, nv.y + 0.3);
      // Peau : ombres plus chaudes et rosées (lumière qui traverse la peau), au lieu de gris.
      outgoingLight = max(outgoingLight, diffuseColor.rgb * ${skin ? 'vec3(0.46, 0.33, 0.31)' : 'vec3(0.34)'});
      outgoingLight += vec3(1.0, 0.8, 0.72) * edge * ${rim.toFixed(2)};
      float l = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
      outgoingLight = mix(vec3(l), outgoingLight, 1.1);
    }
    #include <opaque_fragment>`,
  );
}

/** Zones des vêtements et des cheveux, en GLSL (coordonnées de repos, uniformes de repères). */
const GLSL_ZONES = {
  // Peau cachée sous le haut et le bas : en retrait de 3-4 cm des ourlets des vrais vêtements (build_clothes.py),
  // pour qu'on voie la peau en regardant sous un ourlet et que rien ne traverse le tissu en mouvement.
  top: `(
    vBind.y > mix(uPelvisY, uWaistY, 0.3) + 0.04 &&
    vBind.y < uNeckY - 0.06 + 0.07 * smoothstep(0.055, 0.13, abs(vBind.x))
      - (0.035 + uTank * 0.06) * (1.0 - smoothstep(0.0, 0.09, abs(vBind.x))) * smoothstep(-0.03, 0.03, vBind.z) - uTank * 0.02 &&
    abs(vBind.x) < (uTank > 0.5
      ? mix(uShoulderX - 0.06, 0.095, smoothstep(uArmY - 0.17, uArmY - 0.05, vBind.y))
      : uSleeveX - 0.04)
  )`,
  bottom: `(vBind.y < uWaistY - 0.02 && vBind.y > uHemY + 0.04 && abs(vBind.x) < 0.3)`,
  hair: `(
    vBind.y > mix(uHeadY - 0.02, uBrowY + 0.055 + 0.012 * smoothstep(0.02, 0.06, abs(vBind.x)) * (1.0 - smoothstep(0.065, 0.08, abs(vBind.x)))
      , smoothstep(uHeadZ - 0.02, uHeadZ + 0.09, vBind.z)) - (abs(vBind.x) > 0.075 ? 0.03 : 0.0) &&
    vBind.y > uHeadY - 0.06 && (vBind.y > uHeadY + 0.01 || (abs(vBind.x) < 0.05 && vBind.z < uHeadZ - 0.06)) && abs(vBind.x) < 0.1 && vBind.z > uHeadZ - 0.13
  )`,
  // Barbe pleine (repères mesurés sur le profil du visage, en m sous les sourcils) : favoris jusqu'aux oreilles,
  // joues dégagées, moustache sous le nez, lèvres libres, gorge dégagée.
  beard: `(abs(vBind.x) < 0.084 && vBind.z > uHeadZ - 0.01 &&
    vBind.y < uBrowY - 0.058 - 0.014 * smoothstep(0.025, 0.045, abs(vBind.x)) * smoothstep(uHeadZ + 0.03, uHeadZ + 0.06, vBind.z)
      + 0.04 * (1.0 - smoothstep(uHeadZ + 0.01, uHeadZ + 0.045, vBind.z)) &&
    vBind.y > uBrowY - 0.118 &&
    (vBind.z > uHeadZ + 0.045 || vBind.y > uBrowY - 0.092) &&
    !(abs(vBind.x) < 0.028 && vBind.y < uBrowY - 0.064 && vBind.y > uBrowY - 0.082 && vBind.z > uHeadZ + 0.085))`,
};

/**
 * Agrandit l'œil et son contour (paupières) en douceur, façon dessin animé.
 * Les uniformes uEyeX/Y/Z/R/Grow doivent être déclarés par le shader.
 */
const EYE_WARP = `vec3 eyeWarp(vec3 p) {
  float sx = p.x > 0.0 ? 1.0 : -1.0;
  vec2 d = vec2(p.x - sx * uEyeX, p.y - uEyeY);
  float w = (1.0 - smoothstep(uEyeR * 0.9, uEyeR * 3.2, length(d))) * smoothstep(uEyeZ - 0.05, uEyeZ - 0.02, p.z);
  p.xy += d * uEyeGrow * w;
  return p;
}`;

const EYE_DECL = 'uniform float uEyeX; uniform float uEyeY; uniform float uEyeZ; uniform float uEyeR; uniform float uEyeGrow;';

function withEyeWarp(sh: THREE.WebGLProgramParametersWithUniforms): void {
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', `${EYE_WARP}\nvoid main() {`)
    .replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\n  transformed = eyeWarp(transformed);');
}

/** Épaisseur de chevelure par coiffure (m) et relief (boucles). */
const HAIR_SHAPE: Record<Appearance['hairStyle'], { thick: number; bumps: number }> = {
  rase: { thick: 0.0025, bumps: 0 },
  degrade: { thick: 0.0035, bumps: 0 },
  tresses: { thick: 0.007, bumps: 0 },
  chignon: { thick: 0.008, bumps: 0 },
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
  private mocap: MocapAnimator | null = null;
  private feet: FootLock | null = null;
  private lastSpeed = 0;
  private lean = 0;
  private look = 0;
  private readonly gait = new Gait();
  private lastYaw: number | null = null;
  private sex: Sex | null = null;
  private body: THREE.SkinnedMesh | null = null;
  private skinU: Uniforms = {};
  private topU: Uniforms = {};
  private bottomU: Uniforms = {};
  private hairU: Uniforms = {};
  private beardU: Uniforms = {};
  private jacketU: Uniforms = {};
  private jacketMeshes: THREE.Object3D[] = [];
  /** Vrais vêtements portés (maillage + contour), affichés selon la tenue. */
  private garments = new Map<Garment, THREE.Object3D[]>();
  private hood: THREE.Object3D | null = null;
  private shoes: THREE.Object3D[] = [];
  private shoeStyle: Appearance['shoeStyle'] | null = null;
  private beardMeshes: THREE.Object3D[] = [];
  /** Yeux dessinés en shader (iris, pupille, reflet, paupière) et sourcils mobiles. */
  /** Position et taille de l'œil (côté +x), partagées avec la peau pour agrandir l'œil en douceur. */
  private eyeGeo = { uEyeX: { value: 0.03 }, uEyeY: { value: 1.69 }, uEyeZ: { value: 0.08 }, uEyeR: { value: 0.012 }, uEyeGrow: { value: 0.24 } };
  private eyeU = {
    uIris: { value: new THREE.Color() },
    uLid: { value: 0 },
    uLidBase: { value: 0 },
    uLowLid: { value: 0 },
  };
  private browU = { uBrowC: { value: 1.7 }, uBrowUp: { value: 0 }, uBrowAngry: { value: 0 } };
  private blinkIn = 2;
  private blinkT = -1;
  private faceMeshes: THREE.Mesh[] = [];
  private shoeMat = new THREE.MeshStandardMaterial({ color: '#ff8a3d', roughness: 0.6 });
  private extraHair: THREE.Object3D | null = null;

  /** Les corps de base doivent être chargés (preloadStylized) avant de créer un personnage. */
  constructor(a: Appearance = DEFAULT_APPEARANCE, private readonly withRing = true) {
    this.build(a);
  }

  static async create(a: Appearance = DEFAULT_APPEARANCE, withRing = true): Promise<StylizedCharacter> {
    await preloadStylized();
    const c = new StylizedCharacter(a, withRing);
    c.dressUp(a);
    return c;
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
      uArmZ: { value: mk.armZ },
      uTorsoZ: { value: mk.torsoZ },
      uHipX: { value: mk.hipX },
      uLegZ: { value: mk.legZ },
      uElbowX: { value: mk.elbowX },
      uKneeY: { value: mk.kneeY },
    };

    // Peau : teinte du joueur, pieds cachés dans les baskets, barbe légère peinte.
    const skin = body.material as THREE.MeshStandardMaterial;
    // uSmooth : part de la normale « tissu » (0 = collé au corps, 1 = tube parfait).
    this.bottomU = { ...common, uColor: { value: new THREE.Color() }, uHemY: { value: 0 }, uKind: { value: 0 }, uSmooth: { value: 0.15 } };
    this.topU = { ...common, uColor: { value: new THREE.Color() }, uSleeveX: { value: 0 }, uTank: { value: 0 }, uPocket: { value: 0 }, uLong: { value: 0 }, uSmooth: { value: 0.15 } };
    skin.metalness = 0;
    skin.roughness = 0.68;
    skin.roughnessMap = null;
    this.skinU = {
      ...common,
      uSkin: { value: new THREE.Color(a.skin) },
      uStubble: { value: new THREE.Color(a.hairColor) },
      uStubbleK: { value: 0 },
      uAnkleY: { value: mk.ankleY + 0.035 },
      /** Lèvres, joues et nez teintés (0 = rien). */
      uLips: { value: 1 },
      ...this.eyeGeo,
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
        // Modelé atténué : peau lisse et nette. Sur le visage, presque pas de modelé peint (les creux sombres
        // de la texture autour des yeux faisaient des taches) : ce sont la lumière et les formes qui le donnent.
        float onFace = smoothstep(uHeadY - 0.04, uHeadY, vBind.y);
        diffuseColor.rgb = uSkin * mix(1.0, clamp(0.55 + lum * 1.9, 0.82, 1.15), mix(0.3, 0.12, onFace));
        // Lèvres (repères mesurés sur le profil du visage), joues et bout du nez légèrement rosés.
        {
          float fx = abs(vBind.x);
          float fy = vBind.y - uBrowY;
          float lipW = 0.026 * (1.0 - smoothstep(-0.064, -0.058, fy) * 0.3);
          float lips = (1.0 - smoothstep(lipW - 0.006, lipW, fx)) * smoothstep(-0.085, -0.079, fy) * (1.0 - smoothstep(-0.064, -0.059, fy))
            * smoothstep(uHeadZ + 0.085, uHeadZ + 0.095, vBind.z) * uLips;
          vec3 lipCol = uSkin * vec3(0.86, 0.56, 0.56);
          diffuseColor.rgb = mix(diffuseColor.rgb, lipCol, lips * 0.75);
          // Commissure : fine ligne plus sombre entre les lèvres.
          float line = (1.0 - smoothstep(0.0012, 0.0028, abs(fy + 0.071))) * (1.0 - smoothstep(lipW - 0.004, lipW + 0.002, fx)) * smoothstep(uHeadZ + 0.08, uHeadZ + 0.09, vBind.z);
          diffuseColor.rgb *= 1.0 - 0.35 * line * uLips;
          float cheek = (1.0 - smoothstep(0.0, 0.028, length(vec2(fx - 0.046, fy + 0.045)))) * smoothstep(uHeadZ + 0.04, uHeadZ + 0.07, vBind.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * vec3(1.0, 0.72, 0.7), cheek * 0.22 * uLips);
          float noseTip = (1.0 - smoothstep(0.0, 0.016, length(vec2(fx, fy + 0.03)))) * smoothstep(uHeadZ + 0.115, uHeadZ + 0.13, vBind.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, uSkin * vec3(1.0, 0.8, 0.78), noseTip * 0.25 * uLips);
        }
        // Barbe légère : zone aux bords fondus (pas de découpe nette sur la peau).
        float bw = smoothstep(uBrowY - 0.05, uBrowY - 0.075, vBind.y) * smoothstep(uHeadY - 0.08, uHeadY - 0.06, vBind.y)
          * smoothstep(uHeadZ + 0.015, uHeadZ + 0.045, vBind.z) * smoothstep(0.08, 0.06, abs(vBind.x))
          * (1.0 - smoothstep(0.035, 0.02, abs(vBind.x)) * smoothstep(uBrowY - 0.095, uBrowY - 0.1, vBind.y) * smoothstep(uBrowY - 0.125, uBrowY - 0.115, vBind.y));
        diffuseColor.rgb = mix(diffuseColor.rgb, uStubble * 0.8, uStubbleK * bw);`,
      );
      withEyeWarp(sh);
      stylize(sh, 0.3, true);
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
    const skinned = (mat: THREE.Material, geo?: THREE.BufferGeometry) => {
      const m = new THREE.SkinnedMesh(geo ?? body!.geometry, mat);
      if (!geo) {
        m.morphTargetInfluences = body!.morphTargetInfluences;
        m.morphTargetDictionary = body!.morphTargetDictionary;
      }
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
    bodyInk.onBeforeCompile = (sh) => {
      // Pas de contour encré à l'intérieur du visage (nez, front) : seulement sa silhouette.
      shellShader(sh, this.skinU, '0.0055', 'vBind.y > uAnkleY && !(vBind.y > uNeckY && vBind.z > uHeadZ + 0.035 && abs(vBind.x) < 0.055)');
      withEyeWarp(sh);
    };
    bodyInk.customProgramCacheKey = () => 'contour-peau';
    skinned(bodyInk);

    // Vrais vêtements : maillages à part (pas de gonflement ni de découpe en shader), face intérieure plus sombre.
    const garmentMat = (u: Uniforms, rim: number, key: string) => {
      const [mat, ink] = shell(u, '0.0', 'true', rim, key);
      const prev = mat.onBeforeCompile;
      mat.onBeforeCompile = (sh, r) => {
        prev.call(mat, sh, r);
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'attribute float aInner;\nvarying float vInner;\nvoid main() {\n  vInner = aInner;');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', 'varying float vInner;\nvoid main() {')
          .replace('#include <emissivemap_fragment>', 'diffuseColor.rgb *= mix(1.0, 0.72, vInner);\n#include <emissivemap_fragment>');
      };
      return [mat, ink] as const;
    };
    const [bm, bi] = garmentMat(this.bottomU, 0.2, 'bas');
    const [tm, ti] = garmentMat(this.topU, 0.22, 'haut');
    // Motifs dessinés en shader : poche et cordons du sweat à capuche, bandes du jogging, coutures du jean.
    const patterns: [THREE.Material, string][] = [
      [tm, `diffuseColor.rgb = uColor;
  {
    float ax = abs(vBind.x);
    bool sleeve = ax > uShoulderX;
    // Col en bord-côte (plus sombre), sauf débardeur.
    float yN = uNeckY - 0.03 + 0.008 * uLong + 0.07 * smoothstep(0.055, 0.13, ax) - 0.035 * (1.0 - smoothstep(0.0, 0.09, ax)) * smoothstep(-0.03, 0.03, vBind.z);
    if (!sleeve && uTank < 0.5 && vBind.y > yN - 0.013) diffuseColor.rgb *= 0.8 + 0.06 * step(0.5, fract(vBind.x * 180.0));
    // Ourlet du bas et bas des manches : bande repliée et surpiqûre (bord-côte sur les sweats).
    float hem = vBind.y - mix(uPelvisY, uWaistY, 0.3) + 0.025 * uLong;
    float cuff = sleeve ? uSleeveX - ax : 1.0;
    float edge = min(sleeve ? 1.0 : hem, uTank > 0.5 ? 1.0 : cuff);
    if (edge < 0.024) diffuseColor.rgb *= uLong > 0.5 ? 0.8 + 0.07 * step(0.5, fract((vBind.x + vBind.y + vBind.z) * 170.0)) : 0.9;
    else if (edge < 0.029 && uLong < 0.5 && fract((vBind.x + vBind.z) * 90.0 + vBind.y * 90.0) > 0.4) diffuseColor.rgb *= 0.78;
    // Couture d'épaule.
    if (uTank < 0.5 && abs(ax - uShoulderX - 0.004) < 0.0022) diffuseColor.rgb *= 0.82;
    // Plis : creux du coude pour les manches longues, tissu froissé au-dessus de la taille.
    if (uLong > 0.5 && sleeve) {
      float near = 1.0 - smoothstep(0.0, 0.06, abs(ax - uElbowX));
      float wav = smoothstep(0.55, 0.9, sin((ax - uElbowX) * 140.0 + vBind.z * 60.0));
      diffuseColor.rgb *= 1.0 - 0.14 * near * wav;
    }
    if (!sleeve && hem > 0.02 && hem < 0.09) diffuseColor.rgb *= 1.0 - 0.08 * smoothstep(0.6, 0.95, sin(vBind.x * 70.0 + hem * 90.0)) * (1.0 - hem / 0.09);
  }
  if (uPocket > 0.5) {
    float py = vBind.y - uPelvisY;
    bool pocket = vBind.z > 0.0 && py > 0.05 && py < 0.17 && abs(vBind.x) < 0.11 - (py - 0.05) * 0.35;
    if (pocket) diffuseColor.rgb *= 0.86;
    bool cord = vBind.z > 0.0 && abs(abs(vBind.x) - 0.028) < 0.0035 && vBind.y > uNeckY - 0.17 && vBind.y < uNeckY - 0.045;
    if (cord) diffuseColor.rgb = vec3(0.95);
    if (cord && vBind.y < uNeckY - 0.16) diffuseColor.rgb = vec3(0.7);
  }`],
      [bm, `diffuseColor.rgb = uColor;
  float outer = vBindN.x * sign(vBind.x);
  float ax = abs(vBind.x);
  float belt = uWaistY + 0.02 - vBind.y;
  bool leg = vBind.y < uPelvisY - 0.06;
  // Plis à l'arrière du genou et sur le cou-de-pied (tissu qui se tasse).
  if (leg) {
    float knee = 1.0 - smoothstep(0.0, 0.07, abs(vBind.y - uKneeY));
    float back = smoothstep(uLegZ + 0.01, uLegZ - 0.03, vBind.z);
    diffuseColor.rgb *= 1.0 - 0.13 * knee * back * smoothstep(0.5, 0.9, sin(vBind.y * 160.0 + vBind.x * 40.0));
    float ankle = 1.0 - smoothstep(0.0, 0.1, vBind.y - uHemY);
    diffuseColor.rgb *= 1.0 - 0.1 * ankle * smoothstep(0.55, 0.95, sin(vBind.y * 130.0 + vBind.z * 50.0));
  }
  if (uKind > 0.5 && uKind < 1.5) {
    // Jogging : bande latérale claire, chevilles et ceinture élastiques côtelées, cordon.
    if (outer > 0.95) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.97), 0.9);
    if (vBind.y < uHemY + 0.06 || belt < 0.04) diffuseColor.rgb *= 0.82 + 0.1 * step(0.5, fract(vBind.x * 160.0 + vBind.z * 160.0));
    if (vBind.z > 0.0 && belt > 0.035 && belt < 0.1 && abs(ax - 0.022) < 0.003) diffuseColor.rgb = vec3(0.95);
  } else if (uKind > 1.5) {
    // Jean : sergé en diagonale, couture extérieure surpiquée, ceinture, braguette, poches, ourlet retourné.
    vec3 thread = vec3(0.86, 0.6, 0.3);
    diffuseColor.rgb *= 0.93 + 0.07 * step(0.5, fract((vBind.x + vBind.y + vBind.z) * 220.0));
    if (abs(outer - 0.97) < 0.012 && fract(vBind.y * 70.0) > 0.45) diffuseColor.rgb = thread;
    if (belt < 0.035) {
      diffuseColor.rgb *= 0.9;
      if (abs(belt - 0.004) < 0.0016 || abs(belt - 0.031) < 0.0016) diffuseColor.rgb = thread;
      // Passants de ceinture et bouton.
      if (abs(fract(atan(vBind.z - uTorsoZ, vBind.x) * 1.3) - 0.5) < 0.04) diffuseColor.rgb *= 0.8;
      if (vBind.z > 0.0 && length(vec2(vBind.x, belt - 0.018)) < 0.007) diffuseColor.rgb = vec3(0.78, 0.74, 0.66);
    }
    if (vBind.z > 0.0 && !leg && belt > 0.035) {
      // Braguette surpiquée en J.
      float fx = vBind.x - 0.022;
      if (abs(fx) < 0.0016 && vBind.y > uPelvisY - 0.02) diffuseColor.rgb = thread;
      // Ouverture des poches avant, en arrondi.
      float pd = (uWaistY - 0.015 - vBind.y) - 0.9 * (0.155 - ax);
      if (ax > 0.07 && ax < 0.16 && abs(pd) < 0.0035 && fract(ax * 90.0) > 0.35) diffuseColor.rgb = thread;
      if (ax > 0.07 && ax < 0.16 && pd < -0.004) diffuseColor.rgb *= 0.93;
    }
    if (vBind.z < uTorsoZ - 0.02 && ax > 0.035 && ax < 0.13) {
      // Poches arrière surpiquées.
      float py = vBind.y - (uPelvisY - 0.06);
      float bx = abs(ax - 0.083);
      bool inside = py > 0.0 && py < 0.11 - bx * 0.6 && bx < 0.045;
      bool border = inside && (py < 0.004 || bx > 0.041 || py > 0.106 - bx * 0.6 || abs(py - 0.09) < 0.0015);
      if (border) diffuseColor.rgb = thread;
    }
    if (vBind.y < uHemY + 0.035) diffuseColor.rgb *= 1.15;
  } else {
    // Pantalon de toile : pli marqué devant, poches en biais, ceinture, ourlet.
    if (belt < 0.03) diffuseColor.rgb *= 0.86;
    if (leg && vBind.z > uLegZ && abs(ax - uHipX) < 0.0025) diffuseColor.rgb *= 1.1;
    float pd = (uWaistY - vBind.y) - 1.6 * (0.17 - ax);
    if (!leg && vBind.z > 0.0 && ax > 0.12 && ax < 0.17 && abs(pd) < 0.004) diffuseColor.rgb *= 0.78;
    if (vBind.y < uHemY + 0.02 && uHemY > uKneeY) diffuseColor.rgb *= 0.9;
    if (vBind.y < uHemY + 0.02 && uHemY < uKneeY) diffuseColor.rgb *= 0.9;
  }`],
    ];
    for (const [m, code] of patterns) {
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n  ${code}`);
      };
    }
    const pieces = clothes.get(sex)!;
    const wear = (g: Garment, mat: THREE.Material, ink: THREE.Material) => {
      const geo = pieces.get(g);
      if (!geo) return [];
      const both = [skinned(ink, geo), skinned(mat, geo)];
      this.garments.set(g, both);
      return both;
    };
    this.garments = new Map();
    wear('bas_long', bm, bi);
    wear('bas_court', bm, bi);
    wear('haut_tshirt', tm, ti);
    wear('haut_debardeur', tm, ti);
    wear('haut_long', tm, ti);

    // Veste ouverte par-dessus le haut : manches longues, devant ouvert.
    this.jacketU = { ...common, uColor: { value: new THREE.Color() }, uSleeveX: { value: mk.wristX - 0.035 }, uSmooth: { value: 0.15 } };
    const [jm, ji] = garmentMat(this.jacketU, 0.22, 'veste');
    const jPrev = jm.onBeforeCompile;
    jm.onBeforeCompile = (sh, r) => {
      jPrev.call(jm, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n  diffuseColor.rgb = uColor;`);
    };
    this.jacketMeshes = wear('veste', jm, ji);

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
        // Sous les mèches : plus sombre (racines), pour donner de la profondeur à la chevelure.
        diffuseColor.rgb = uColor * strand * 0.72;`,
      );
    };
    hm.roughness = 0.9;
    skinned(hi);
    skinned(hm);
    // Barbe en volume.
    this.beardU = { ...common, uColor: { value: new THREE.Color() }, uOn: { value: 0 } };
    const [bdm, bdi] = shell(this.beardU, '0.006', `uOn > 0.5 && ${GLSL_ZONES.beard}`, 0.25, 'barbe');
    const prevB = bdm.onBeforeCompile;
    bdm.onBeforeCompile = (sh, r) => {
      prevB.call(bdm, sh, r);
      // Poils : fines stries verticales et bords plus clairs, pour un aspect fourni plutôt qu'un aplat.
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = uColor * (0.85 + 0.15 * sin(vBind.x * 900.0 + sin(vBind.y * 300.0) * 2.0));`);
    };
    // Barbe pleine seulement : sinon ses coques ne sont pas dessinées du tout (économie sur mobile).
    this.beardMeshes = [skinned(bdi), skinned(bdm)];

    // Yeux et sourcils façon dessin animé : grands yeux nets, paupières qui clignent, sourcils expressifs.
    this.faceMeshes = [];
    const skinColor = this.skinU.uSkin;
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === body || !m.morphTargetDictionary) return;
      this.faceMeshes.push(m);
      const pos = m.geometry.attributes.position;
      if (/^eyes/i.test(m.name)) {
        // Centre et taille de l'œil côté +x, lus sur le maillage au repos.
        let n = 0, minY = 9, maxY = -9, maxZ = -9;
        const c = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          if (pos.getX(i) <= 0.005) continue;
          c.x += pos.getX(i); c.y += pos.getY(i); n++;
          minY = Math.min(minY, pos.getY(i)); maxY = Math.max(maxY, pos.getY(i)); maxZ = Math.max(maxZ, pos.getZ(i));
        }
        c.divideScalar(Math.max(1, n));
        c.z = maxZ;
        this.eyeGeo.uEyeX.value = c.x;
        this.eyeGeo.uEyeY.value = c.y;
        this.eyeGeo.uEyeZ.value = c.z;
        this.eyeGeo.uEyeR.value = (maxY - minY) / 2;
        // Mat : le reflet est dessiné dans l'iris (un reflet réel tombait sur la paupière).
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
        mat.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, this.eyeU, this.eyeGeo, { uSkinLid: skinColor });
          sh.vertexShader = sh.vertexShader
            .replace('void main() {', `varying vec3 vBind;\n${EYE_DECL}\n${EYE_WARP}\nvoid main() {`)
            .replace('#include <morphtarget_vertex>', '#include <morphtarget_vertex>\n  vBind = transformed;\n  transformed = eyeWarp(transformed);');
          sh.fragmentShader = sh.fragmentShader
            .replace('void main() {', `uniform float uEyeX; uniform float uEyeY; uniform float uEyeZ; uniform float uEyeR;
uniform vec3 uIris; uniform float uLid; uniform float uLowLid; uniform vec3 uSkinLid;
varying vec3 vBind;
void main() {
  float eyeSkin = 0.0;`)
            .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float sx = vBind.x > 0.0 ? 1.0 : -1.0;
    float ry = uEyeR * 1.15;
    vec2 d = vec2((vBind.x - sx * uEyeX) * sx, vBind.y - uEyeY);
    float front = smoothstep(uEyeZ - ry * 1.2, uEyeZ - ry * 0.5, vBind.z);
    float r = length(d);
    float ir = ry * 0.68;
    // Blanc de l'œil un peu ombré dans les coins, iris à fibres rayonnantes avec un anneau sombre au bord.
    vec3 col = vec3(0.96, 0.94, 0.91) * (1.0 - 0.18 * smoothstep(ry * 0.5, ry * 1.0, abs(d.x)));
    float ang = atan(d.y, d.x);
    float fib = 0.85 + 0.15 * sin(ang * 34.0) * sin(ang * 13.0 + r * 400.0);
    vec3 iris = uIris * (1.15 - 0.45 * smoothstep(0.0, ir, d.y + ir * 0.4)) * fib;
    iris = mix(iris * 1.25, iris, smoothstep(ir * 0.35, ir * 0.6, r));
    col = mix(col, uIris * 0.35, (1.0 - smoothstep(ir * 0.9, ir, r)) * front);
    col = mix(col, iris, (1.0 - smoothstep(ir * 0.78, ir * 0.86, r)) * front);
    col = mix(col, vec3(0.02), (1.0 - smoothstep(ir * 0.33, ir * 0.4, r)) * front);
    float hl = 1.0 - smoothstep(ir * 0.12, ir * 0.19, length(d - vec2(-ir * 0.32 * sx, ir * 0.36)));
    col = mix(col, vec3(1.0), hl * front);
    // Paupière supérieure (clignement, regard déterminé) : ombre portée sur l'œil, trait de cils plus épais au coin externe.
    float lid = uEyeY + ry * 1.05 - 2.1 * ry * uLid;
    col *= 1.0 - 0.3 * smoothstep(lid - ry * 0.6, lid - ry * 0.15, vBind.y);
    float lash = ry * (0.12 + 0.1 * smoothstep(0.0, ry, d.x));
    col = mix(col, vec3(0.05, 0.03, 0.04), smoothstep(lid - lash - ry * 0.08, lid - lash, vBind.y));
    // Parties couvertes de peau : paupières, coins, bord du globe (fondu doux, éclairées comme le visage plus bas).
    float sk = smoothstep(lid - ry * 0.02, lid + ry * 0.04, vBind.y);
    sk = max(sk, 1.0 - smoothstep(uEyeY - ry * 1.08 + 2.1 * ry * uLowLid, uEyeY - ry * 0.98 + 2.1 * ry * uLowLid, vBind.y));
    sk = max(sk, smoothstep(ry * 0.93, ry * 1.07, length(d * vec2(0.72, 1.2))));
    sk = max(sk, smoothstep(-0.08 * ry, -0.16 * ry, d.y) * smoothstep(0.25 * ry, 0.35 * ry, d.x));
    col = mix(col, uSkinLid * 0.97, sk);
    eyeSkin = sk;
    diffuseColor.rgb = col;
  }`);
        };
        const prevEye = mat.onBeforeCompile;
        mat.onBeforeCompile = (sh, r) => {
          prevEye.call(mat, sh, r);
          // Peau des paupières : même teinte éclairée que le visage autour (le globe, rond, s'éclairait autrement).
          // Le globe est rond : sur les parties « peau », on l'éclaire avec la normale du visage (vers l'avant).
          sh.vertexShader = sh.vertexShader
            .replace('void main() {', 'varying vec3 vFaceN;\nvoid main() {')
            .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n  #ifdef USE_SKINNING\n  vFaceN = normalize(normalMatrix * (skinMatrix * vec4(0.0, 0.1, 1.0, 0.0)).xyz);\n  #else\n  vFaceN = normalize(normalMatrix * vec3(0.0, 0.1, 1.0));\n  #endif');
          sh.fragmentShader = sh.fragmentShader
            .replace('void main() {', 'varying vec3 vFaceN;\nvoid main() {')
            .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize(mix(normal, normalize(vFaceN), eyeSkin));');
        };
        mat.customProgramCacheKey = () => 'yeux-dessines';
        m.material = mat;
      } else if (/brow/i.test(m.name)) {
        let cy = 0;
        for (let i = 0; i < pos.count; i++) cy += pos.getY(i);
        this.browU.uBrowC.value = cy / Math.max(1, pos.count);
        const mat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.8 });
        mat.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, this.browU, this.eyeGeo);
          sh.vertexShader = sh.vertexShader
            .replace('void main() {', `uniform float uBrowC; uniform float uBrowUp; uniform float uBrowAngry;\n${EYE_DECL}\n${EYE_WARP}\nvoid main() {`)
            .replace('#include <morphtarget_vertex>', `#include <morphtarget_vertex>
  // Sourcils plus fins, levés (surprise) ou froncés vers le centre (détermination).
  transformed.y = uBrowC + (transformed.y - uBrowC) * 0.72 + uBrowUp
    - uBrowAngry * 0.007 * (1.0 - smoothstep(0.012, 0.05, abs(transformed.x)))
    + uBrowAngry * 0.002 * smoothstep(0.03, 0.06, abs(transformed.x));
  transformed = eyeWarp(transformed);`);
        };
        mat.customProgramCacheKey = () => 'sourcils-mobiles';
        mat.userData.brows = true;
        m.material = mat;
      }
    });

    this.shoeStyle = null;

    this.object.add(model);
    if (this.withRing) this.object.add(groundRing());
    this.driver = SkeletonDriver.tryCreate(model, this.object, MANNEQUIN_BONES);
    if (this.driver) this.driver.curlAxis.set(0, 0, 1);
    this.mocap?.dispose();
    this.mocap = moves && this.driver ? new MocapAnimator(model, moveSetFor(moves, base)) : null;
    this.feet = this.mocap && this.driver ? new FootLock(this.object, this.driver) : null;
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
    const longSleeves = outfit === 'sweat' || outfit === 'capuche';
    this.topU.uSleeveX.value = longSleeves ? m.wristX - 0.03 : outfit === 'debardeur' ? m.shoulderX : (m.shoulderX + m.elbowX) / 2;
    this.topU.uPocket.value = outfit === 'capuche' ? 1 : 0;
    this.topU.uLong.value = longSleeves ? 1 : 0;
    (this.jacketU.uColor.value as THREE.Color).set(a.jacketColor);
    for (const jm of this.jacketMeshes) jm.visible = outfit === 'veste';
    const topPiece: Garment = longSleeves ? 'haut_long' : outfit === 'debardeur' ? 'haut_debardeur' : 'haut_tshirt';
    const bottomPiece: Garment = a.bottom === 'short' ? 'bas_court' : 'bas_long';
    for (const [g, ms] of this.garments) {
      if (g === 'veste') continue;
      for (const gm of ms) gm.visible = g === topPiece || g === bottomPiece;
    }
    // Capuche posée sur la nuque, à la couleur du sweat.
    if (this.hood) this.hood.removeFromParent();
    this.hood = outfit === 'capuche' ? buildHood(this.model!, m, a.topColor) : null;
    (this.bottomU.uColor.value as THREE.Color).set(a.pantsColor);
    this.bottomU.uKind.value = a.bottom === 'jogging' ? 1 : a.bottom === 'jean' ? 2 : 0;
    // Proportions cartoon : tête et mains un peu plus grandes.
    const hero = a.hero ?? 0.6;
    const scaleBone = (name: string, k: number) => this.model!.getObjectByName(name)?.scale.setScalar(k);
    scaleBone('Head', 1 + 0.13 * hero);
    scaleBone('hand_l', 1 + 0.2 * hero);
    scaleBone('hand_r', 1 + 0.2 * hero);
    // Baskets : reconstruites seulement quand le modèle change.
    if (this.shoeStyle !== a.shoeStyle) {
      for (const sh of this.shoes) sh.removeFromParent();
      this.shoes = addSneakers(this.model!, this.body!, this.shoeMat, a.shoeStyle ?? 'basket');
      this.shoeStyle = a.shoeStyle;
    }
    // Mêmes lignes d'ourlet que les vêtements modélisés (build_clothes.py).
    this.bottomU.uHemY.value = a.bottom === 'short' ? m.kneeY + 0.05 : m.ankleY + 0.06;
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
    setM('Face_Long', a.faceLength ?? 0.3);
    setM('Nose_Upturned', a.noseTip ?? 0.2);
    setM('Nose_Straight', 1 - (a.noseTip ?? 0.2) * 2);
    // Taille des yeux : agrandissement dessiné autour de l'œil (0,24 par défaut).
    this.eyeGeo.uEyeGrow.value = 0.1 + 0.28 * (a.eyeSize ?? 0.5);
    // Expression habituelle : bouche, yeux, sourcils et paupières.
    const ex = a.expression ?? 'souriant';
    setM('Mouth_Smile', ex === 'souriant' ? Math.max(a.smile, 0.8) : ex === 'neutre' ? a.smile : a.smile * 0.3);
    setM('Mouth_Fine', ex === 'determine' ? 0.6 : 0);
    setM('Mouth_Wide', ex === 'surpris' ? 0.45 : 0);
    for (const fm of this.faceMeshes) {
      const d = fm.morphTargetDictionary!, w = fm.morphTargetInfluences!;
      if (d.Eyes_Large !== undefined) w[d.Eyes_Large] = ex === 'surpris' ? 1 : 0.7;
      if (d.Eyes_Narrow !== undefined) w[d.Eyes_Narrow] = ex === 'souriant' ? 0.25 : ex === 'determine' ? 0.2 : 0;
    }
    this.eyeU.uIris.value.set(a.eyeColor ?? '#5a3b22');
    this.eyeU.uLidBase.value = ex === 'determine' ? 0.18 : ex === 'surpris' ? -0.05 : ex === 'souriant' ? 0.06 : 0.04;
    this.eyeU.uLid.value = this.eyeU.uLidBase.value;
    this.eyeU.uLowLid.value = ex === 'souriant' ? 0.2 : ex === 'determine' ? 0.08 : 0;
    this.browU.uBrowUp.value = ex === 'surpris' ? 0.007 : ex === 'souriant' ? 0.002 : 0;
    this.browU.uBrowAngry.value = ex === 'determine' ? 1 : 0;
    // Volume de la coiffure (mèches ou boucles), accroché à la tête.
    if (this.extraHair) this.extraHair.removeFromParent();
    this.extraHair = buildHairVolume(a, this.model!, m, this.body!);
  }

  applyAppearance(a: Appearance): void {
    const sex: Sex = a.traits < 0.5 ? 'f' : 'm';

    // La tenue de la boutique est retirée puis remise : elle se pose sur le corps tel qu'il est réglé.
    this.dressed?.remove();
    this.dressed = null;
    if (sex !== this.sex) this.build(a);
    else this.style(a);
    // Pendant qu'on fait glisser un réglage du créateur, la tenue n'est refaite qu'une fois le doigt posé.
    window.clearTimeout(this.dressLater);
    const key = gearKey(a.gear);
    if (key !== this.worn) this.dressUp(a);
    else if (key !== '||') this.dressLater = window.setTimeout(() => this.dressUp(a), 180);
  }

  private worn = '||';
  private dressLater = 0;
  private dressed: Dressed | null = null;
  private dressUp(a: Appearance): void {
    const wear = wearOf(a.gear), body = this.body;
    this.worn = gearKey(a.gear);
    if (!wear || !body) return;
    const same: THREE.SkinnedMesh[] = [body], extras: THREE.Object3D[] = [];
    const face = new Set<THREE.Object3D>(this.faceMeshes);
    const hair: THREE.Object3D[] = this.extraHair ? [this.extraHair] : [];
    this.model!.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isMesh || m === body) return;
      for (let q: THREE.Object3D | null = m; q; q = q.parent) if (hair.includes(q)) return;
      if (m.isSkinnedMesh && m.geometry === body.geometry) same.push(m);
      else if (!face.has(m) && !/brow/i.test(m.name)) extras.push(m);
    });
    this.dressed = dress({ body: same, head: [], hair: [], extras, hairExtras: hair }, wear, this.withRing, a.skin);
  }

  update(dt: number, speed: number): void {
    if (!this.driver) return;
    // Clignement des yeux toutes les 2 à 5 s (environ 0,15 s).
    this.blinkIn -= dt;
    if (this.blinkIn <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.blinkIn = 2 + Math.random() * 3;
    }
    let close = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      close = Math.sin(Math.min(1, this.blinkT / 0.16) * Math.PI);
      if (this.blinkT > 0.16) this.blinkT = -1;
    }
    this.eyeU.uLid.value = this.eyeU.uLidBase.value + (1 - this.eyeU.uLidBase.value) * close;
    const yaw = this.object.rotation.y;
    let dYaw = this.lastYaw === null ? 0 : yaw - this.lastYaw;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.lastYaw = yaw;
    if (dt <= 0) return;
    if (!this.mocap) {
      this.driver.apply(this.gait.update(dt, speed, dYaw));
      return;
    }
    // Clips capturés, à la vitesse du modèle (agrandi ou réduit selon la taille choisie).
    const h = this.model!.scale.y;
    this.mocap.update(dt, speed / h);
    // Corrections calculées : buste penché en accélérant, en arrière en freinant ; tête dans le virage.
    const accel = (speed - this.lastSpeed) / dt;
    this.lastSpeed = speed;
    const k = 1 - Math.exp(-6 * dt);
    this.lean += (THREE.MathUtils.clamp(accel * 0.035, -0.18, 0.16) - this.lean) * k;
    this.look += (THREE.MathUtils.clamp((dYaw / dt) * 0.18, -0.5, 0.5) - this.look) * k;
    this.driver.addLean(this.lean, this.look * 0.3, this.look);
    this.feet?.update(dt, speed);
  }

  dispose(): void {
    window.clearTimeout(this.dressLater);
    this.dressed?.remove();
    this.mocap?.dispose();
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
function buildHairVolume(a: Appearance, model: THREE.Object3D, m: Marks, body: THREE.SkinnedMesh): THREE.Object3D | null {
  if (a.hairStyle === 'rase') return null;
  const head = model.getObjectByName('Head');
  if (!head) return null;
  // Crâne approché par un ellipsoïde (rayons en x, y, z).
  const Ry = (m.crownY - m.browY) * 0.92;
  const Rad = new THREE.Vector3(m.skullX, Ry, Ry * 0.95);
  const C = new THREE.Vector3(0, m.crownY - Ry, m.skullBackZ + Rad.z);
  // Vraie surface du crâne : distance au centre C, mesurée sur les sommets du corps autour de chaque direction.
  const scalp: { d: THREE.Vector3; r: number }[] = [];
  const bp = body.geometry.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < bp.count; i++) {
    v.set(bp.getX(i), bp.getY(i), bp.getZ(i));
    if (v.y < m.browY - 0.04 || Math.abs(v.x) > 0.13 || v.z < m.skullBackZ - 0.02) continue;
    v.sub(C);
    const r = v.length();
    if (r < 0.04 || r > 0.2) continue;
    scalp.push({ d: v.clone().divideScalar(r), r });
  }
  const surfaceR = (e: THREE.Vector3, fallback: number) => {
    let best = 0;
    for (const s of scalp) if (s.d.dot(e) > 0.985 && s.r > best) best = s.r;
    return best > 0 ? best : fallback;
  };
  /** Point du crâne dans la direction d (sur la vraie surface), décollé de `lift` le long de d. */
  const onSkull = (d: THREE.Vector3, lift: number) => {
    const ell = new THREE.Vector3(d.x * Rad.x, d.y * Rad.y, d.z * Rad.z);
    const e = ell.clone().normalize();
    return e.clone().multiplyScalar(surfaceR(e, ell.length())).add(C).addScaledVector(d, lift);
  };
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
    return front > 0 ? THREE.MathUtils.lerp(1.62, 0.72, front) : THREE.MathUtils.lerp(1.62, 1.95, -front);
  };
  const curly = a.hairStyle === 'boucles' || a.hairStyle === 'afro';
  if (a.hairStyle === 'chignon') {
    // Cheveux tirés (coque lisse) et chignon rond sur l'arrière du sommet.
    const bunPos = onSkull(dir(0.75, Math.PI), 0.04);
    put(unit, bunPos, q.identity(), new THREE.Vector3(0.052, 0.048, 0.05));
    put(unit, onSkull(dir(0.75, Math.PI), 0.008), q.identity(), new THREE.Vector3(0.042, 0.03, 0.04));
  } else if (a.hairStyle === 'tresses') {
    // Nattes fines tombant autour de la nuque, chacune en perles de cheveux.
    for (let j = 0; j < 15; j++) {
      const theta = Math.PI + (j - 7) * 0.22;
      const d = dir(1.55 + 0.1 * Math.abs(Math.cos(theta)), theta);
      const start = onSkull(d, 0.006);
      const out = new THREE.Vector3(d.x, 0, d.z).normalize();
      const len = 9 + Math.floor(hash(j + 90) * 3);
      for (let b = 0; b < len; b++) {
        const pos = start.clone().add(new THREE.Vector3(0, -b * 0.024, 0)).addScaledVector(out, 0.012 + b * 0.002);
        put(unit, pos, q.identity(), new THREE.Vector3(0.012, 0.015, 0.012));
      }
    }
    // Rangs tressés sur le dessus, de l'avant vers l'arrière.
    for (let r = -2; r <= 2; r++) {
      for (let b = 0; b < 14; b++) {
        const phi = 0.08 + b * 0.115;
        const theta = r * 0.32;
        // Le rang suit le crâne : vers l'avant au début, puis sur le dessus et l'arrière.
        const d = phi < 0.9 ? dir(0.9 - phi, theta) : dir(phi - 0.9, Math.PI - theta);
        put(unit, onSkull(d, 0.003), q.identity(), new THREE.Vector3(0.011, 0.009, 0.011));
      }
    }
  } else if (curly) {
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
    // Mèches fines qui suivent le crâne : chacune part d'un point de la calotte et « coule » vers le bas
    // (vers l'avant pour la frange, vers l'arrière et les côtés ailleurs), effilée au bout.
    const long = a.hairStyle === 'long';
    const queue = a.hairStyle === 'queue';
    const degrade = a.hairStyle === 'degrade';
    /** Épi : point du sommet d'où partent les mèches (un peu en arrière, décalé sur le côté). */
    const swirl = { phi: 0.35, theta: Math.PI * 0.85 };
    const n = degrade ? 150 : long ? 180 : 210;
    for (let i = 0; i < n; i++) {
      // Racines réparties sur la calotte (spirale de Fibonacci), plus serrées vers le sommet.
      const yy = 1 - ((i + 0.5) / n) * (degrade ? 0.75 : 1.05);
      const phi0 = Math.acos(THREE.MathUtils.clamp(yy, -1, 1));
      const theta0 = i * 2.39996;
      if (phi0 > maxPhi(theta0) - 0.04) continue;
      // Direction d'écoulement : s'éloigne de l'épi ; la frange part vers l'avant et un peu sur le côté.
      const front = Math.cos(theta0);
      // La frange des cheveux longs s'arrête au-dessus des yeux.
      const len = (degrade ? 0.045 : long ? (front > 0.35 ? 0.07 : 0.12) : queue ? 0.1 : 0.095) * (0.8 + 0.4 * hash(i + 3));
      const pts: THREE.Vector3[] = [], outs: THREE.Vector3[] = [];
      let phi = phi0, theta = theta0;
      const steps = 9;
      const sweep = (front > 0.3 && !queue ? 0.35 : 0.0) * (hash(i + 11) > 0.3 ? 1 : -0.6);
      let y0 = 0;
      for (let k = 0; k < steps; k++) {
        const t = k / (steps - 1);
        const d = dir(phi, theta);
        const lift = (degrade ? 0.006 : 0.011) * (1 - t * 0.4) + 0.005 * hash(i + 5);
        let pnt = onSkull(d, lift);
        // Devant, la mèche dépasse un peu la lisière (frange) au lieu de s'arrêter net.
        if (phi > maxPhi(theta) + (front > 0.4 && !degrade ? (long ? 0.04 : 0.08) : -0.01)) {
          // Plus de crâne dessous : la mèche tombe (cheveux longs) ou s'arrête près du bord.
          if (!long && !queue) break;
          y0 += len / steps * 1.6;
          const last = pts[pts.length - 1] ?? pnt;
          const outward = new THREE.Vector3(d.x, 0, d.z).normalize();
          pnt = last.clone().add(new THREE.Vector3(0, -len / steps * 1.6, 0)).addScaledVector(outward, 0.002);
        }
        pts.push(pnt);
        outs.push(d.clone());
        // Avancée sur le crâne : vers le bas (phi), en tournant un peu (theta) ; la queue ramène tout vers la nuque.
        const dphi = (len / steps) / Math.max(0.05, Rad.y);
        if (queue) {
          const back = Math.atan2(Math.sin(Math.PI - theta), Math.cos(Math.PI - theta));
          theta += back * 0.18;
          phi += dphi * 1.1;
        } else {
          const away = Math.atan2(Math.sin(theta - swirl.theta), Math.cos(theta - swirl.theta));
          theta += sweep * dphi + away * 0.01;
          phi += dphi * (front > 0.5 ? 0.9 : 1.0);
        }
      }
      if (pts.length < 3) continue;
      const w = (degrade ? 0.02 : long ? 0.032 : 0.025) * (0.8 + 0.4 * hash(i + 17));
      parts.push(strandGeometry(pts, outs, w, degrade ? 0.004 : 0.0065, hash(i + 23)));
    }
    if (long) {
      // Rideau de longues mèches derrière et sur les côtés, jusqu'aux épaules.
      for (let j = 0; j < 34; j++) {
        const theta = Math.PI + (j - 16.5) * 0.11;
        const d0 = dir(1.35, theta);
        const top = onSkull(d0, 0.008);
        const lenL = 0.16 + 0.05 * hash(j + 40);
        const out = new THREE.Vector3(d0.x, 0, d0.z).normalize();
        const pts: THREE.Vector3[] = [], outs: THREE.Vector3[] = [];
        for (let k = 0; k < 9; k++) {
          const t = k / 8;
          // Légère ondulation, et les pointes s'écartent un peu du cou.
          pts.push(top.clone().add(new THREE.Vector3(0, -lenL * t, 0)).addScaledVector(out, 0.01 + 0.028 * Math.sin(t * 1.6) + 0.004 * Math.sin(t * 9 + j)));
          outs.push(out.clone());
        }
        parts.push(strandGeometry(pts, outs, 0.042 + 0.012 * hash(j), 0.008, hash(j + 60)));
      }
    }
    if (queue) {
      const tail = new THREE.CapsuleGeometry(0.03, 0.2, 6, 12);
      const knotPos = onSkull(dir(1.9, Math.PI), 0.02);
      put(unit, knotPos, q.identity(), new THREE.Vector3(0.03, 0.03, 0.03));
      q.setFromEuler(new THREE.Euler(0.35, 0, 0));
      put(tail, knotPos.clone().add(new THREE.Vector3(0, -0.12, -0.04)), q, new THREE.Vector3(1, 1, 1));
    }
  }
  if (!parts.length) return null;
  // Toutes les pièces portent les mêmes attributs (sens de la mèche, position le long, travers) : les sphères
  // des boucles reçoivent des valeurs neutres.
  for (const g of parts) {
    const c = g.attributes.position.count;
    if (!g.attributes.aFlow) g.setAttribute('aFlow', new THREE.Float32BufferAttribute(new Float32Array(c * 3).fill(0), 3));
    if (!g.attributes.aStrand) g.setAttribute('aStrand', new THREE.Float32BufferAttribute(new Float32Array(c * 3).fill(0.5), 3));
    if (g.attributes.uv) g.deleteAttribute('uv');
  }
  const geo = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  const mat = new THREE.MeshStandardMaterial({ color: a.hairColor, roughness: 0.6 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('void main() {', 'attribute vec3 aFlow;\nattribute vec3 aStrand;\nvarying vec3 vFlow;\nvarying vec3 vStrand;\nvoid main() {\n  vStrand = aStrand;\n  vFlow = normalMatrix * aFlow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'varying vec3 vFlow;\nvarying vec3 vStrand;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        // Racine plus sombre, pointes plus claires ; fines stries de cheveux le long de la mèche.
        float lenT = vStrand.x;
        float fib = 0.88 + 0.12 * sin(vStrand.y * 40.0 + vStrand.z * 20.0) * sin(vStrand.y * 13.0 - lenT * 3.0);
        diffuseColor.rgb *= mix(0.72, 1.08, smoothstep(0.0, 0.8, lenT)) * fib;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
          // Reflet en bande qui court le long de la mèche (modèle de Kajiya), teinté de la couleur des cheveux.
          vec3 T = normalize(vFlow + vec3(0.0, 1e-5, 0.0));
          vec3 V = normalize(vViewPosition);
          vec3 H = normalize(normalize(vec3(0.35, 0.8, 0.45)) + V);
          float th = dot(T, H);
          float band = pow(sqrt(max(0.0, 1.0 - th * th)), 48.0) * step(0.01, length(vFlow));
          outgoingLight += (diffuseColor.rgb * 0.6 + vec3(0.25, 0.2, 0.18)) * band * 0.55;
        }
        #include <opaque_fragment>`,
      );
    stylize(sh, 0.3);
  };
  mat.customProgramCacheKey = () => 'meches-fines';
  const ink = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  ink.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.0016;');
  };
  ink.customProgramCacheKey = () => 'meches-contour';
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat), new THREE.Mesh(geo, ink));
  model.add(g);
  // Accrochée à la tête comme si elle n'était pas agrandie : la coiffure suit ensuite l'échelle de la tête.
  const headScale = head.scale.clone();
  head.scale.set(1, 1, 1);
  model.updateMatrixWorld(true);
  head.attach(g);
  head.scale.copy(headScale);
  return g;
}

/** Baskets en code : semelle claire, tige colorée, accrochées à l'os du pied. */
function addSneakers(model: THREE.Object3D, body: THREE.SkinnedMesh, upper: THREE.MeshStandardMaterial, style: Appearance['shoeStyle']): THREE.Object3D[] {
  const sole = new THREE.MeshStandardMaterial({ color: '#f4efe8', roughness: 0.8 });
  const accent = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6 });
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
  const made: THREE.Object3D[] = [];
  // Mesures prises sur la pose de repos (matrices de liaison du squelette), pas sur la pose du moment :
  // sinon, en changeant de corps en pleine marche ou de dos, la chaussure était mal mesurée (énorme, de travers).
  const bones = body.skeleton.bones;
  const rest = (b: THREE.Object3D) => {
    const i = bones.indexOf(b as THREE.Bone);
    return i < 0 ? null : new THREE.Matrix4().copy(body.skeleton.boneInverses[i]).invert();
  };
  for (const s of ['l', 'r']) {
    const foot = model.getObjectByName(`foot_${s}`);
    const toe = model.getObjectByName(`ball_${s}`);
    const footRest = foot && rest(foot);
    const toeRest = toe && rest(toe);
    if (!foot || !footRest || !toeRest) continue;
    const ankle = new THREE.Vector3().setFromMatrixPosition(footRest);
    const tip = new THREE.Vector3().setFromMatrixPosition(toeRest);
    const len = (tip.z - ankle.z) * 1.95, w = len * 0.38;
    const shoe = new THREE.Group();
    // Semelle plus épaisse pour les running, tige haute pour les montantes.
    const soleH = style === 'running' ? 0.032 : 0.02;
    const soleGeo = slab(w, len, soleH, 0.006);
    const upperGeo = slab(w * 0.88, len * 0.93, 0.045, 0.022);
    upperGeo.translate(0, soleH + 0.002, -0.006);
    const high = style === 'montante';
    const collar = new THREE.CylinderGeometry(high ? 0.05 : 0.048, 0.058, high ? 0.15 : 0.07, 16);
    collar.translate(0, soleH + (high ? 0.12 : 0.08), -len * 0.25);
    const parts: [THREE.BufferGeometry, THREE.Material][] = [[soleGeo, sole], [upperGeo, upper], [collar, upper]];
    if (high) {
      // Languette et bande de cheville claires.
      const band = new THREE.TorusGeometry(0.053, 0.008, 8, 20);
      band.rotateX(Math.PI / 2);
      band.translate(0, soleH + 0.19, -len * 0.25);
      parts.push([band, accent]);
    }
    if (style === 'running') {
      // Bande latérale claire, dessin maison.
      const stripe = new THREE.TorusGeometry(len * 0.3, 0.006, 6, 18, Math.PI * 0.7);
      stripe.rotateY(Math.PI / 2);
      stripe.rotateX(-0.2);
      stripe.scale(w * 4.2, 0.45, 1);
      stripe.translate(0, soleH + 0.035, 0);
      parts.push([stripe, accent]);
    }
    for (const [geo, mat] of parts) {
      const mesh = new THREE.Mesh(geo, mat);
      const edge = new THREE.Mesh(geo, ink);
      edge.scale.setScalar(1.04);
      mesh.add(edge);
      mesh.frustumCulled = edge.frustumCulled = false;
      shoe.add(mesh);
    }
    // Place de la chaussure au repos (posée au sol), exprimée dans le repère de l'os du pied.
    const place = new THREE.Matrix4().makeTranslation(ankle.x, 0, ankle.z - len * 0.27 + len / 2);
    new THREE.Matrix4().copy(footRest).invert().multiply(place).decompose(shoe.position, shoe.quaternion, shoe.scale);
    foot.add(shoe);
    made.push(shoe);
  }
  return made;
}

/** Capuche du sweat : coque arrondie posée sur la nuque, accrochée au haut du dos. */
function buildHood(model: THREE.Object3D, m: Marks, color: string): THREE.Object3D | null {
  const spine = model.getObjectByName('spine_03') ?? model.getObjectByName('neck_01');
  if (!spine) return null;
  const geo = new THREE.SphereGeometry(0.11, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55);
  geo.scale(1.05, 0.55, 0.8);
  geo.rotateX(-1.25);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => stylize(sh, 0.22);
  const hood = new THREE.Mesh(geo, mat);
  const ink = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide }));
  ink.scale.setScalar(1.05);
  hood.add(ink);
  hood.position.set(0, m.neckY - 0.04, m.skullBackZ - 0.005);
  hood.frustumCulled = ink.frustumCulled = false;
  model.add(hood);
  model.updateMatrixWorld(true);
  spine.attach(hood);
  return hood;
}

export function groundRing(): THREE.Group {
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


/**
 * Mèche de cheveux : tube aplati le long d'un chemin, effilé vers la pointe.
 * outs = direction « vers l'extérieur du crâne » à chaque point (l'épaisseur se fait dans ce sens).
 * Attributs : aFlow (sens de la mèche), aStrand (position le long 0→1, position en travers, hasard).
 */
function strandGeometry(path: THREE.Vector3[], outs: THREE.Vector3[], width: number, thick: number, seed: number): THREE.BufferGeometry {
  const ring = 7;
  const n = path.length;
  const pos: number[] = [], nor: number[] = [], flow: number[] = [], st: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), S = new THREE.Vector3(), P = new THREE.Vector3(), Q = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    T.copy(path[Math.min(n - 1, i + 1)]).sub(path[Math.max(0, i - 1)]).normalize();
    N.copy(outs[i]).addScaledVector(T, -outs[i].dot(T)).normalize();
    S.crossVectors(T, N).normalize();
    // Effilée : pleine largeur au premier tiers, pointe fine ; racine un peu pincée.
    const taper = Math.min(1, 0.55 + t * 2.5) * (1 - Math.pow(t, 1.8) * 0.88);
    for (let k = 0; k < ring; k++) {
      const ang = (k / ring) * Math.PI * 2;
      const cx = Math.cos(ang), sy = Math.sin(ang);
      P.copy(path[i]).addScaledVector(S, cx * width * 0.5 * taper).addScaledVector(N, sy * thick * 0.5 * taper);
      Q.copy(S).multiplyScalar(cx / Math.max(1e-4, width)).addScaledVector(N, sy / Math.max(1e-4, thick)).normalize();
      pos.push(P.x, P.y, P.z);
      nor.push(Q.x, Q.y, Q.z);
      flow.push(T.x, T.y, T.z);
      st.push(t, cx * 0.5 + 0.5 + seed * 3.0, seed);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < ring; k++) {
      const a = i * ring + k, b = i * ring + ((k + 1) % ring), c = a + ring, d = b + ring;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Pointe fermée.
  const tip = pos.length / 3;
  const last = path[n - 1];
  pos.push(last.x, last.y, last.z);
  nor.push(T.x, T.y, T.z);
  flow.push(T.x, T.y, T.z);
  st.push(1, 0.5, seed);
  for (let k = 0; k < ring; k++) idx.push((n - 1) * ring + k, tip, (n - 1) * ring + ((k + 1) % ring));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setAttribute('aStrand', new THREE.Float32BufferAttribute(st, 3));
  g.setIndex(idx);
  return g;
}
