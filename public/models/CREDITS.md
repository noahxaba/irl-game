# Crédits des modèles 3D

- `hero.glb` : corps de base, vêtements (male_casualsuit01), coiffures (afro01, short01), yeux, sourcils et cils
  créés par Noah avec MakeHuman / MPFB et le pack « MakeHuman system assets » (licence CC0).
  Forme « muscle » : targets MakeHuman de MPFB 2 (licence CC0). Exporté avec `tools/blender/export_hero.py`.
  Mouvements : calculés en direct par le jeu (`src/characters/gait.ts`), plus d'animations enregistrées.
- Baskets : construites en code par le jeu.
- `ubc_male.glb`, `ubc_female.glb` : corps de base des personnages stylisés (joueur et passants), tirés du pack
  « Universal Base Characters » de Quaternius (quaternius.com, licence CC0). Textures réduites (1024 px, WebP).
  Vêtements, coiffures, barbe et baskets : construits en code par le jeu (`src/characters/stylized.ts`).
