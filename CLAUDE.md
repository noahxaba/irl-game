# Notes pour Claude

- Projet de Noah, qui écrit en français : commentaires, textes du jeu et messages en français.
- Jeu original : ne jamais reprendre de noms, personnages, logos ou contenus d'une licence existante.
- Noah veut que Claude avance seul sur tout ce qu'il peut faire ; le prévenir avant un changement de stack.
- Vérifier `npm run build` avant chaque push.
- Les missions sont des données dans `src/story/chapters.ts` ; garder le moteur générique.
- Attribution OpenStreetMap obligatoire et visible sur la carte.
- Règle d'or de Noah : la caméra suit toujours le joueur (dynamique) et se place derrière lui dans le sens de la marche. Plus de joystick (décision du 2026-12-20) : toucher la carte = y aller par les rues, poser le doigt n'importe où et glisser = stick flottant invisible, relatif à la caméra (haut = devant, bas = demi-tour vers soi) ; la caméra suit en retard et en douceur, seulement selon la part « de côté » de la course (décision du 2026-12-20 après 4 essais). Tout se joue en déplacement libre ; le GPS sert seulement à se téléporter à sa vraie position au lancement.
- Direction artistique : coucher de soleil (violet, rose, pêche, orange), style illustré néo-rétro, cel-shading avec contours. Palette dans `src/map/style.ts`.
- Boutique : chaque article est une donnée dans `src/shop/catalog.ts` (tenue, tête ou dos, payé avec l'argent du jeu) ; les vêtements sont fabriqués par `src/characters/costume/`. Après un nouvel article ou une retouche, refaire les vignettes avec `tools/boutique/rendu.cjs`. Événement de Noël du 1er décembre au 6 janvier (`?noel=1` / `?noel=0` pour forcer).
