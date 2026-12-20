import * as THREE from 'three';
import type { SkeletonDriver } from './skeletonDriver';

/**
 * Pieds ancrés au sol par-dessus les clips capturés.
 *
 * Quand un pied touche le sol, sa position est retenue dans un « sol virtuel » qui défile sous le
 * personnage à sa vitesse réelle (dans le jeu, le personnage reste au centre et c'est la carte qui bouge).
 * Tant que le pied reste posé, la jambe est replacée par cinématique inverse pour qu'il ne glisse pas,
 * même quand la cadence du clip ne colle pas exactement à la vitesse. Fondus courts à la pose et au lever.
 */
type Leg = { locked: boolean; anchor: THREE.Vector3; w: number };

const _a = new THREE.Vector3(), _l = new THREE.Vector3(), _t = new THREE.Vector3(), _p = new THREE.Vector3();

export class FootLock {
  private readonly legs: Leg[] = [0, 1].map(() => ({ locked: false, anchor: new THREE.Vector3(), w: 0 }));
  /** Position du sol virtuel (repère du parent du personnage). */
  private readonly ground = new THREE.Vector3();

  constructor(private readonly character: THREE.Object3D, private readonly driver: SkeletonDriver) {}

  /** speed : vitesse du personnage en m/s, dans son propre repère (comme pour rig.update). */
  update(dt: number, speed: number): void {
    const c = this.character;
    const k = c.scale.x;
    const yaw = c.rotation.y;
    this.ground.x += Math.sin(yaw) * speed * k * dt;
    this.ground.z += Math.cos(yaw) * speed * k * dt;
    c.updateMatrixWorld(true);
    const restY = this.driver.restAnkleY;
    // Le personnage peut bouger lui-même (labo) ou rester au centre pendant que la carte défile (jeu) :
    // on suit le sol en retirant le déplacement déjà fait par le personnage.
    const here = c.getWorldPosition(_p);
    for (let i = 0; i < 2; i++) {
      const leg = this.legs[i];
      const a = this.driver.ankleWorld(i, _a);
      const yLocal = c.worldToLocal(_l.copy(a)).y;
      const contact = yLocal < restY + 0.03;
      if (contact && !leg.locked && leg.w < 0.5) {
        leg.locked = true;
        leg.anchor.copy(a).add(this.ground).sub(here);
      }
      const target = _t.copy(leg.anchor).sub(this.ground).add(here);
      if (leg.locked) {
        // Trop étiré (virage sur place, demi-tour) ou pied levé : on relâche en douceur.
        const far = Math.hypot(target.x - a.x, target.z - a.z) / k > 0.22;
        if (!contact || far) leg.locked = false;
      }
      leg.w = THREE.MathUtils.clamp(leg.w + (leg.locked ? dt / 0.05 : -dt / 0.14), 0, 1);
      if (leg.w <= 0) continue;
      target.y = a.y;
      this.driver.solveLeg(i, target.lerp(a, 1 - leg.w));
    }
  }
}
