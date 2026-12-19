import { type LngLat, offsetMeters } from '../core/geo';
import type { Joystick } from './joystick';

/** Vitesse max au joystick poussé à fond (m/s). */
export const MAX_SPEED = 16;
/** Temps pour atteindre la vitesse visée (s) : donne de l'inertie. */
const ACCEL_TIME = 0.35;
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

  constructor(start: LngLat, private readonly joystick: Joystick) {
    this.position = { ...start };
  }

  get speed(): number {
    return Math.hypot(this.velocity.east, this.velocity.north);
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
    localStorage.setItem(LAST_POS_KEY, JSON.stringify(p));
  }

  /**
   * Appelé à chaque image. Le joystick est relatif à la caméra :
   * pousser vers le haut = avancer dans la direction où regarde la caméra.
   */
  update(dt: number, cameraBearingDeg: number): void {
    const { x, y } = this.joystick.value;
    const b = (cameraBearingDeg * Math.PI) / 180;
    const wantEast = (x * Math.cos(b) + y * Math.sin(b)) * MAX_SPEED;
    const wantNorth = (-x * Math.sin(b) + y * Math.cos(b)) * MAX_SPEED;
    const k = Math.min(1, dt / ACCEL_TIME);
    this.velocity.east += (wantEast - this.velocity.east) * k;
    this.velocity.north += (wantNorth - this.velocity.north) * k;
    if (this.speed < 0.05) {
      this.velocity.east = this.velocity.north = 0;
      return;
    }
    this.position = offsetMeters(this.position, this.velocity.east * dt, this.velocity.north * dt);
    if (this.speed > 0.3) this.heading = ((Math.atan2(this.velocity.east, this.velocity.north) * 180) / Math.PI + 360) % 360;
    this.saveTimer += dt;
    if (this.saveTimer > 2) {
      this.saveTimer = 0;
      localStorage.setItem(LAST_POS_KEY, JSON.stringify(this.position));
    }
  }
}
