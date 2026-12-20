# Outils Blender (conversion des personnages MakeHuman)

Scripts lancés avec le module Python de Blender (`pip install bpy==5.3.1`).

- `export_glb.py entree.blend sortie.glb anims.py` : nettoie le personnage MPFB
  (supprime les aides cachées, matériaux simples, textures 1024 px) et exporte en GLB
  avec ses formes (traits) et les animations de `anims.py`.
- `anims.py` : animations repos / marche / course créées par script sur le squelette MakeHuman.
- `render_pose.py entree.blend prefixe [script.py] [images]` : images de contrôle (face, profil).
  Sans carte graphique : `EGL_PLATFORM=surfaceless`.
- `export_hero.py entree.blend sortie.glb dossier_targets` : export « réaliste » du héros
  (textures 2048 px, relief des vêtements, peau gardée sous les habits pour le débardeur,
  forme « muscle » transférée aux vêtements, sans animations). Les targets viennent de
  MPFB 2 (CC0) : `git clone --depth 1 --filter=blob:none --sparse https://github.com/makehumancommunity/mpfb2`
  puis `git sparse-checkout set src/mpfb/data/targets/macrodetails`.
