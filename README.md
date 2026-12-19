# IRL

Jeu mobile d'action urbaine en monde ouvert, joué sur la vraie carte autour de toi.
Univers, personnages et noms 100 % originaux.

**Statut :** prototype v0.2 du mode histoire (carte 3D au coucher du soleil, départ à ta position, déplacement libre, chapitre 1).

## Lancer le jeu sur ton PC

Prérequis : [Node.js](https://nodejs.org) 22 ou plus, et Git.

```bash
git clone https://github.com/noahxaba/irl-game.git
cd irl-game
npm install
npm run dev
```

Le terminal affiche deux adresses :
- `Local` : à ouvrir sur le PC.
- `Network` (ex. `https://192.168.1.20:5173`) : à ouvrir **sur ton téléphone**, connecté au même Wi-Fi.

Le téléphone affichera un avertissement de sécurité (certificat local) : choisis « Avancé » puis « Continuer ».
C'est normal en développement, et c'est ce HTTPS qui permet d'utiliser le GPS.

Chaque fois que le code change, la page du téléphone se recharge toute seule.

## Tester dehors

Chaque push sur `main` publie automatiquement le jeu (GitHub Actions). L'adresse en ligne est indiquée dans l'onglet *Actions* du dépôt.

## Contrôles

- La partie démarre à ta position réelle, puis tu te déplaces **librement** sur la carte.
- **🕹️ Libre** (par défaut) : joystick en bas à gauche (ou ZQSD / flèches au clavier).
- **📡 GPS** (option) : le personnage suit ta vraie position, pour jouer en marchant.
- **✦** affiche la mission en cours.
- **◎** recentre la caméra, **☰** ouvre le menu.

## Structure

```
src/
  core/    géométrie (distances, caps) et sauvegarde locale
  input/   GPS, simulation et joystick
  map/     style de la carte (OpenStreetMap) et personnage 3D (Three.js)
  story/   chapitres du mode histoire (données) et moteur de progression
  ui/      interface : objectif, dialogues, menus
docs/      document de conception du jeu
```

Pour écrire une nouvelle mission : ajouter une étape dans `src/story/chapters.ts`.

## Feuille de route

1. ✅ Carte 3D, départ GPS + déplacement libre, chapitre 1
2. Scènes d'action : poursuites, combats, véhicules dans les rues réelles
3. Missions ancrées sur de vrais lieux publics (OpenStreetMap)
4. Appli Android / iOS (Capacitor)
5. Mode en ligne (serveur temps réel)

Données cartographiques © OpenStreetMap contributors, tuiles OpenFreeMap.
