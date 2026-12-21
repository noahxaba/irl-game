import type * as THREE from 'three';
import type { Appearance } from './appearance';
import type { CharacterRig } from './rig';
import { RealisticCharacter } from './realistic';
import { StylizedCharacter } from './stylized';

/** Personnage du joueur ou d'un PNJ : réaliste si une personne est choisie, sinon stylisé réglable. */
export type AppearanceRig = CharacterRig & { applyAppearance(a: Appearance): void };

export async function createCharacter(a: Appearance, withRing = true): Promise<AppearanceRig> {
  if (a.person) {
    try {
      return await RealisticCharacter.create(a, withRing);
    } catch (err) {
      console.warn('[IRL] Personne réaliste non chargée, personnage stylisé à la place.', err);
    }
  }
  const rig = await StylizedCharacter.create(a, withRing);
  // Le corps et les vêtements projettent une ombre (l'anneau au sol, non).
  rig.object.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) o.castShadow = true; });
  return rig;
}
