import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import { MAX_SPEED, type Player } from '../input/location';

const angleDiff = (from: number, to: number) => ((to - from + 540) % 360) - 180;

export const MIN_ZOOM = 16.5;
export const MAX_ZOOM = 21;
/** Rotation max de la caméra (°/s). */
const CAM_TURN = 80;

/**
 * Caméra à la 3e personne, centrée sur le personnage.
 * - regarde toujours dans la direction du personnage (elle se place derrière lui),
 * - zoom libre au pincement (mobile) ou à la molette (PC),
 * - recule un peu quand on court vite.
 */
export class FollowCamera {
  bearing = 0;
  /** Zoom choisi par le joueur (pincement / molette). */
  private baseZoom = 19.4;
  private speedOffset = 0;
  private pitch = 60;
  private applying = false;
  /** Zoom imposé (écran de création du personnage), sinon null. */
  focusZoom: number | null = null;

  constructor(private readonly map: MlMap) {

    // Zoom permanent, toujours centré sur le personnage, sans rotation au doigt.
    map.scrollZoom.enable({ around: 'center' });
    map.touchZoomRotate.enable({ around: 'center' });
    map.touchZoomRotate.disableRotation();
    map.on('zoom', () => {
      if (this.applying) return;
      this.baseZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, map.getZoom() + this.speedOffset));
    });
  }

  update(dt: number, player: Player): void {
    const speedFrac = Math.min(1, player.speed / MAX_SPEED);
    const diff = angleDiff(this.bearing, player.heading);
    // Se replace doucement derrière le personnage quand il avance (virage en douceur, sans tourner la tête au joueur).
    // S'il marche vers la caméra (doigt vers le bas), elle ne fait pas de demi-tour brutal : elle attend.
    if (player.speed > 0.5 && Math.abs(diff) < 115) {
      const turn = Math.max(-CAM_TURN, Math.min(CAM_TURN, diff * 1.4 * speedFrac ** 0.5)) * dt;
      this.bearing = (this.bearing + turn + 360) % 360;
    }
    this.speedOffset += (0.35 * speedFrac - this.speedOffset) * Math.min(1, dt * 1.2);
    this.pitch += (60 + 3 * speedFrac - this.pitch) * Math.min(1, dt * 1.2);

    if (this.focusZoom !== null) {
      // Gros plan fixe sur le personnage (création du personnage).
      this.applying = true;
      // Le personnage est remonté au-dessus du panneau de création.
      const padding = { top: 0, bottom: Math.round(window.innerHeight * 0.5), left: 0, right: 0 };
      this.map.jumpTo({ center: [player.position.lng, player.position.lat], bearing: this.bearing, zoom: this.focusZoom, pitch: 72, padding });
      this.applying = false;
      return;
    }
    const lead = 0.2; // secondes d'anticipation devant le personnage
    const c = offsetMeters(player.position, player.velocity.east * lead, player.velocity.north * lead);
    this.applying = true;
    this.map.jumpTo({
      center: [c.lng, c.lat],
      bearing: this.bearing,
      zoom: this.baseZoom - this.speedOffset,
      pitch: this.pitch,
      // Le personnage est placé légèrement sous le centre, pour voir devant lui.
      padding: { top: Math.round(window.innerHeight * 0.12), bottom: 0, left: 0, right: 0 },
    });
    this.applying = false;
  }
}
