# Banc de fluidité

Mesure le jeu construit sans accès à OpenFreeMap : des tuiles vectorielles synthétiques, aussi denses
qu'un quartier de Paris (îlots d'immeubles mitoyens, rues, parcs, cafés), remplacent les vraies.
Le joueur court tout droit pendant N secondes ; on relève :

- `decorStep` : temps passé à reconstruire le décor à chaque image (max = pire à-coup) ;
- `margin` : distance (m) entre le joueur et le bord du sol détaillé devant lui ;
- `p50` / `p95` : durées d'image (peu parlantes sans GPU : le rendu est logiciel ici) ;
- `verts` : sommets des immeubles 3D.

```sh
npm i --no-save geojson-vt@3 vt-pbf      # une fois
npm run build && npx vite preview --port 4173 &
node tools/perf/harness.cjs https://localhost:4173/ 25
PROF=1 node tools/perf/harness.cjs https://localhost:4173/ 20   # + profil CPU (tools/perf/last.cpuprofile)
```

Playwright doit être installé (il l'est dans l'environnement de Claude).
