import type { GltfOptions } from './rig';

/**
 * Personnages du jeu. Déposer les modèles dans public/models/ (format .glb).
 * Voir public/models/README.md pour le cahier des charges.
 */
export const HERO_MODEL: { url: string; options: GltfOptions } = {
  url: './models/hero.glb',
  options: { height: 1.8, illustrated: true },
};
