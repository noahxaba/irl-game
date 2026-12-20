# Document de conception (brouillon)

## Pitch
Action urbaine en monde ouvert, jouée sur la vraie carte. Chaque partie démarre à ta
position réelle, puis tu te déplaces librement (à pied, plus tard en véhicule) dans ta
ville et partout ailleurs. Missions, rencontres et rivaux apparaissent sur la carte.
Le mode GPS (le personnage suit tes pas) reste une option.

## Piliers
1. **Ta ville est le terrain** : la carte réelle (OpenStreetMap), jamais une ville inventée.
2. **Histoire d'abord** : une progression en chapitres, jouable seul.
3. **Liberté totale** : pas besoin de marcher, on explore la carte comme un monde ouvert.
4. **Direction artistique** : coucher de soleil (violet, rose, pêche, orange), style illustré néo-rétro, cel-shading avec contours.
5. **Original** : aucun nom, personnage, logo ou contenu d'une licence existante.

## Boucle de jeu (cible)
Carte → objectif → déplacement libre (toucher la carte ou doigt appuyé) → arrivée → dialogue / scène d'action → récompense
(argent, réputation, équipement) → objectif suivant.

## Règles de sécurité et de lieux
- Missions seulement dans l'espace public. Exclure écoles, hôpitaux, lieux de culte,
  propriétés privées, voies rapides.
- Avertissement au lancement, rien à faire en se déplaçant vite (détection de vitesse : pause en voiture).
- Rayon de validation large (≥ 20 m) pour tenir compte de l'imprécision GPS.

## Univers (à écrire)
- Nom définitif du jeu : à trouver (« IRL » est provisoire).
- Personnages : Vex (premier contact), ...
- Factions : ...

## Technique
- TypeScript + Vite, MapLibre GL (carte 3D), Three.js (personnages, effets).
- Sauvegarde locale (navigateur), puis compte en ligne.
- Mobile : navigateur pour le prototype, Capacitor pour les stores.
- En ligne (plus tard) : serveur temps réel (Colyseus ou Nakama), validation côté serveur
  des positions pour limiter la triche GPS.
