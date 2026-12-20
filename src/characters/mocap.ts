import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Mouvements capturés (phase 1 de la roadmap) : clips de la « Universal Animation Library » de
 * Quaternius (licence CC0), faite pour le même squelette que nos corps de base.
 *
 * Les proportions de repos diffèrent un peu entre le squelette des clips et nos corps : chaque clip est
 * « reciblé » une fois au chargement (rotation de chaque os recopiée dans le repère du monde, bassin mis
 * à l'échelle), puis mesuré (vitesse réelle des pieds au sol, instant où le pied gauche se pose).
 * L'animateur mélange ensuite repos / marche / jogging / sprint selon la vitesse et règle la cadence
 * pour que la vitesse des pieds au sol suive celle du personnage : pas de glissade.
 */

const MOVES_URL = './models/ual_moves.glb';
/** Clips de déplacement, du plus lent au plus rapide. */
const LOCO = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'] as const;
/** Actions des missions jouées par-dessus quand le personnage est immobile (parler, interagir, ramasser). */
export const MOCAP_ACTIONS = { parle: 'Idle_Talking_Loop', interagit: 'Interact', ramasse: 'PickUp_Table' } as const;
export type MocapAction = keyof typeof MOCAP_ACTIONS;
const FPS = 30;
/** Plage d'accélération de la cadence de chaque clip de déplacement (la marche capturée est lente). */
const RATE: Record<string, [number, number]> = { Walk_Loop: [0.6, 2.0], Jog_Fwd_Loop: [0.65, 1.4], Sprint_Loop: [0.75, 1.35] };

type Source = { scene: THREE.Group; clips: Map<string, THREE.AnimationClip> };
let sourcePromise: Promise<Source> | null = null;

export function loadMoves(): Promise<Source> {
  if (!sourcePromise) {
    const loader = new GLTFLoader();
    sourcePromise = loader
      .loadAsync(MOVES_URL)
      .catch(() => loader.loadAsync(MOVES_URL.replace(/\.glb$/, '.json')))
      .then((g) => ({ scene: g.scene, clips: new Map(g.animations.map((c) => [c.name, c])) }));
  }
  return sourcePromise;
}

function bonesByName(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const m = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    if (o.name && !m.has(o.name)) m.set(o.name, o);
  });
  return m;
}

/** Clip mesuré : durée, vitesse des pieds au sol (m/s dans le repère du modèle), décalage de phase. */
export type Move = { clip: THREE.AnimationClip; speed: number; offset: number };

/** Ensemble des clips reciblés pour un corps de base (homme ou femme). */
export class MoveSet {
  readonly moves = new Map<string, Move>();
  private constructor() {}

  static build(src: Source, base: THREE.Object3D, names: string[]): MoveSet {
    const set = new MoveSet();
    const srcScene = src.scene;
    // Le squelette des clips est exporté tourné d'un demi-tour : on le remet dans le sens de nos corps.
    srcScene.getObjectByName('root')?.parent?.quaternion.identity();
    const target = SkeletonUtils.clone(base);
    srcScene.updateMatrixWorld(true);
    target.updateMatrixWorld(true);
    const sb = bonesByName(srcScene), tb = bonesByName(target);
    // Os communs, parents d'abord (ordre de parcours de la cible).
    const order: string[] = [];
    target.traverse((o) => {
      if ((o as THREE.Bone).isBone && tb.get(o.name) === o && sb.has(o.name) && o.name !== 'root') order.push(o.name);
    });
    const restSrcW = new Map<string, THREE.Quaternion>();
    const restTgtW = new Map<string, THREE.Quaternion>();
    for (const n of order) {
      restSrcW.set(n, sb.get(n)!.getWorldQuaternion(new THREE.Quaternion()));
      restTgtW.set(n, tb.get(n)!.getWorldQuaternion(new THREE.Quaternion()));
    }
    const sPelvis = sb.get('pelvis')!, tPelvis = tb.get('pelvis')!;
    const restAnkle = tb.get('foot_l')!.getWorldPosition(new THREE.Vector3()).y;
    const sRestP = sPelvis.position.clone(), tRestP = tPelvis.position.clone();
    const ratio = tRestP.length() / sRestP.length();
    // Repère monde du parent de chaque os de la cible quand le parent n'est pas reciblé (os « root »).
    const fixedParentW = new Map<string, THREE.Quaternion>();
    for (const n of order) {
      const p = tb.get(n)!.parent!;
      if (!order.includes(p.name)) fixedParentW.set(n, p.getWorldQuaternion(new THREE.Quaternion()));
    }

    const mixer = new THREE.AnimationMixer(srcScene);
    const curW = new Map<string, THREE.Quaternion>();
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
    for (const name of names) {
      const clip = src.clips.get(name);
      if (!clip) continue;
      mixer.stopAllAction();
      const action = mixer.clipAction(clip);
      action.play();
      const frames = Math.max(2, Math.round(clip.duration * FPS) + 1);
      const times = new Float32Array(frames);
      const quats = new Map(order.map((n) => [n, new Float32Array(frames * 4)]));
      const pos = new Float32Array(frames * 3);
      for (let f = 0; f < frames; f++) {
        const t = Math.min(clip.duration, f / FPS);
        times[f] = t;
        mixer.setTime(t);
        srcScene.updateMatrixWorld(true);
        for (const n of order) {
          // Rotation monde de la source, appliquée à la pose de repos de la cible : Wt = Ws · Ws_repos⁻¹ · Wt_repos.
          const ws = sb.get(n)!.getWorldQuaternion(qa);
          const wt = (curW.get(n) ?? new THREE.Quaternion()).copy(ws).multiply(qb.copy(restSrcW.get(n)!).invert()).multiply(restTgtW.get(n)!);
          curW.set(n, wt);
          const parentW = fixedParentW.get(n) ?? curW.get(tb.get(n)!.parent!.name)!;
          const local = qb.copy(parentW).invert().multiply(wt);
          local.toArray(quats.get(n)!, f * 4);
        }
        // Bassin : déplacement depuis le repos, à l'échelle de la cible.
        const d = sPelvis.position.clone().sub(sRestP).multiplyScalar(ratio).add(tRestP);
        d.toArray(pos, f * 3);
      }
      action.stop();
      const tracks: THREE.KeyframeTrack[] = order.map((n) => new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times, quats.get(n)!));
      const posTrack = new THREE.VectorKeyframeTrack('pelvis.position', times, pos);
      tracks.push(posTrack);
      const out = new THREE.AnimationClip(name, clip.duration, tracks);
      set.moves.set(name, { clip: out, speed: 0, offset: 0 });
      set.measure(target, name, tPelvis, posTrack, restAnkle);
    }
    mixer.uncacheRoot(srcScene);
    return set;
  }

  /**
   * Mesure la vitesse des pieds au sol et l'instant où le pied gauche se pose, et recale le bassin
   * pour que le pied le plus bas touche le sol (les jambes des clips et des corps n'ont pas la même longueur).
   */
  private measure(target: THREE.Object3D, name: string, tPelvis: THREE.Object3D, posTrack: THREE.VectorKeyframeTrack, restAnkle: number): void {
    const move = this.moves.get(name)!;
    const feet = ['foot_l', 'foot_r'].map((n) => target.getObjectByName(n)!);
    const balls = ['ball_l', 'ball_r'].map((n) => target.getObjectByName(n)!);
    // Hauteur de la pointe au repos, pour savoir quel point du pied touche le sol.
    const restBall = balls[0].getWorldPosition(new THREE.Vector3()).y;
    const mixer = new THREE.AnimationMixer(target);
    const action = mixer.clipAction(move.clip);
    action.play();
    const N = 120, dur = move.clip.duration;
    const y: number[][] = [[], []], z: number[][] = [[], []];
    /** Point du pied le plus proche du sol (talon ou pointe) : hauteur au-dessus de son repos, et avancée. */
    const cy: number[][] = [[], []], cz: number[][] = [[], []];
    const vb = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      mixer.setTime((i / N) * dur);
      target.updateMatrixWorld(true);
      feet.forEach((f, k) => {
        f.getWorldPosition(v);
        y[k].push(v.y);
        z[k].push(v.z);
        balls[k].getWorldPosition(vb);
        const heel = v.y - restAnkle, toe = vb.y - restBall;
        cy[k].push(Math.min(heel, toe));
        cz[k].push(heel < toe ? v.z : vb.z);
      });
    }
    mixer.stopAllAction();
    const minY = Math.min(...y[0], ...y[1]);
    // Recalage vertical : direction « haut » du modèle exprimée dans le repère du parent du bassin.
    const lift = restAnkle - minY;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(tPelvis.parent!.getWorldQuaternion(new THREE.Quaternion()).invert()).multiplyScalar(lift);
    const vals = posTrack.values;
    for (let i = 0; i < vals.length; i += 3) {
      vals[i] += up.x;
      vals[i + 1] += up.y;
      vals[i + 2] += up.z;
    }
    // Vitesse : recul du pied pendant son appui (fenêtre autour du point le plus bas, à moins de 4 cm),
    // divisé par la durée de l'appui. Moyenne des deux pieds.
    let sum = 0, cnt = 0;
    for (let k = 0; k < 2; k++) {
      const low = Math.min(...cy[k]);
      const iMin = cy[k].indexOf(low);
      let s0 = 0, s1 = 0;
      while (s0 < N && cy[k][(iMin - s0 - 1 + N) % N] < low + 0.03) s0++;
      while (s1 < N && cy[k][(iMin + s1 + 1) % N] < low + 0.03) s1++;
      if (s0 + s1 < 2 || s0 + s1 >= N - 1) continue;
      const zA = cz[k][(iMin - s0 + N) % N], zB = cz[k][(iMin + s1) % N];
      sum += (zA - zB) / (((s0 + s1) / N) * dur);
      cnt++;
    }
    move.speed = cnt ? Math.max(0, sum / cnt) : 0;
    // Phase : premier instant où le pied gauche touche le sol.
    const low = Math.min(...y[0]);
    let first = 0;
    for (let i = 0; i < N; i++) {
      const prev = (i + N - 1) % N;
      if (y[0][i] < low + 0.02 && y[0][prev] >= low + 0.02) {
        first = i;
        break;
      }
    }
    move.offset = first / N;
    mixer.uncacheRoot(target);
    target.updateMatrixWorld(true);
  }
}

const sets = new Map<THREE.Object3D, MoveSet>();
/** Clips reciblés pour ce corps de base (calculés une seule fois). */
export function moveSetFor(src: Source, base: THREE.Object3D): MoveSet {
  let s = sets.get(base);
  if (!s) {
    s = MoveSet.build(src, base, [...LOCO, ...Object.values(MOCAP_ACTIONS)]);
    sets.set(base, s);
  }
  return s;
}

const smooth = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Joue les clips sur un personnage : mélange continu selon la vitesse, cadence calée sur la vitesse réelle,
 * et une action capturée par-dessus quand le personnage est immobile.
 */
export class MocapAnimator {
  private readonly mixer: THREE.AnimationMixer;
  private readonly loco: { action: THREE.AnimationAction; move: Move; w: number }[];
  private phase = 0;
  private idleT = 0;
  private overlay: { action: THREE.AnimationAction; w: number; t: number; loop: boolean; name: MocapAction } | null = null;
  private readonly overlayActions = new Map<MocapAction, THREE.AnimationAction>();
  private readonly set: MoveSet;

  constructor(model: THREE.Object3D, set: MoveSet) {
    this.set = set;
    this.mixer = new THREE.AnimationMixer(model);
    this.loco = LOCO.map((n) => {
      const move = set.moves.get(n)!;
      const action = this.mixer.clipAction(move.clip);
      action.play();
      action.setEffectiveWeight(n === 'Idle_Loop' ? 1 : 0);
      return { action, move, w: n === 'Idle_Loop' ? 1 : 0 };
    });
  }

  /** Vitesses (m/s, repère du modèle) auxquelles chaque clip est joué à sa cadence d'origine. */
  get speeds(): number[] {
    return this.loco.map((l) => l.move.speed);
  }

  playAction(name: MocapAction): void {
    let action = this.overlayActions.get(name);
    if (!action) {
      const move = this.set.moves.get(MOCAP_ACTIONS[name]);
      if (!move) return;
      action = this.mixer.clipAction(move.clip);
      this.overlayActions.set(name, action);
    }
    if (this.overlay && this.overlay.action !== action) this.overlay.action.setEffectiveWeight(0);
    action.reset().play();
    action.setEffectiveWeight(0);
    this.overlay = { action, w: this.overlay?.action === action ? this.overlay.w : 0, t: 0, loop: /_Loop$/.test(action.getClip().name), name };
  }

  stopAction(): void {
    if (this.overlay) this.overlay.t = Infinity;
  }

  get actionName(): MocapAction | null {
    return this.overlay?.name ?? null;
  }

  /** speed : vitesse du personnage en m/s, dans le repère du modèle. */
  update(dt: number, speed: number): void {
    const [, walk, jog, sprint] = this.loco;
    const vW = walk.move.speed || 1.4, vJ = jog.move.speed || 3.2, vS = sprint.move.speed || 5.5;
    // Poids voulus : repos → marche → jogging → sprint. Chaque passage se fait là où les deux clips
    // peuvent suivre la même vitesse sans trop changer de cadence.
    const want = [0, 0, 0, 0];
    const w0 = Math.min(vW * 1.8, vJ * 0.6), w1 = Math.max(w0 + 0.3, vJ * 0.72);
    const j0 = vJ * 1.1, j1 = Math.max(j0 + 0.3, vS * 0.9);
    const moving = smooth(0.08, Math.max(0.3, 0.45 * vW), speed);
    if (speed <= w0) {
      want[0] = 1 - moving;
      want[1] = moving;
    } else if (speed <= j0) {
      const k = smooth(w0, w1, speed);
      want[1] = 1 - k;
      want[2] = k;
    } else {
      const k = smooth(j0, j1, speed);
      want[2] = 1 - k;
      want[3] = k;
    }
    // Cadence : chaque clip de déplacement est accéléré ou ralenti pour que ses pieds suivent le sol.
    let freq = 0, wMove = 0;
    for (let i = 1; i < 4; i++) {
      const l = this.loco[i];
      if (want[i] <= 0) continue;
      const [lo, hi] = RATE[l.move.clip.name] ?? [0.6, 1.5];
      const rate = THREE.MathUtils.clamp(speed / (l.move.speed || 1), lo, hi);
      freq += (want[i] * rate) / l.move.clip.duration;
      wMove += want[i];
    }
    if (wMove > 0) this.phase = (this.phase + (freq / wMove) * dt) % 1;
    this.idleT += dt;

    // Action par-dessus : fondu d'entrée, et fin dès que le personnage se déplace.
    let ew = 0;
    if (this.overlay) {
      const e = this.overlay;
      e.t += dt;
      const len = e.action.getClip().duration;
      const over = speed > 0.3 || (!e.loop && e.t > len - 0.25) || e.t === Infinity;
      e.w = THREE.MathUtils.clamp(e.w + (over ? -dt / 0.25 : dt / 0.3), 0, 1);
      e.action.time = e.loop ? e.t % len : Math.min(e.t, len);
      ew = e.w;
      e.action.setEffectiveWeight(ew);
      if (over && e.w === 0) {
        e.action.stop();
        this.overlay = null;
      }
    }
    const k = 1 - Math.exp(-12 * dt);
    this.loco.forEach((l, i) => {
      l.w += (want[i] - l.w) * k;
      l.action.setEffectiveWeight(l.w * (1 - ew));
      const d = l.move.clip.duration;
      l.action.time = i === 0 ? this.idleT % d : (((this.phase + l.move.offset) % 1) * d);
    });
    this.mixer.update(0);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
