/**
 * Moteur de démarche procédural.
 *
 * Au lieu de rejouer des animations enregistrées, il calcule à chaque image une pose
 * à partir de la vitesse réelle du personnage, en s'appuyant sur la biomécanique de la marche :
 * - les pieds posés restent ancrés au sol (aucune glissade), même quand le corps pivote ;
 * - talon qui attaque, pied qui déroule, pointe qui pousse ;
 * - cadence et longueur de foulée qui suivent la vitesse, passage marche → course progressif
 *   (temps de contact au sol qui raccourcit, phase de vol, genoux qui montent) ;
 * - bassin qui monte et descend comme un pendule inversé, tourne et bascule à chaque pas,
 *   épaules et bras en contre-rotation ;
 * - buste qui se penche en accélérant et se redresse en freinant, tête qui regarde dans le virage ;
 * - à l'arrêt, petits pas de réajustement puis respiration et transfert de poids.
 *
 * Unités : mètres et secondes, repère du corps (le personnage regarde vers +z, y = haut).
 */

export const BODY = {
  /** Hauteur de la cheville quand le pied est à plat. */
  ankleH: 0.08,
  thigh: 0.45,
  shin: 0.44,
  /** Demi-écart entre les deux articulations de hanche. */
  hipHalf: 0.1,
  /** Distances cheville → talon et cheville → pointe (le pied pivote sur l'un ou l'autre). */
  heel: 0.06,
  toe: 0.15,
  /** Hauteur des hanches debout, genoux à peine fléchis. */
  restHip: 0.966,
} as const;

const REACH = BODY.thigh + BODY.shin;
const TAU = Math.PI * 2;

export type Vec3 = { x: number; y: number; z: number };
export type LegPose = { ankle: Vec3; /** pointe vers le bas > 0 */ pitch: number; /** rotation du pied (rad) */ yaw: number };
export type ArmPose = {
  /** vers l'avant > 0 */ pitch: number;
  /** écartement > 0 */ roll: number;
  elbow: number;
  /** Plan de pliure du coude tourné autour du bras (0 = vers l'avant ; ±π/2 = vers le haut), pour les gestes. */
  twist?: number;
};
export type GaitPose = {
  hipX: number;
  hipY: number;
  pelvisYaw: number;
  pelvisRoll: number;
  spinePitch: number;
  spineYaw: number;
  spineRoll: number;
  headPitch: number;
  headYaw: number;
  /** -1..1, cycle de respiration */
  breath: number;
  /** 0 = main ouverte, 1 = poing souple (course) */
  fist: number;
  legs: [LegPose, LegPose];
  arms: [ArmPose, ArmPose];
};

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const ease = (t: number) => t * t * (3 - 2 * t);
/** Lissage exponentiel indépendant de la cadence d'affichage. */
const follow = (cur: number, target: number, dt: number, tau: number) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
const frac = (x: number) => x - Math.floor(x);
/** Minimum adouci : évite une cassure nette dans la trajectoire du bassin. */
const smin = (a: number, b: number, k: number) => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return mix(b, a, h) - k * h * (1 - h);
};

/** Position de la cheville selon le point d'appui du pied (fx, fz) et son inclinaison : pivote sur la pointe ou sur le talon. */
function ankleFrom(fx: number, fz: number, pitch: number): Vec3 {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  if (pitch >= 0) {
    return { x: fx, y: BODY.ankleH * c + BODY.toe * s, z: fz + BODY.toe + BODY.ankleH * s - BODY.toe * c };
  }
  return { x: fx, y: BODY.ankleH * c - BODY.heel * s, z: fz - BODY.heel + BODY.ankleH * s + BODY.heel * c };
}

class Leg {
  state: 'stance' | 'swing' = 'stance';
  /** Point d'appui du pied au sol (repère du corps). */
  fx: number;
  fz = 0;
  yaw = 0;
  pitch = 0;
  prevP = 0;
  // Au décollage : d'où part le pied.
  liftP = 0;
  liftX = 0;
  liftZ = 0;
  liftYaw = 0;
  liftPitch = 0;
  ankle: Vec3;
  constructor(readonly side: number) {
    this.fx = side * 0.11;
    this.ankle = { x: this.fx, y: BODY.ankleH, z: 0 };
  }
}

export class Gait {
  private phase = 0;
  private time = Math.random() * 100;
  private v = 0;
  private accel = 0;
  private turn = 0;
  private run = 0;
  private hipBase: number = BODY.restHip;
  private readonly legs = [new Leg(1), new Leg(-1)];
  private look = 0;

  /**
   * @param speed vitesse au sol (m/s, à l'échelle du personnage)
   * @param dYaw rotation du corps depuis l'image précédente (rad, sens trigonométrique vu du dessus)
   */
  update(dtRaw: number, speed: number, dYaw: number): GaitPose {
    const dt = clamp(dtRaw, 1e-4, 0.05);
    this.time += dt;
    const prevV = this.v;
    this.v = follow(this.v, Math.max(0, speed), dt, 0.05);
    const v = this.v;
    this.accel = follow(this.accel, clamp((v - prevV) / dt, -12, 12), dt, 0.2);
    this.turn = follow(this.turn, clamp(dYaw / dt, -12, 12), dt, 0.15);
    // Passage marche → course vers 2 m/s, comme chez l'humain.
    this.run = follow(this.run, smooth(1.9, 3.0, v), dt, 0.22);
    const run = this.run;
    const gaitW = smooth(0.04, 0.6, v);

    // Les pieds posés restent fixes dans le monde : quand le corps pivote, ils tournent à l'envers dans son repère.
    if (dYaw) {
      const c = Math.cos(-dYaw), s = Math.sin(-dYaw);
      for (const l of this.legs) {
        const rot = (x: number, z: number) => [x * c + z * s, -x * s + z * c] as const;
        if (l.state === 'stance') {
          [l.fx, l.fz] = rot(l.fx, l.fz);
          l.yaw = clamp(l.yaw - dYaw, -0.9, 0.9);
        } else {
          [l.liftX, l.liftZ] = rot(l.liftX, l.liftZ);
          l.liftYaw = clamp(l.liftYaw - dYaw, -0.9, 0.9);
        }
      }
    }

    // Cadence (cycles par seconde) et part du cycle passée au sol.
    const moving = v > 0.12;
    const f = moving ? mix(0.85 + 0.25 * v, 1.4 + 0.1 * v, run) : 1.25;
    const duty = mix(0.62, 0.31, run);
    const stanceTime = duty / f;
    const halfW = mix(0.11, 0.055, run);
    // Pose du pied : un peu en arrière quand on accélère (le corps « tombe » vers l'avant).
    const centerZ = -0.03 - clamp(this.accel, -6, 6) * 0.012;
    const targetX = (l: Leg) => l.side * (moving ? halfW : 0.11);
    const targetZ = centerZ + v * stanceTime * 0.5;

    const footError = (l: Leg) => Math.max(Math.hypot(l.fx - targetX(l), l.fz - (moving ? l.fz : centerZ)), Math.abs(l.yaw) * 0.2);
    const needsSettle = this.legs.some((l) => footError(l) > 0.07);
    const anySwing = this.legs.some((l) => l.state === 'swing');
    const active = moving || anySwing || needsSettle;
    if (active) this.phase = frac(this.phase + f * dt);

    const liftH = mix(0.075, 0.3, run) * clamp(0.3 + v * 0.5, 0.4, 1);
    this.legs.forEach((l, i) => {
      const p = frac(this.phase + i * 0.5);
      const wrapped = p < l.prevP - 0.5;
      l.prevP = p;
      if (l.state === 'stance') {
        if (active && !wrapped && p >= duty && (moving || (footError(l) > 0.03 && p - duty < 0.2))) {
          l.state = 'swing';
          l.liftP = p;
          l.liftX = l.fx;
          l.liftZ = l.fz;
          l.liftYaw = l.yaw;
          l.liftPitch = l.pitch;
        } else {
          // Au sol : le pied recule exactement à la vitesse du corps (zéro glissade) et se déroule talon → pointe.
          l.fz -= v * dt;
          const s = clamp(p / duty, 0, 1);
          const strike = mix(-0.28, -0.05, run);
          const walkRoll = s < 0.12 ? mix(strike, 0, ease(s / 0.12)) : s < 0.55 ? 0 : 0.6 * ((s - 0.55) / 0.45) ** 1.6;
          const runRoll = s < 0.2 ? mix(strike, 0.05, ease(s / 0.2)) : s < 0.4 ? 0.05 : mix(0.05, 0.8, ((s - 0.4) / 0.6) ** 1.4);
          l.pitch = follow(l.pitch, mix(walkRoll, runRoll, run) * gaitW, dt, 0.03);
          l.ankle = ankleFrom(l.fx, l.fz, l.pitch);
          return;
        }
      }
      // En l'air : le pied file vers sa prochaine pose, en montant (talon vers les fesses en course).
      const s = wrapped ? 1 : clamp((p - l.liftP) / Math.max(0.05, 1 - l.liftP), 0, 1);
      const zProg = ease(s ** mix(1.1, 1.6, run));
      const xProg = ease(s);
      const fx = mix(l.liftX, targetX(l), xProg);
      const fz = mix(l.liftZ, moving ? targetZ : centerZ, zProg);
      const strike = mix(-0.28, -0.05, run) * gaitW;
      l.pitch = mix(l.liftPitch, strike, ease(s)) - 0.18 * Math.sin(Math.PI * s) * gaitW;
      l.yaw = mix(l.liftYaw, 0, xProg);
      const a = ankleFrom(fx, fz, l.pitch);
      a.y += liftH * Math.sin(Math.PI * s ** 0.8);
      l.ankle = a;
      if (s >= 1) {
        l.state = 'stance';
        l.fx = fx;
        l.fz = fz;
      }
    });

    // Bassin : jamais plus haut que ce que permettent les jambes au sol (pendule inversé à la marche).
    const halfStance = Math.max(0, v * stanceTime * 0.5 - 0.04);
    const legRoom = Math.sqrt(Math.max(0.05, (0.985 * REACH) ** 2 - halfStance ** 2));
    // À la marche les hanches restent hautes (jambes presque tendues) ; en course on s'abaisse un peu pour amortir.
    const hipLow = mix(0.905, 0.85, run);
    this.hipBase = follow(this.hipBase, clamp(BODY.ankleH + legRoom + 0.03, hipLow, BODY.restHip) - 0.02 * run, dt, 0.12);
    const p0 = frac(this.phase);
    const midStance = Math.cos(2 * TAU * (p0 - duty / 2));
    // Course : le bassin descend à l'appui (amorti) et remonte pendant le vol.
    let hipY = this.hipBase - 0.045 * run * gaitW * midStance;
    const swayIdle = 0.012 * Math.sin((TAU * this.time) / 6.5) * (1 - gaitW);
    const hipX = this.legs[0].side * 0.02 * gaitW * (1 - run) * Math.cos(TAU * (p0 - duty / 2)) + swayIdle;
    const pelvisYaw = -this.legs[0].side * gaitW * mix(0.1, 0.13, run) * Math.min(1, v / 1.5) * Math.cos(TAU * p0);
    const pelvisRoll = this.legs[0].side * 0.045 * gaitW * (1 - 0.5 * run) * Math.cos(TAU * (p0 - duty / 2)) + swayIdle * 1.5;
    for (const l of this.legs) {
      if (l.state !== 'stance') continue;
      const jx = hipX + l.side * BODY.hipHalf * Math.cos(pelvisYaw);
      const jz = -l.side * BODY.hipHalf * Math.sin(pelvisYaw);
      const dx = l.ankle.x - jx, dz = l.ankle.z - jz;
      const room = Math.sqrt(Math.max(0.04, (0.995 * REACH) ** 2 - dx * dx - dz * dz));
      hipY = smin(hipY, l.ankle.y + room - l.side * BODY.hipHalf * Math.sin(pelvisRoll), 0.03);
    }

    const breath = Math.sin((TAU * this.time) / 3.8);
    const spinePitch = 0.04 + 0.11 * run * gaitW + clamp(this.accel * 0.025, -0.14, 0.22) + breath * 0.012 * (1 - gaitW);
    const spineYaw = -mix(0.6, 1.0, run) * pelvisYaw;
    const idleLook = 0.3 * Math.sin(this.time * 0.29) * Math.sin(this.time * 0.11) * (1 - gaitW);
    this.look = follow(this.look, clamp(this.turn * 0.16, -0.5, 0.5) + idleLook, dt, 0.2);

    const armAmp = gaitW * Math.min(1, mix(0.2 + 0.13 * v, 0.55 + 0.07 * v, run));
    const arms = this.legs.map((_l, i) => {
      const p = frac(this.phase + i * 0.5);
      // Le bras part en arrière quand la jambe du même côté avance.
      const pitch = -armAmp * Math.cos(TAU * (p - 0.06)) + (0.05 + 0.08 * run) * gaitW + 0.03 * breath * (1 - gaitW);
      return {
        pitch,
        roll: 0.09 + 0.04 * run,
        elbow: mix(0.18, 0.25, gaitW) + mix(0, 1.25, run) + Math.max(0, pitch) * mix(0.45, 0.35, run),
      };
    }) as [ArmPose, ArmPose];

    return {
      hipX,
      hipY,
      pelvisYaw,
      pelvisRoll,
      spinePitch,
      spineYaw,
      spineRoll: -pelvisRoll * 0.7,
      headPitch: -spinePitch * 0.7,
      headYaw: -(spineYaw + pelvisYaw) * 0.8 + this.look,
      breath,
      fist: run * gaitW,
      legs: this.legs.map((l) => ({ ankle: l.ankle, pitch: l.pitch, yaw: l.yaw })) as [LegPose, LegPose],
      arms,
    };
  }
}
