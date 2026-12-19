import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// Le worker de MapLibre est un fichier séparé : on le fait empaqueter par Vite.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import '@fontsource/bebas-neue/400.css';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/700.css';
import './style.css';
import { bearingDeg, distanceMeters, type LngLat } from './core/geo';
import { resetSave } from './core/save';
import { Joystick } from './input/joystick';
import { PlayerLocation } from './input/location';
import { AvatarLayer } from './map/avatarLayer';
import { sunsetCityStyle } from './map/style';
import { StoryEngine } from './story/storyEngine';
import { Hud } from './ui/hud';

/** Point de départ si le GPS n'est pas disponible : Paris, place de la République. */
const FALLBACK_START: LngLat = { lng: 2.3637, lat: 48.8674 };

maplibregl.setWorkerUrl(maplibreWorkerUrl);

const hud = new Hud(document.getElementById('hud')!);
const joystick = new Joystick(hud.root);
const player = new PlayerLocation(FALLBACK_START, joystick);
player.setErrorHandler((m) => hud.toast(m, 6000));

const map = new maplibregl.Map({
  container: 'map',
  style: sunsetCityStyle,
  center: [FALLBACK_START.lng, FALLBACK_START.lat],
  zoom: 18.3,
  pitch: 62,
  maxPitch: 78,
  attributionControl: { compact: true },
});

const avatar = new AvatarLayer(player.position);
let followCamera = true;
let objectiveMarker: maplibregl.Marker | null = null;
let objectiveTarget: LngLat | null = null;

const story = new StoryEngine(async (e) => {
  switch (e.type) {
    case 'objective': {
      objectiveTarget = e.target;
      hud.setObjective(e.step.title);
      objectiveMarker?.remove();
      const dot = document.createElement('div');
      dot.className = 'objective-marker';
      objectiveMarker = new maplibregl.Marker({ element: dot }).setLngLat([e.target.lng, e.target.lat]).addTo(map);
      break;
    }
    case 'reached': {
      objectiveMarker?.remove();
      objectiveMarker = null;
      if (navigator.vibrate) navigator.vibrate(150);
      await hud.dialogue(e.step.dialogue, e.step.title);
      story.advance();
      break;
    }
    case 'chapterComplete':
    case 'allComplete': {
      objectiveTarget = null;
      hud.setObjective(null);
      const title = e.type === 'chapterComplete' ? `${e.chapter.title} terminé` : 'Histoire terminée (pour l’instant)';
      const choice = await hud.screen(title, ['La suite arrive dans une prochaine mise à jour.'], ['Rejouer', 'Fermer']);
      if (choice === 0) {
        resetSave();
        startChapter();
      }
      break;
    }
  }
});

async function startChapter(): Promise<void> {
  const chapter = story.chapter;
  if (!chapter) return;
  await hud.screen(chapter.title, [chapter.intro], ['Commencer']);
  story.start(player.position);
}

// --- Boutons -------------------------------------------------------------
hud.setMode(player.mode);
joystick.setVisible(true);
hud.modeBtn.addEventListener('click', () => {
  player.setMode(player.mode === 'gps' ? 'sim' : 'gps');
  hud.setMode(player.mode);
  hud.toast(player.mode === 'gps' ? 'Mode GPS : déplace-toi pour de vrai.' : 'Mode simulation : utilise le joystick.');
});
hud.recenterBtn.addEventListener('click', () => {
  followCamera = true;
  map.easeTo({ center: [player.position.lng, player.position.lat], zoom: 18.3, pitch: 62 });
});
hud.menuBtn.addEventListener('click', async () => {
  const c = await hud.screen('Menu', ['Prototype · v0.1'], ['Reprendre', 'Recommencer l’histoire']);
  if (c === 1) {
    resetSave();
    location.reload();
  }
});
map.on('dragstart', () => (followCamera = false));
hud.actionBtn.addEventListener('click', async () => {
  const chapter = story.chapter;
  const target = story.currentTarget();
  const lines = [chapter ? chapter.title : 'Aucune mission'];
  if (target) lines.push(`Objectif à ${Math.round(distanceMeters(player.position, target))} m. Suis la flèche en haut de l’écran.`);
  await hud.screen('Missions', lines, ['Fermer']);
});

// --- Boucle de jeu -------------------------------------------------------
let last = performance.now();
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const moving = player.update(dt);
  avatar.setPose(player.position, player.heading, moving, dt);
  if (moving) {
    if (followCamera) map.jumpTo({ center: [player.position.lng, player.position.lat] });
    story.check(player.position);
  }
  if (objectiveTarget) {
    const d = distanceMeters(player.position, objectiveTarget);
    const b = bearingDeg(player.position, objectiveTarget) - map.getBearing();
    hud.updateObjective(d, b);
  }
  requestAnimationFrame(tick);
}

// --- Démarrage -----------------------------------------------------------
map.on('load', async () => {
  map.addLayer(avatar);
  const choice = await hud.screen(
    'IRL',
    [
      'Prototype du mode histoire. La ville réelle autour de toi devient le terrain de jeu.',
      '⚠️ Sécurité : regarde où tu marches, ne joue jamais en conduisant, reste sur la voie publique et respecte les lieux privés.',
    ],
    ['Jouer avec mon GPS', 'Tester en simulation'],
  );
  if (choice === 0) {
    const here = await player.locateOnce();
    if (here) {
      player.teleport(here);
      map.jumpTo({ center: [here.lng, here.lat] });
    } else {
      hud.toast('Position introuvable : départ à Paris, en simulation.', 5000);
    }
    player.setMode(here ? 'gps' : 'sim');
    hud.setMode(player.mode);
  }
  requestAnimationFrame(tick);
  if (story.started) story.resume();
  else await startChapter();
});
