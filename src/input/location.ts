import { type LngLat, offsetMeters, lerpLngLat, distanceMeters, bearingDeg } from '../core/geo';
import type { Joystick } from './joystick';

export type LocationMode = 'gps' | 'sim';

/** Vitesse de déplacement en simulation (m/s). ~ course à pied. */
const SIM_SPEED = 6;

/**
 * Source unique de la position du joueur.
 * - mode "gps" : vraie position du téléphone, lissée.
 * - mode "sim" : déplacement au joystick, pour tester sans sortir.
 */
export class PlayerLocation {
  position: LngLat;
  /** Cap du personnage en degrés (0 = nord). */
  heading = 0;
  mode: LocationMode = 'sim';
  accuracy: number | null = null;
  private target: LngLat;
  private watchId: number | null = null;
  private onError?: (msg: string) => void;

  constructor(start: LngLat, private readonly joystick: Joystick) {
    this.position = { ...start };
    this.target = { ...start };
  }

  setErrorHandler(fn: (msg: string) => void): void {
    this.onError = fn;
  }

  setMode(mode: LocationMode): void {
    this.mode = mode;
    this.joystick.setVisible(mode === 'sim');
    if (mode === 'gps') this.startGps();
    else this.stopGps();
  }

  /** Demande la position une fois (au démarrage) pour placer la caméra. */
  locateOnce(): Promise<LngLat | null> {
    return new Promise((resolve) => {
      if (!('geolocation' in navigator)) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lng: p.coords.longitude, lat: p.coords.latitude }),
        () => resolve(null),
        { enableHighAccuracy: true, timeout: 8000 },
      );
    });
  }

  teleport(p: LngLat): void {
    this.position = { ...p };
    this.target = { ...p };
  }

  /** Appelé à chaque image. dt en secondes. Renvoie true si le joueur bouge. */
  update(dt: number): boolean {
    if (this.mode === 'sim') {
      const { x, y } = this.joystick.value;
      if (x === 0 && y === 0) return false;
      this.position = offsetMeters(this.position, x * SIM_SPEED * dt, y * SIM_SPEED * dt);
      this.target = this.position;
      this.heading = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
      return true;
    }
    const d = distanceMeters(this.position, this.target);
    if (d < 0.05) return false;
    if (d > 0.5) this.heading = bearingDeg(this.position, this.target);
    // Lissage : évite que le personnage "saute" à chaque mise à jour GPS.
    this.position = lerpLngLat(this.position, this.target, Math.min(1, dt * 3));
    return true;
  }

  private startGps(): void {
    if (this.watchId !== null) return;
    if (!('geolocation' in navigator)) {
      this.onError?.('Ce navigateur ne donne pas accès au GPS.');
      return;
    }
    this.watchId = navigator.geolocation.watchPosition(
      (p) => {
        this.target = { lng: p.coords.longitude, lat: p.coords.latitude };
        this.accuracy = p.coords.accuracy;
      },
      (err) => {
        this.onError?.(
          err.code === err.PERMISSION_DENIED
            ? 'Accès au GPS refusé. Autorise la localisation pour ce site, ou reste en mode simulation.'
            : 'GPS indisponible pour le moment.',
        );
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 15000 },
    );
  }

  private stopGps(): void {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }
}
