# Notes pour Claude

- Projet de Noah, qui écrit en français : commentaires, textes du jeu et messages en français.
- Jeu original : ne jamais reprendre de noms, personnages, logos ou contenus d'une licence existante.
- Noah veut que Claude avance seul sur tout ce qu'il peut faire ; le prévenir avant un changement de stack.
- Vérifier `npm run build` avant chaque push.
- Les missions sont des données dans `src/story/chapters.ts` ; garder le moteur générique.
- Attribution OpenStreetMap obligatoire et visible sur la carte.
- Règle d'or de Noah : la caméra suit toujours le joueur (dynamique) et se place derrière lui dans le sens de la marche. Plus de joystick (décision du 2026-12-20) : toucher la carte = y aller par les rues, doigt appuyé = avancer (départ vers le doigt), puis glisser à gauche ou à droite pour tourner ; la caméra passe derrière le perso en 0,3 s dès qu'il avance. Tout se joue en déplacement libre ; le GPS sert seulement à se téléporter à sa vraie position au lancement.
- Direction artistique : coucher de soleil (violet, rose, pêche, orange), style illustré néo-rétro, cel-shading avec contours. Palette dans `src/map/style.ts`.
