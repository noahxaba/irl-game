import { type LngLat, offsetMeters } from '../core/geo';
import type { Joystick } from './joystick';
import type { Navigator } from '../map/roads';

/** Vitesse max au joystick poussé à fond (m/s). Le perso est affiché ×2,5 : ça correspond à un sprint. */
export const MAX_SPEED = 13;
/** Temps pour atteindre la vitesse visée (s) : un peu d'élan au départ, arrêt net. */
const ACCEL_TIME = 0.22;
const BRAKE_TIME = 0.12;
/** Rotation du personnage : ressort amorti (pivote vite, sans à-coup ni dépassement). */
const TURN_STIFFNESS = 13; // rad/s
const MAX_TURN_RATE = 600; // °/s

const angleDiff = (from: number, to: number) => ((to - from + 540) % 360) - 180;
const LAST_POS_KEY = 'irl.lastPosition.v1';

/**
 * Position et déplacement du joueur.
 * Tout le jeu se joue au joystick (déplacement libre). Le GPS ne sert qu'à
 * se téléporter à sa vraie position au lancement.
 */
export class Player {
  position: LngLat;
  /** Cap du personnage en degrés (0 = nord). */
  heading = 0;
  /** Vitesse actuelle en m/s, vers l'est et le nord. */
  readonly velocity = { east: 0, north: 0 };
  private saveTimer = 0;
  /** Guidage par les rues (facultatif) : le personnage suit la rue et n'en sort pas. */
  nav: Navigator | null = null;

  constructor(start: LngLat, private readonly joystick: Joystick) {
    this.position = { ...start };
  }

  get speed(): number {
    return Math.hypot(this.velocity.east, this.velocity.north);
  }

  /** Ressort critique sur l'angle : accélère puis ralentit la rotation au lieu de la faire d'un coup. */
  private steer(diff: number, dt: number): void {
    const w = TURN_STIFFNESS;
    const acc = w * w * diff - 2 * w * this.turnRate;
    this.turnRate = Math.max(-MAX_TURN_RATE, Math.min(MAX_TURN_RATE, this.turnRate + acc * dt));
    // Ne jamais dépasser la cible en une image.
    let step = this.turnRate * dt;
    if (Math.abs(step) > Math.abs(diff) && Math.sign(step) === Math.sign(diff)) step = diff;
    this.heading = (this.heading + step + 360) % 360;
  }

  /** Vraie position du téléphone, une seule fois. */
  static locateOnce(): Promise<LngLat | null> {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lng: p.coords.longitude, lat: p.coords.latitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 10000 },
      );
    });
  }

  static lastPosition(): LngLat | null {
    try {
      const raw = localStorage.getItem(LAST_POS_KEY);
      return raw ? (JSON.parse(raw) as LngLat) : null;
    } catch {
      return null;
    }
  }

  teleport(p: LngLat): void {
    this.position = { ...p };
    this.velocity.east = this.velocity.north = 0;
    this.currentSpeed = 0;
    localStorage.setItem(LAST_POS_KEY, JSON.stringify(p));
  }

  /** Vitesse actuelle (m/s), toujours dans la direction où regarde le personnage. */
  private currentSpeed = 0;
  /** Vitesse de rotation actuelle (°/s, positive = vers la droite). Sert à pencher le personnage dans les virages. */
  turnRate = 0;

  /**
   * Appelé à chaque image. Le joystick est relatif à l'écran :
   * le personnage part exactement dans la direction du doigt (haut = droit devant).
   * Petite poussée = marche, poussée à fond = course.
   */
  update(dt: number, cameraBearingDeg: number): void {
    const { x, y } = this.joystick.value;
    const push = Math.min(1, Math.hypot(x, y));
    let targetSpeed = 0;
    if (push > 0) {
      targetSpeed = MAX_SPEED * push ** 1.6;
      const wanted = (cameraBearingDeg + (Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
      const target = this.nav ? this.nav.guide(this.position, wanted) : wanted;
      const diff = angleDiff(this.heading, target);
      this.steer(diff, dt);
      // Demi-tour : on ralentit pendant qu'il pivote, pour ne pas glisser de côté.
      targetSpeed *= Math.max(0.25, Math.cos((Math.min(Math.abs(diff), 120) * Math.PI) / 240) ** 2);
    }
    else this.steer(0, dt);
    const tau = targetSpeed > this.currentSpeed ? ACCEL_TIME : BRAKE_TIME;
    this.currentSpeed += (targetSpeed - this.currentSpeed) * Math.min(1, dt / tau);
    if (this.currentSpeed < 0.05) this.currentSpeed = 0;
    const h = (this.heading * Math.PI) / 180;
    this.velocity.east = Math.sin(h) * this.currentSpeed;
    this.velocity.north = Math.cos(h) * this.currentSpeed;
    if (this.currentSpeed === 0) return;
    const next = offsetMeters(this.position, this.velocity.east * dt, this.velocity.north * dt);
    this.position = this.nav ? this.nav.constrain(this.position, next) : next;
    this.saveTimer += dt;
    if (this.saveTimer > 2) {
      this.saveTimer = 0;
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(this.position));
    }
  }
}
