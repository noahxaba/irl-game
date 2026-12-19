import type { Map as MlMap } from 'maplibre-gl';
import { offsetMeters } from '../core/geo';
import { MAX_SPEED, type Player } from '../input/location';

const angleDiff = (from: number, to: number) => ((to - from + 540) % 360) - 180;

/**
 * Caméra dynamique : suit toujours le joueur.
 * - se replace doucement derrière lui quand il avance,
 * - recule et s'incline un peu plus quand il va vite,
 * - regarde légèrement devant lui dans le sens de la course.
 */
export class FollowCamera {
  bearing = 0;
  private zoom = 18;
  private pitch = 58;

  constructor(private readonly map: MlMap) {
    // Le joueur est placé un peu sous le centre de l'écran, pour voir plus loin devant.
    map.setPadding({ top: Math.round(window.innerHeight * 0.25), bottom: 0, left: 0, right: 0 });
  }

  update(dt: number, player: Player): void {
    const speedFrac = Math.min(1, player.speed / MAX_SPEED);
    if (speedFrac > 0.05) {
      const diff = angleDiff(this.bearing, player.heading);
      // Tourne surtout quand le joueur avance ; en pas de côté, la caméra dérive lentement.
      const forward = Math.max(0, Math.cos((diff * Math.PI) / 180));
      const rate = (0.35 + 1.6 * forward) * speedFrac;
      this.bearing = (this.bearing + diff * Math.min(1, dt * rate) + 360) % 360;
    }
    const targetZoom = 18 - 0.75 * speedFrac;
    const targetPitch = 58 + 8 * speedFrac;
    this.zoom += (targetZoom - this.zoom) * Math.min(1, dt * 2);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 2);

    const lead = 0.5; // secondes d'anticipation
    const c = offsetMeters(player.position, player.velocity.east * lead, player.velocity.north * lead);
    this.map.jumpTo({ center: [c.lng, c.lat], bearing: this.bearing, zoom: this.zoom, pitch: this.pitch });
  }
}
