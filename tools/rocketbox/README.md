# Personnes réalistes (Microsoft Rocketbox, licence MIT)

Banque de 115 avatars réalistes riggés (github.com/microsoft/Microsoft-Rocketbox). On garde les 40 adultes,
listés dans `src/characters/people.ts` (identifiant du jeu ↔ dossier Rocketbox).

Conversion d'un avatar (module Python de Blender, voir `tools/blender/README.md`, et Pillow + numpy) :

```sh
git clone --filter=blob:none --no-checkout --depth 1 https://github.com/microsoft/Microsoft-Rocketbox rb
cd rb && git sparse-checkout set --no-cone '/Assets/Avatars/Adults/Male_Adult_04/*' && git checkout master && cd ..
python3 tools/rocketbox/prep_textures.py rb/Assets/Avatars/Adults/Male_Adult_04/Textures /tmp/tex
python tools/rocketbox/convert.py rb/Assets/Avatars/Adults/Male_Adult_04/Export/Male_Adult_04.fbx /tmp/tex /tmp/m04.glb
npx @gltf-transform/cli webp /tmp/m04.glb public/models/people/m04.glb --quality 82
```

- `prep_textures.py` : couleur et relief en 1024 px, rugosité tirée de la carte « specular », couleur des cheveux
  étalée sous les zones transparentes (sinon liseré clair au bord des mèches).
- `convert.py` : os « Bip01 … » renommés comme le squelette mannequin des clips (`pelvis`, `thigh_l`, `index_01_l`…),
  os du visage gardés (`face_LEyeBlinkTop`…, pour le clignement et le regard), et **même pose de repos que les clips**
  (bras à l'horizontale, mains et doigts orientés pareil) d'après `ual_rest.json` ; sans ça, les bras traversent le corps.
- `ual_rest.py` : régénère `ual_rest.json` depuis `public/models/ual_moves.glb` si les clips changent.
