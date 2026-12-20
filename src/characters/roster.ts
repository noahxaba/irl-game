import type { GltfOptions } from './rig';

/**
 * Personnages du jeu. Déposer les modèles dans public/models/ (format .glb).
 * Voir public/models/README.md pour le cahier des charges.
 */
export const HERO_MODEL: { url: string; options: GltfOptions } = {
  url: './models/hero.glb',
  // Rendu réaliste doux par défaut ; ?toon=1 remet le style illustré (cel-shading + contour).
  options: { height: 1.8, illustrated: false },
};
