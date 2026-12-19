# Modèles 3D des personnages

Déposer ici les personnages au format **.glb** (glTF binaire). Le jeu charge
automatiquement `hero.glb` pour le héros ; sinon il garde le personnage provisoire.

## Cahier des charges

- **Original** : aucun visage, tenue, tatouage ou logo repris d'un jeu ou d'une personne réelle.
- **Style** : illustré réaliste, proportions adultes réalistes, palette du jeu (coucher de soleil).
  Le jeu ajoute lui-même l'ombrage illustré et le contour (option `illustrated`).
- **Format** : un seul fichier `.glb`, textures incluses, orienté vers +Z, debout en position neutre.
- **Poids** : idéalement moins de 25 000 triangles et 8 Mo (le jeu tourne sur mobile).
- **Squelette** : humanoïde (le squelette Mixamo convient).
- **Animations** dans le même fichier, nommées avec ces mots :
  - `idle` (repos) · `walk` (marche) · `run` (course) · `aim` (visée, optionnel)

## Tester un modèle sans le publier

Ajouter `?model=` suivi de l'adresse du fichier au lien du jeu, par exemple :
`https://noahxaba.github.io/irl-game/?model=https://exemple.com/mon-perso.glb`
