import * as THREE from 'three';
import { BODY, type GaitPose } from './gait';

/**
 * Applique une pose du moteur de démarche (gait.ts) au squelette d'un modèle détaillé
 * (squelette MakeHuman « default », noms d'os sans le point : upperleg01L, lowerarm01R…).
 *
 * Tout se fait en « deltas » à partir de la pose de repos du modèle :
 * bassin et buste par rotations, jambes par cinématique inverse à deux segments (pied posé exactement
 * à l'endroit calculé), bras orientés vers la direction voulue. Les os intermédiaires (torsion) suivent.
 */

type Limb = { upper: THREE.Bone; lower: THREE.Bone; end: THREE.Bone; side: number };

/** Noms des os selon le squelette : MakeHuman « default », ou squelette type « mannequin » (Quaternius UBC…). */
export type BoneMap = {
  root: string;
  spine: string[];
  neck: string;
  head: string;
  leg: (s: 'L' | 'R') => string[];
  arm: (s: 'L' | 'R') => string[];
  finger: RegExp;
  thumb: RegExp;
};

export const MAKEHUMAN_BONES: BoneMap = {
  root: 'root',
  spine: ['spine04', 'spine03', 'spine02', 'spine01'],
  neck: 'neck01',
  head: 'head',
  leg: (s) => [`upperleg01${s}`, `lowerleg01${s}`, `foot${s}`],
  arm: (s) => [`upperarm01${s}`, `lowerarm01${s}`, `wrist${s}`],
  finger: /^finger[2-5]-[123][LR]$/,
  thumb: /^finger1-[23][LR]$/,
};

export const MANNEQUIN_BONES: BoneMap = {
  root: 'pelvis',
  spine: ['spine_01', 'spine_02', 'spine_03'],
  neck: 'neck_01',
  head: 'Head',
  leg: (s) => [`thigh_${s.toLowerCase()}`, `calf_${s.toLowerCase()}`, `foot_${s.toLowerCase()}`],
  arm: (s) => [`upperarm_${s.toLowerCase()}`, `lowerarm_${s.toLowerCase()}`, `hand_${s.toLowerCase()}`],
  finger: /^(index|middle|ring|pinky)_0[123]_[lr]$/,
  thumb: /^thumb_0[23]_[lr]$/,
};

const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _e = new THREE.Euler();

export class SkeletonDriver {
  private readonly bones = new Map<string, THREE.Bone>();
  private readonly rest = new Map<THREE.Bone, { q: THREE.Quaternion; p: THREE.Vector3 }>();
  private readonly legs: Limb[] = [];
  private readonly arms: Limb[] = [];
  private readonly root: THREE.Bone;
  private readonly spine: THREE.Bone[];
  private readonly neck: THREE.Bone;
  private readonly head: THREE.Bone;
  /** Orientation de repos des pieds, dans le repère du personnage. */
  private readonly footRest: THREE.Quaternion[] = [];
  /** Échelle gait → modèle (rapport des hauteurs de hanche). */
  private scale = 1;
  /** Phalanges (index → auriculaire), et pouce, pour fermer la main. */
  private readonly fingers: THREE.Bone[] = [];
  private readonly thumbs: THREE.Bone[] = [];
  /** Axe local de flexion des doigts (dépend du squelette). */
  curlAxis = new THREE.Vector3(1, 0, 0);
  private restHipLocal = new THREE.Vector3();
  private restAnkle = 0.08;

  /** Renvoie null si le squelette n'a pas les os attendus. */
  static tryCreate(model: THREE.Object3D, character: THREE.Object3D, map: BoneMap = MAKEHUMAN_BONES): SkeletonDriver | null {
    const names = new Set<string>();
    model.traverse((o) => names.add(o.name));
    const needed = [map.root, ...map.spine, map.neck, map.head, ...map.leg('L'), ...map.leg('R'), ...map.arm('L'), ...map.arm('R')];
    if (!needed.every((n) => names.has(n))) return null;
    return new SkeletonDriver(model, character, map);
  }

  private constructor(model: THREE.Object3D, private readonly character: THREE.Object3D, map: BoneMap) {
    const BONES = map;
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        const b = o as THREE.Bone;
        this.bones.set(b.name, b);
        this.rest.set(b, { q: b.quaternion.clone(), p: b.position.clone() });
      }
    });
    const get = (n: string) => this.bones.get(n)!;
    this.root = get(BONES.root);
    this.spine = BONES.spine.map(get);
    this.neck = get(BONES.neck);
    this.head = get(BONES.head);
    // Côté gauche du personnage = +x (il regarde vers +z).
    for (const [s, side] of [['L', 1], ['R', -1]] as const) {
      const [u, l, e] = BONES.leg(s).map(get);
      this.legs.push({ upper: u, lower: l, end: e, side });
      const [au, al, ae] = BONES.arm(s).map(get);
      this.arms.push({ upper: au, lower: al, end: ae, side });
    }
    for (const [name, b] of this.bones) {
      if (map.finger.test(name)) this.fingers.push(b);
      else if (map.thumb.test(name)) this.thumbs.push(b);
    }
    this.measure();
  }

  /** Mesure la pose de repos dans le repère du personnage (à refaire si la taille du modèle change). */
  measure(): void {
    for (const [b, r] of this.rest) {
      b.quaternion.copy(r.q);
      b.position.copy(r.p);
    }
    this.footRest.length = 0;
    const c = this.character;
    const saved = { p: c.position.clone(), q: c.quaternion.clone(), s: c.scale.clone() };
    c.position.set(0, 0, 0);
    c.quaternion.identity();
    c.scale.set(1, 1, 1);
    c.updateMatrixWorld(true);
    const hip = this.legs[0].upper.getWorldPosition(_v1);
    this.scale = hip.y / BODY.restHip;
    this.restHipLocal.copy(this.root.getWorldPosition(_v2));
    for (const leg of this.legs) this.footRest.push(leg.end.getWorldQuaternion(new THREE.Quaternion()));
    this.restAnkle = this.legs[0].end.getWorldPosition(_v3).y;
    c.position.copy(saved.p);
    c.quaternion.copy(saved.q);
    c.scale.copy(saved.s);
    c.updateMatrixWorld(true);
  }

  /** Tourne un os d'une rotation exprimée dans le repère du monde. */
  private rotateWorld(bone: THREE.Bone, delta: THREE.Quaternion): void {
    const parentQ = bone.parent!.getWorldQuaternion(_q2);
    // q_local' = parent⁻¹ · delta · parent · q_local
    _q3.copy(parentQ).invert().multiply(delta).multiply(parentQ);
    bone.quaternion.premultiply(_q3);
    bone.updateMatrixWorld(true);
  }

  /** Rotation dans le repère du personnage (axes x = gauche, y = haut, z = avant) convertie en rotation monde. */
  private charToWorld(local: THREE.Quaternion, out: THREE.Quaternion): THREE.Quaternion {
    const cq = this.character.getWorldQuaternion(_q1);
    return out.copy(cq).multiply(local).multiply(cq.clone().invert());
  }

  /** Oriente un os pour que le segment os → enfant pointe vers `dirWorld`. */
  private aim(bone: THREE.Bone, child: THREE.Bone, dirWorld: THREE.Vector3): void {
    const a = bone.getWorldPosition(_v3);
    const cur = child.getWorldPosition(_v4).sub(a).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(cur, dirWorld.clone().normalize());
    this.rotateWorld(bone, q);
  }

  /** Pose actuelle de tous les os (pour fondre deux sources de mouvement). */
  snapshot(out: { q: THREE.Quaternion; p: THREE.Vector3 }[] = []): { q: THREE.Quaternion; p: THREE.Vector3 }[] {
    let i = 0;
    for (const b of this.rest.keys()) {
      const s = out[i] ?? (out[i] = { q: new THREE.Quaternion(), p: new THREE.Vector3() });
      s.q.copy(b.quaternion);
      s.p.copy(b.position);
      i++;
    }
    return out;
  }

  /** Mélange la pose actuelle avec une pose enregistrée : w = 1 garde la pose actuelle, 0 reprend l'enregistrée. */
  blendWith(saved: { q: THREE.Quaternion; p: THREE.Vector3 }[], w: number): void {
    let i = 0;
    for (const b of this.rest.keys()) {
      const s = saved[i++];
      b.quaternion.slerp(s.q, 1 - w);
      b.position.lerpVectors(s.p, b.position, w);
    }
  }

  /**
   * Ajoute par-dessus la pose actuelle (venue des clips capturés) : buste penché en accélérant,
   * tête et épaules tournées vers le virage. Angles en radians, repère du personnage.
   */
  addLean(spinePitch: number, spineYaw: number, headYaw: number): void {
    this.character.updateMatrixWorld(true);
    const n = this.spine.length;
    const spineQ = new THREE.Quaternion().setFromEuler(_e.set(spinePitch / n, spineYaw / n, 0, 'YXZ'));
    const w = new THREE.Quaternion();
    for (const b of this.spine) this.rotateWorld(b, this.charToWorld(spineQ, w));
    const headQ = new THREE.Quaternion().setFromEuler(_e.set(0, headYaw / 2, 0, 'YXZ'));
    this.rotateWorld(this.neck, this.charToWorld(headQ, w));
    this.rotateWorld(this.head, this.charToWorld(headQ, w));
  }

  /** Hauteur de la cheville au repos, dans le repère du personnage. */
  get restAnkleY(): number {
    return this.restAnkle;
  }

  /** Position monde de la cheville (0 = gauche, 1 = droite). */
  ankleWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    return this.legs[i].end.getWorldPosition(out);
  }

  /**
   * Cinématique inverse d'une jambe vers une position monde de la cheville, genou vers l'avant,
   * en gardant l'orientation actuelle du pied (le déroulé du pas vient du clip).
   */
  solveLeg(i: number, target: THREE.Vector3): void {
    const { upper, lower, end } = this.legs[i];
    const footW = end.getWorldQuaternion(new THREE.Quaternion());
    const H = upper.getWorldPosition(new THREE.Vector3());
    const K = lower.getWorldPosition(new THREE.Vector3());
    const A = end.getWorldPosition(new THREE.Vector3());
    const l1 = H.distanceTo(K), l2 = K.distanceTo(A);
    const toT = target.clone().sub(H);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4);
    const dir = toT.normalize();
    // Plan du genou : celui de la pose actuelle (le genou garde sa direction).
    const bend = K.clone().sub(H).sub(dir.clone().multiplyScalar(K.clone().sub(H).dot(dir)));
    const pole = bend.lengthSq() > 1e-8 ? bend.normalize() : new THREE.Vector3(0, 0, 1).applyQuaternion(this.character.getWorldQuaternion(_q1));
    const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    this.aim(upper, lower, dir.clone().multiplyScalar(cosA).add(pole.multiplyScalar(sinA)));
    const K2 = lower.getWorldPosition(new THREE.Vector3());
    this.aim(lower, end, H.clone().add(dir.multiplyScalar(d)).sub(K2));
    end.quaternion.copy(end.parent!.getWorldQuaternion(_q2).invert().multiply(footW));
    end.updateMatrixWorld(true);
  }

  apply(p: GaitPose): void {
    // 1. Pose de repos.
    for (const [b, r] of this.rest) {
      b.quaternion.copy(r.q);
      b.position.copy(r.p);
    }
    this.character.updateMatrixWorld(true);
    const k = this.scale;
    const charQ = this.character.getWorldQuaternion(new THREE.Quaternion());
    const toWorldDir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(charQ);

    // 2. Bassin : hauteur, balancement latéral, rotation et bascule.
    const rootParent = this.root.parent!;
    const wantLocal = _v1.copy(this.restHipLocal).add(_v2.set(p.hipX * k, (p.hipY - BODY.restHip) * k, 0));
    const wantWorld = this.character.localToWorld(wantLocal.clone());
    this.root.position.copy(rootParent.worldToLocal(wantWorld));
    this.root.updateMatrixWorld(true);
    this.rotateWorld(this.root, this.charToWorld(new THREE.Quaternion().setFromEuler(_e.set(0, p.pelvisYaw, p.pelvisRoll, 'YXZ')), new THREE.Quaternion()));

    // 3. Buste : inclinaison répartie sur les vertèbres, contre-rotation des épaules.
    const n = this.spine.length;
    const spineQ = new THREE.Quaternion().setFromEuler(
      _e.set(p.spinePitch / n, (p.spineYaw - p.pelvisYaw) / n, (p.spineRoll - p.pelvisRoll) / n, 'YXZ'),
    );
    for (const b of this.spine) this.rotateWorld(b, this.charToWorld(spineQ, new THREE.Quaternion()));
    // Tête : stabilisée, regarde dans le virage.
    const headQ = new THREE.Quaternion().setFromEuler(_e.set(p.headPitch / 2, p.headYaw / 2, 0, 'YXZ'));
    this.rotateWorld(this.neck, this.charToWorld(headQ, new THREE.Quaternion()));
    this.rotateWorld(this.head, this.charToWorld(headQ, new THREE.Quaternion()));

    // 4. Jambes : cinématique inverse, genou vers l'avant, pied orienté (déroulé talon → pointe).
    const fwd = toWorldDir(0, 0, 1);
    p.legs.forEach((leg, i) => {
      const { upper, lower, end, side } = this.legs[i];
      const target = this.character.localToWorld(new THREE.Vector3(leg.ankle.x * k + side * 0.0, leg.ankle.y * k, leg.ankle.z * k));
      const H = upper.getWorldPosition(new THREE.Vector3());
      const K = lower.getWorldPosition(new THREE.Vector3());
      const A = end.getWorldPosition(new THREE.Vector3());
      const l1 = H.distanceTo(K), l2 = K.distanceTo(A);
      const toT = target.clone().sub(H);
      const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4);
      const dir = toT.normalize();
      const pole = fwd.clone().sub(dir.clone().multiplyScalar(fwd.dot(dir))).normalize();
      const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
      const sinA = Math.sqrt(1 - cosA * cosA);
      const kneeDir = dir.clone().multiplyScalar(cosA).add(pole.clone().multiplyScalar(sinA));
      this.aim(upper, lower, kneeDir);
      const K2 = lower.getWorldPosition(new THREE.Vector3());
      const reach = H.clone().add(dir.clone().multiplyScalar(d));
      this.aim(lower, end, reach.sub(K2));
      // Pied : orientation de repos, tournée de son inclinaison et de sa rotation au sol.
      const local = new THREE.Quaternion().setFromEuler(_e.set(leg.pitch, leg.yaw, 0, 'YXZ')).multiply(this.footRest[i]);
      const want = charQ.clone().multiply(local);
      const parentQ = end.parent!.getWorldQuaternion(new THREE.Quaternion());
      end.quaternion.copy(parentQ.invert().multiply(want));
      end.updateMatrixWorld(true);
    });

    // Mains : détendues au repos, poings souples en courant.
    const curl = 0.35 + 0.75 * p.fist;
    const qf = new THREE.Quaternion().setFromAxisAngle(this.curlAxis, curl);
    for (const f of this.fingers) f.quaternion.multiply(qf);
    const qt = new THREE.Quaternion().setFromAxisAngle(this.curlAxis, curl * 0.5);
    for (const t of this.thumbs) t.quaternion.multiply(qt);

    // 5. Bras : direction du bras puis de l'avant-bras (coude plié vers l'avant).
    p.arms.forEach((arm, i) => {
      const { upper, lower, end, side } = this.arms[i];
      // Bras pendant, écarté du corps, puis balancé vers l'avant.
      const roll = arm.roll + 0.12;
      const down = new THREE.Vector3(side * Math.sin(roll), -Math.cos(roll), 0);
      down.applyAxisAngle(new THREE.Vector3(1, 0, 0), -arm.pitch);
      const upperDir = down.applyQuaternion(charQ).normalize();
      this.aim(upper, lower, upperDir);
      const fwdPerp = fwd.clone().sub(upperDir.clone().multiplyScalar(fwd.dot(upperDir))).normalize();
      if (arm.twist) fwdPerp.applyAxisAngle(upperDir, arm.twist * side);
      const foreDir = upperDir.clone().multiplyScalar(Math.cos(arm.elbow)).add(fwdPerp.multiplyScalar(Math.sin(arm.elbow)));
      this.aim(lower, end, foreDir);
    });
  }
}
