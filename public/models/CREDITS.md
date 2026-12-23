# Crédits des modèles 3D

- `hero.glb` : corps de base, vêtements (male_casualsuit01), coiffures (afro01, short01), yeux, sourcils et cils
  créés par Noah avec MakeHuman / MPFB et le pack « MakeHuman system assets » (licence CC0).
  Forme « muscle » : targets MakeHuman de MPFB 2 (licence CC0). Exporté avec `tools/blender/export_hero.py`.
  Mouvements de l'ancien héros : calculés en direct par le jeu (`src/characters/gait.ts`).
- Baskets : construites en code par le jeu.
- `ubc_male.glb`, `ubc_female.glb` : corps de base des personnages stylisés (joueur et passants), tirés du pack
  « Universal Base Characters » de Quaternius (quaternius.com, licence CC0). Textures réduites (1024 px, WebP).
  Vêtements, coiffures, barbe et baskets : construits en code par le jeu (`src/characters/stylized.ts`).
- `ual_moves.glb` : mouvements capturés (repos, marche, jogging, sprint, danse, saut, gestes…) tirés de la
  « Universal Animation Library » de Quaternius (quaternius.com, licence CC0), faite pour le même squelette que
  les corps ci-dessus. Converti par `tools/blender/export_moves.py` puis allégé par `tools/anim/slim_moves.mjs`
  (squelette seul, rotations, bassin). Reciblés et calés sur la vitesse en jeu par `src/characters/mocap.ts` ;
  pieds ancrés au sol par `src/characters/footLock.ts`.
- `people/*.glb` : personnes réalistes (visages, corps, cheveux et vêtements texturés) tirées de la banque
  « Microsoft Rocketbox » (github.com/microsoft/Microsoft-Rocketbox, licence MIT, © 2020 Microsoft).
  Converties par `tools/rocketbox/` : squelette renommé comme celui des clips de mouvement, même pose de repos,
  textures réduites (1024 px, WebP). Vignettes du créateur (`public/ui/people.webp`) recadrées depuis les images
  d'aperçu de la même banque. Prénoms donnés par le jeu.

# Crédits des textures

- `public/textures/facades/` : matières des murs (brique « Red Brick », pierre « Sandstone Blocks 08 »,
  enduit « White Stucco », béton « Concrete Wall 008 ») tirées de Poly Haven (polyhaven.com, licence CC0).
  Préparées par `tools/facades/prep.py` (détail de couleur et relief réduits, WebP).
