# Guide : créer le corps de base avec MakeHuman (gratuit)

On utilise **MPFB**, la version de MakeHuman qui s'installe dans **Blender** (gratuit).
Tu fais la partie visuelle ; Claude s'occupe de l'export, des animations et de l'intégration.

## 1. Installer Blender
- Télécharger Blender sur blender.org (version **4.2 LTS ou plus récente**), l'installer.

## 2. Installer MPFB dans Blender
1. Blender : **Edit > Preferences > Get Extensions**.
2. Chercher **MPFB**, cliquer **Install**.
3. Télécharger le pack **« makehuman system assets »** sur le site MakeHuman Community (page *Asset packs*).
4. Dans la vue 3D, appuyer sur **N** pour ouvrir le panneau latéral, onglet **MPFB**.
5. **Apply assets > Library settings > Load pack from zip file**, choisir le zip, puis **redémarrer Blender**.

## 3. Créer le corps de base
1. Supprimer le cube de départ (clic dessus, touche **Suppr**).
2. MPFB > **New human > From scratch**.
3. Réglages de départ : **Gender 50 %** (corps neutre : les curseurs du jeu feront le reste),
   âge environ 25 ans, muscle et poids au milieu, proportions « idéales ».
4. **Create human**.

## 4. Peau et yeux
- **Apply assets > Skin library** : choisir une peau neutre (le jeu changera la couleur).
- **Apply assets > Eyes**, puis **Eyebrows** et **Eyelashes**.
- Ne pas ajouter de cheveux ni de vêtements pour l'instant : ce seront des pièces séparées.

## 5. Squelette
- **Rigging > Add rig > Add standard rig**, choisir le squelette **game engine**
  (pensé pour les jeux, compatible avec les animations Mixamo après adaptation).

## 6. Enregistrer et envoyer
- **File > Save As** : `corps-base.blend`.
- Envoyer ce fichier à Claude dans le fil du projet.

## 7. (Optionnel) Coiffures et vêtements
Refaire **Apply assets > Hair** et **Clothes** sur une copie du fichier, en essayant
plusieurs coiffures et tenues, et envoyer aussi cette copie : Claude en fera des pièces
interchangeables pour l'écran de création.

## Ce que fait Claude ensuite
- Garde les réglages de visage et de corps sous forme de « formes » réglables (morph targets),
  branchées sur les curseurs de l'écran de création.
- Réduit le nombre de polygones pour le mobile et exporte en `.glb`.
- Ajoute les animations (repos, marche, course, visée) et le style illustré.

## Licence
MakeHuman indique que les personnages créés avec ses ressources de base peuvent être
utilisés librement, y compris dans un jeu commercial. Vérifier la licence de chaque pack
d'assets téléchargé en plus du pack système.
