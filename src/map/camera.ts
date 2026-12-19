import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import { MAX_SPEED, type Player } from '../input/location';

const angleDiff = (from: number, to: number) => ((to - from + 540) % 360) - 180;

export const MIN_ZOOM = 16.5;
export const MAX_ZOOM = 21;
/** Rotation max de la caméra (°/s). */
const CAM_TURN = 70;
/** Raideur du ressort de rotation (rad/s) : plus bas = plus doux. */
const CAM_STIFFNESS = 1.8;
const LEAD = 0.25;

/**
 * Caméra à la 3e personne, centrée sur le personnage.
 * - regarde toujours dans la direction du personnage (elle se place derrière lui),
 * - zoom libre au pincement (mobile) ou à la molette (PC),
 * - recule un peu quand on court vite.
 */
export class FollowCamera {
  bearing = 0;
  private bearingRate = 0;
  private readonly lead = { east: 0, north: 0 };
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
    // Rotation amortie (ressort) : la caméra démarre et s'arrête en douceur, sans coup de volant.
    // Elle se replace derrière le personnage seulement quand il avance (pas de demi-tour quand il revient vers elle).
    const follow = player.speed > 0.5 && Math.abs(diff) < 115;
    const w = CAM_STIFFNESS * (0.35 + 0.65 * Math.sqrt(speedFrac));
    const acc = (follow ? w * w * diff : 0) - 2 * w * this.bearingRate;
    this.bearingRate = Math.max(-CAM_TURN, Math.min(CAM_TURN, this.bearingRate + acc * dt));
    this.bearing = (this.bearing + this.bearingRate * dt + 360) % 360;
    // Anticipation devant le personnage, lissée elle aussi.
    const k = Math.min(1, dt * 2.5);
    this.lead.east += (player.velocity.east * LEAD - this.lead.east) * k;
    this.lead.north += (player.velocity.north * LEAD - this.lead.north) * k;
    // Zoom et inclinaison fixes en déplacement : la ville garde toujours la même taille à l'écran.
    this.speedOffset = 0;
    this.pitch = 60;

    if (this.focusZoom !== null) {
      // Gros plan fixe sur le personnage (création du personnage).
      this.applying = true;
      // Le personnage est remonté au-dessus du panneau de création.
      const padding = { top: 0, bottom: Math.round(window.innerHeight * 0.5), left: 0, right: 0 };
      this.map.jumpTo({ center: [player.position.lng, player.position.lat], bearing: this.bearing, zoom: this.focusZoom, pitch: 72, padding });
      this.applying = false;
      return;
    }
    const c = offsetMeters(player.position, this.lead.east, this.lead.north);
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
