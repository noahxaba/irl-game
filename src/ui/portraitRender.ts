import * as THREE from 'three';
import type { Appearance } from '../characters/appearance';
import { createCharacter } from '../characters/factory';
import { sunsetEnvironment } from '../core/envLight';

/**
 * Portrait du joueur : le haut du corps de son vrai personnage 3D, rendu une fois en image
 * (pas de rendu continu : aucun coût pendant le jeu). Renvoie une image PNG (data URL).
 */
export async function renderPortrait(a: Appearance, size = 192): Promise<string> {
  const rig = await createCharacter(a, false);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.environment = sunsetEnvironment(renderer);
    scene.environmentIntensity = 0.45;
    scene.add(new THREE.HemisphereLight(0xfff6df, 0x6f7f96, 1.8));
    const key = new THREE.DirectionalLight(0xffe6bc, 2.2);
    key.position.set(1.2, 2.5, 3);
    const rim = new THREE.DirectionalLight(0xff9ec4, 1.4);
    rim.position.set(-2, 2, -2);
    scene.add(key, rim, rig.object);
    // Quelques images de la pose d'attente (bras le long du corps, respiration).
    for (let i = 0; i < 8; i++) rig.update(1 / 30, 0);
    const s = a.height / 1.75;
    const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 20);
    camera.position.set(0.2 * s, 1.6 * s, 1.25);
    camera.lookAt(0, 1.54 * s, 0);
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  } finally {
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
