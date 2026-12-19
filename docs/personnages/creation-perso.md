# Création du personnage du joueur

Décision de Noah (19/12/2026) : chaque joueur crée son propre héros et peut l'adapter à son visage.

## Aujourd'hui (v0.5)
Écran « Crée ton personnage » au premier lancement, et dans le menu ☰ > Mon personnage :
- Identité : nom, couleur de peau, bouton aléatoire
- Cheveux : 6 coiffures, 8 couleurs, barbe
- Corps : taille, corpulence, épaules, hanches
- Tenue : veste avec ou sans, couleurs de veste, haut, pantalon, chaussures

Les réglages sont dans `src/characters/appearance.ts` et enregistrés sur le téléphone.
Le personnage affiché est encore le modèle provisoire construit en code.

## Étape suivante : corps de base détaillé (gratuit)
1. **MakeHuman** (gratuit, modèles libres de droits CC0) : créer un corps de base réaliste
   avec ses réglages de visage et de corps exportés en *blend shapes* (morph targets).
2. **Blender** (gratuit) : ajouter les coiffures et vêtements en pièces séparées,
   réduire le nombre de polygones pour le mobile, exporter en `.glb`.
3. **Mixamo** (gratuit) : animations repos, marche, course, visée.
4. Dans le jeu : chaque curseur de l'écran de création pilote un réglage du modèle
   (forme du visage, nez, yeux, mâchoire, corpulence), et chaque vêtement est un objet
   qu'on affiche ou cache. Le style illustré et le contour sont ajoutés par le jeu.

## Plus tard : à partir d'une photo
Possible, mais une photo de visage est une donnée personnelle sensible (RGPD) :
traitement uniquement sur le téléphone, rien envoyé à un serveur, accord explicite du joueur.
