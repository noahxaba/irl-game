# Fiche personnage : Ray Duval (allié)

> Décision de Noah (19/12/2026) : le héros du mode histoire est **le personnage créé par le joueur**.
> Ray devient un allié de l'histoire : c'est lui qui recommande le joueur à Vex. Sa fiche sert pour son modèle 3D (personnage non jouable).

## Identité
- **Nom :** Rayan « Ray » Duval
- **Âge :** 27 ans
- **Rôle :** allié du joueur dans le mode histoire (personnage non jouable)
- **Histoire :** ancien coursier de nuit, il connaît chaque raccourci de la ville. Criblé de dettes, il accepte un premier « colis » pour Vex, et met le doigt dans un réseau qui le dépasse.
- **Caractère :** calme, débrouillard, ironique ; loyal envers les siens, méfiant envers tous les autres.

## Apparence
- Silhouette athlétique et sèche (coureur, pas bodybuilder), 1,80 m.
- Peau brun chaud, cheveux noirs bouclés courts sur le dessus, côtés dégradés.
- Barbe de trois jours, petite cicatrice qui coupe le sourcil gauche.
- Regard concentré, mâchoire marquée.

## Tenue (signature du personnage)
- Bomber **bleu canard** (teal), manches retroussées, doublure orange visible au col.
- T-shirt **crème** uni.
- Pantalon de jogging cargo **indigo foncé**, resserré aux chevilles.
- Baskets **orange** à semelle blanche.
- Sacoche bandoulière noire, montre connectée au poignet gauche.
- À éviter : chemise à motifs, débardeur blanc, pantalon cargo beige (trop proches de jeux existants).

## Couleurs
Bleu canard `#1fb5a8` · Crème `#fff4ea` · Indigo `#2d2a5a` · Orange `#ff8a3d` · Peau `#c98558`

---

## Étape 1 : image de référence (générateur d'images gratuit)

Les générateurs comprennent mieux l'anglais. Copier ce texte :

```
Full body character design sheet of an original character, front view, standing in A-pose,
arms slightly away from the body, neutral expression, plain light grey background,
even soft studio lighting, no shadows, no props, no weapons.
A 27-year-old athletic man, warm brown skin, short curly black hair with faded sides,
light stubble, small scar cutting through the left eyebrow.
Wearing a teal bomber jacket with sleeves pushed up and orange lining at the collar,
plain cream t-shirt, dark indigo cargo jogger pants tapered at the ankles,
orange sneakers with white soles, black crossbody bag, smartwatch on left wrist.
Stylized realistic illustration, clean ink outlines, cel-shaded, neo-retro game art,
high detail, full body visible from head to feet.
```

Puis générer la **vue de dos** et la **vue de profil** en remplaçant `front view` par `back view`, puis `side view`.

**Conseils :** garder l'éclairage neutre (pas de coucher de soleil sur l'image : le jeu ajoute lui-même l'ambiance), le corps entier visible, rien dans les mains.

## Étape 2 : modèle 3D (Meshy, offre gratuite)
1. Sur meshy.ai : **Image to 3D**, importer la vue de face (et les autres vues si l'option multi-vues est proposée).
2. Activer la texture. Si on peut choisir, viser environ 20 000 triangles.
3. Télécharger en **FBX** (pour Mixamo) et en **GLB**.
4. Crédit obligatoire en offre gratuite : « Modèle 3D créé avec Meshy » (on l'ajoutera aux crédits du jeu).

## Étape 3 : animations (Mixamo, gratuit)
1. Sur mixamo.com : **Upload Character**, importer le FBX, placer les repères (menton, poignets, coudes, genoux, aine).
2. Télécharger ces animations en **FBX**, la première **With Skin**, les autres **Without Skin** :
   - `Idle` (repos)
   - `Walking` (marche) avec l'option **In Place**
   - `Running` (course) avec l'option **In Place**
   - `Pistol Idle` ou `Pistol Aim` (visée)
3. Envoyer tous les fichiers à Claude dans le fil du projet : il les assemble en `public/models/ray.glb`.
