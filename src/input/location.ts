import { type LngLat, offsetMeters } from '../core/geo';
import type { Joystick } from './joystick';
import type { Navigator } from '../map/roads';

/** Vitesse max au joystick poussé à fond (m/s). Le perso est affiché ×1,85 : ça correspond à un sprint. */
export const MAX_SPEED = 10;
/**
 * Inertie, en m/s² : on gagne vite de la vitesse au départ, moins vite près du sprint,
 * et on freine plus fort qu'on n'accélère (comme un vrai coureur qui plante ses appuis).
 */
const ACCEL = 26;
const BRAKE = 34;
/** Accélération latérale max : plus on court vite, plus le virage est large. */
const GRIP = 45;
/** Rotation sur place (à l'arrêt ou en marchant lentement), en °/s. */
const PIVOT_RATE = 720;
/** Ressort amorti de la rotation (pivote vite, sans à-coup ni dépassement). */
const TURN_STIFFNESS = 22;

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

  /** persist = false : ne retient pas la position (page de test). */
  constructor(start: LngLat, private readonly joystick: Joystick, private readonly persist = true) {
    this.position = { ...start };
  }

  get speed(): number {
    return Math.hypot(this.velocity.east, this.velocity.north);
  }

  private steer(diff: number, dt: number): void {
    // Rotation limitée par l'adhérence : demi-tour serré en marchant, grande courbe en sprint.
    const maxRate = Math.min(PIVOT_RATE, ((GRIP / Math.max(0.1, this.currentSpeed)) * 180) / Math.PI);
    const step = Math.sign(diff) * Math.min(maxRate * dt, Math.abs(diff) * (1 - Math.exp(-TURN_STIFFNESS * dt)));
    const rate = step / Math.max(dt, 0.001);
    this.turnRate += (rate - this.turnRate) * (1 - Math.exp(-dt / 0.06));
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

  /** Vitesse actuelle (m/s), dans la direction où regarde le personnage. */
  private currentSpeed = 0;
  /** Vitesse de rotation actuelle (°/s, positive = vers la droite). Sert à pencher le personnage dans les virages. */
  turnRate = 0;

  /**
   * Appelé à chaque image. Le joystick est relatif à l'écran :
   * le personnage se tourne vers la direction du doigt (haut = droit devant) et avance là où il regarde,
   * avec de l'élan : il accélère, freine et prend ses virages comme un vrai corps.
   * Petite poussée = marche, poussée à fond = course.
   */
  update(dt: number, cameraBearingDeg: number): void {
    const { x, y } = this.joystick.value;
    const push = Math.min(1, Math.hypot(x, y));
    if (dt <= 0) return;
    let targetSpeed = MAX_SPEED * push ** 1.4;
    const wanted = push ? (cameraBearingDeg + Math.atan2(x, y) * 180 / Math.PI + 360) % 360 : this.heading;
    const diff = angleDiff(this.heading, wanted);
    // Demi-tour en pleine course : on freine d'abord, on se retourne ensuite.
    const reversing = Math.abs(diff) > 120 && this.currentSpeed > 2.5;
    if (reversing) targetSpeed = 0;
    else {
      this.steer(diff, dt);
      // On ralentit naturellement dans les virages serrés.
      targetSpeed *= 1 - 0.4 * Math.min(1, Math.abs(diff) / 100) ** 2;
    }
    if (!push || reversing) this.turnRate *= Math.exp(-dt / 0.08);
    const speeding = targetSpeed > this.currentSpeed;
    const maxDelta = (speeding ? ACCEL * (1 - 0.5 * this.currentSpeed / MAX_SPEED) : BRAKE) * dt;
    const delta = (targetSpeed - this.currentSpeed) * (1 - Math.exp(-dt / 0.09));
    this.currentSpeed += Math.sign(delta) * Math.min(Math.abs(delta), maxDelta);
    if (this.currentSpeed < .05 && !targetSpeed) this.currentSpeed = 0;
    const h = this.heading * Math.PI / 180;
    const before = this.position;
    const steps = Math.max(1, Math.ceil(this.currentSpeed * dt / .2));
    for (let n = 0; n < steps && this.currentSpeed; n++) {
      const d = this.currentSpeed * dt / steps;
      const next = offsetMeters(this.position, Math.sin(h)*d, Math.cos(h)*d);
      this.position = this.nav ? this.nav.constrain(this.position, next) : next;
    }
    this.velocity.east = (this.position.lng - before.lng) * 111320 * Math.cos(before.lat*Math.PI/180) / dt;
    this.velocity.north = (this.position.lat - before.lat) * 111320 / dt;
    if (!this.persist || (!this.currentSpeed && !this.saveTimer)) return;
    this.saveTimer += dt;
    if (!this.currentSpeed || this.saveTimer > 2) {
      this.saveTimer = 0;
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(this.position));
    }
  }
}
