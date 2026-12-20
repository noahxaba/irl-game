import { type LngLat, offsetMeters } from '../core/geo';
import type { Joystick } from './joystick';
import type { Navigator } from '../map/roads';

/** Vitesse max au joystick poussé à fond (m/s). Le perso est affiché ×2,5 : ça correspond à un sprint. */
export const MAX_SPEED = 10;
/** Temps pour atteindre la vitesse visée (s) : un peu d'élan au départ, arrêt net. */
const ACCEL_TIME = 0.105;
const BRAKE_TIME = 0.055;
/** Rotation du personnage : ressort amorti (pivote vite, sans à-coup ni dépassement). */
const TURN_STIFFNESS = 27; // rad/s
const MAX_TURN_RATE = 950; // °/s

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
  nav: Navigator | null = null;

  constructor(start: LngLat, private readonly joystick: Joystick) {
    this.position = { ...start };
  }

  get speed(): number {
    return Math.hypot(this.velocity.east, this.velocity.north);
  }

  private steer(diff: number, dt: number): void {
    const step = Math.sign(diff) * Math.min(MAX_TURN_RATE * dt, Math.abs(diff) * (1 - Math.exp(-TURN_STIFFNESS * dt)));
    this.turnRate = step / Math.max(dt, .001);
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

  stop(): void {
    this.currentSpeed = this.turnRate = this.velocity.east = this.velocity.north = 0;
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
    if (dt <= 0) return;
    const targetSpeed = MAX_SPEED * push ** 1.4;
    const wanted = push ? (cameraBearingDeg + Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : this.heading;
    this.steer(angleDiff(this.heading, wanted), dt);
    const tau = targetSpeed > this.currentSpeed ? ACCEL_TIME : BRAKE_TIME;
    this.currentSpeed += (targetSpeed - this.currentSpeed) * (1 - Math.exp(-dt / tau));
    if (this.currentSpeed < .05) this.currentSpeed = 0;
    const h = wanted * Math.PI / 180;
    const before = this.position;
    const steps = Math.max(1, Math.ceil(this.currentSpeed * dt / .2));
    for (let n = 0; n < steps && this.currentSpeed; n++) {
      const d = this.currentSpeed * dt / steps;
      const next = offsetMeters(this.position, Math.sin(h)*d, Math.cos(h)*d);
      this.position = this.nav ? this.nav.constrain(this.position, next) : next;
    }
    this.velocity.east = (this.position.lng - before.lng) * 111320 * Math.cos(before.lat*Math.PI/180) / dt;
    this.velocity.north = (this.position.lat - before.lat) * 111320 / dt;
    if (!this.currentSpeed && !this.saveTimer) return;
    this.saveTimer += dt;
    if (!this.currentSpeed || this.saveTimer > 2) {
      this.saveTimer = 0;
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(this.position));
    }
  }
}
