/**
 * Studio de rendu des images de la boutique (page de développement, non publiée) : habille un personnage avec un
 * article du catalogue et rend une image détourée. Piloté par rendu.cjs.
 */
import * as THREE from 'three';
import { createCharacter } from '../../src/characters/factory';
import { DEFAULT_APPEARANCE, type Appearance } from '../../src/characters/appearance';
import type { Gear } from '../../src/shop/catalog';
import { sunsetEnvironment } from '../../src/core/envLight';

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.append(renderer.domElement);

export type Shot = {
  person?: string; traits?: number; gear: Gear; w: number; h: number; yaw?: number; dist: number; y: number; look: number; x?: number; fov?: number; t?: number;
  /** Rotations (axe du monde x, y, z en radians) ajoutées aux os, pour la pose de la photo. */
  pose?: Record<string, [number, number, number]>;
  bg?: string; height?: number;
  /** Réglages d'éditeur en plus (visage ou coiffure d'une autre personne, couleurs). */
  mix?: Partial<Appearance>;
};

async function shoot(s: Shot): Promise<string> {
  const { person = 'm05' } = s;
  const rig = await createCharacter({ ...DEFAULT_APPEARANCE, person: person || undefined, traits: s.traits ?? 0.5, height: s.height ?? 1.78, gear: s.gear, ...(s.mix ?? {}) }, false);
  renderer.setPixelRatio(1);
  renderer.setSize(s.w, s.h, false);
  renderer.domElement.style.width = s.w + 'px';
  const scene = new THREE.Scene();
  if (s.bg) scene.background = new THREE.Color(s.bg);
  scene.environment = sunsetEnvironment(renderer);
  scene.environmentIntensity = 0.4;
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x59607e, 0.9));
  const key = new THREE.DirectionalLight(0xfff0d8, 2.1);
  key.position.set(1.6, 2.8, 3);
  const rimA = new THREE.DirectionalLight(0xff8fc0, 2.0);
  rimA.position.set(-2.6, 2.2, -2.4);
  const rimB = new THREE.DirectionalLight(0x9fd0ff, 1.8);
  rimB.position.set(2.8, 1.6, -2.2);
  scene.add(key, rimA, rimB, rig.object);
  for (let i = 0; i < 12; i++) rig.update(1 / 30, 0);
  rig.object.rotation.y = 0;
  rig.object.updateMatrixWorld(true);
  const q = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion();
  for (const [name, r] of Object.entries(s.pose ?? {})) {
    const b = rig.object.getObjectByName(name);
    if (!b) continue;
    q.setFromEuler(new THREE.Euler(...r));
    b.getWorldQuaternion(wq); b.parent!.getWorldQuaternion(pq);
    b.quaternion.copy(pq.invert().multiply(q.multiply(wq)));
    b.updateMatrixWorld(true);
  }
  rig.object.rotation.y = s.yaw ?? 0;
  const cam = new THREE.PerspectiveCamera(s.fov ?? 24, s.w / s.h, 0.05, 30);
  cam.position.set(s.x ?? 0, s.y, s.dist);
  cam.lookAt(s.x ?? 0, s.look, 0);
  renderer.render(scene, cam);
  const info = { tris: renderer.info.render.triangles, calls: renderer.info.render.calls };
  (window as any).__info = info;
  rig.dispose?.();
  return renderer.domElement.toDataURL('image/png');
}
(window as any).__shoot = shoot;
