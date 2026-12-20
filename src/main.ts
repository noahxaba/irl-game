import { DistrictUI } from './map/district';
import { installSurfaces } from './map/surfaces';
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
import { BUILD_ID, watchForUpdates } from './core/update';
import { Joystick } from './input/joystick';
import { Player } from './input/location';
import { AvatarLayer } from './map/avatarLayer';
import { CityDecorLayer } from './map/cityDecor';
import { RoadNetwork } from './map/roads';
import { GltfCharacter, ProceduralCharacter } from './characters/rig';
import { DEFAULT_APPEARANCE, loadAppearance, saveAppearance, type Appearance } from './characters/appearance';
import { openCreator } from './ui/creator';
import { HERO_MODEL } from './characters/roster';
import { StylizedCharacter } from './characters/stylized';
import { FollowCamera } from './map/camera';
import { sunsetCityStyle } from './map/style';
import { StoryEngine } from './story/storyEngine';
import { Hud } from './ui/hud';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
watchForUpdates();

/** Point de départ par défaut : Paris, place de la République. */
const DEFAULT_START: LngLat = { lng: 2.3637, lat: 48.8674 };
const savedStart = Player.lastPosition();
const start = savedStart ?? DEFAULT_START;

const hud = new Hud(document.getElementById('hud')!);
const joystick = new Joystick(document.getElementById('map')!, hud.root);
const player = new Player(start, joystick);

const map = new maplibregl.Map({
  container: 'map',
  style: sunsetCityStyle,
  center: [start.lng, start.lat],
  zoom: 20.3,
  pitch: 60,
  maxPitch: 78,
  minZoom: 16.5,
  maxZoom: 22,
    dragPan: false,
  dragRotate: false,
  keyboard: false,
  doubleClickZoom: false,
  boxZoom: false,
  attributionControl: { compact: true },
  // Anticrénelage matériel : arêtes des immeubles et poteaux nets, sans scintillement.
  canvasContextAttributes: { antialias: true },
});
const camera = new FollowCamera(map, joystick, hud.root);

const avatar = new AvatarLayer(player.position);
const decor = new CityDecorLayer(player.position);
const roads = new RoadNetwork(map, player.position);
player.nav = roads;
// Accès de débogage depuis la console du navigateur.
(window as unknown as { __irl: unknown }).__irl = { map, player, roads, decor };
/** Après un départ ou une téléportation : se poser sur la rue la plus proche dès que les rues sont chargées. */
let snapToStreet = true;
let appearance: Appearance = loadAppearance() ?? DEFAULT_APPEARANCE;
/** Personnage chargé (stylisé ou détaillé) : il change d'apparence sans être reconstruit. */
let gltfRig: { applyAppearance(a: Appearance): void } | null = null;
let previewSpin = false;
function applyAppearance(a: Appearance): void {
  if (gltfRig) gltfRig.applyAppearance(a);
  else avatar.setRig(new ProceduralCharacter(a));
  hud.setProfile(a);
}
applyAppearance(appearance);
const district = new DistrictUI(map, roads, hud.root, () => appearance, look => {
  const next = { ...appearance, ...look };
  saveAppearance(next);
  appearance = next;
  applyAppearance(next);
});

/** Ouvre l'écran de création (au premier lancement, ou depuis le menu). */
async function editCharacter(firstTime: boolean): Promise<void> {
  paused = true;
  previewSpin = true;
  camera.focusZoom = 20.9;
  hud.bottomBar.style.visibility = 'hidden';
  const before = appearance;
  appearance = await openCreator(hud.root, appearance, applyAppearance, firstTime);
  if (appearance !== before) saveAppearance(appearance);
  applyAppearance(appearance);
  camera.focusZoom = null;
  previewSpin = false;
  hud.bottomBar.style.visibility = '';
  paused = false;
}
let objectiveMarker: maplibregl.Marker | null = null;
let objectiveTarget: LngLat | null = null;
let paused = true;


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
      paused = true;
      const fill = (t: string) => t.replaceAll('{joueur}', appearance.name || 'toi');
      await hud.dialogue(e.step.dialogue.map((l) => ({ speaker: fill(l.speaker), text: fill(l.text) })), e.step.title);
      paused = false;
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
  paused = true;
  await hud.screen(chapter.title, [chapter.intro], ['Commencer']);
  paused = false;
  story.start(player.position);
}

// --- Boutons -------------------------------------------------------------
hud.actionBtn.addEventListener('click', async () => {
  const chapter = story.chapter;
  const target = story.currentTarget();
  const lines = [chapter ? chapter.title : 'Aucune mission'];
  if (target) lines.push(`Objectif à ${Math.round(distanceMeters(player.position, target))} m. Suis la flèche en haut de l’écran.`);
  await hud.screen('Missions', lines, ['Fermer']);
});
hud.menuBtn.addEventListener('click', async () => {
  const c = await hud.screen('Menu', [`Renaissance v0.7 · build ${BUILD_ID}`], ['Reprendre', 'Mon personnage', 'Me téléporter à ma position (GPS)', 'Recommencer l’histoire']);
  if (c === 1) await editCharacter(false);
  if (c === 2) await teleportToGps();
  if (c === 3) {
    resetSave();
    location.reload();
  }
});

async function teleportToGps(): Promise<boolean> {
  hud.toast('Recherche de ta position…', 10000);
  const here = await Player.locateOnce();
  if (!here) {
    hud.toast('Position introuvable. Vérifie que la localisation est autorisée pour ce site.', 6000);
    return false;
  }
  player.teleport(here);
  snapToStreet = true;
  story.reanchor(here);
  hud.toast('Téléporté à ta position réelle.');
  return true;
}

/**
 * Le héros (comme les passants) est le personnage stylisé : corps lisse de base + vêtements,
 * cheveux et baskets construits en code, animé par le moteur de démarche.
 * ?hero=detaille reprend l'ancien modèle MakeHuman (public/models/hero.glb), ?hero=simple le personnage simple.
 * Pour tester un autre modèle sans le publier : ajoute ?model=<adresse du .glb> au lien.
 */
const modelOverride = new URLSearchParams(location.search).get('model');
const heroMode = new URLSearchParams(location.search).get('hero');
async function loadHeroModel(): Promise<void> {
  if (heroMode === 'simple') return;
  if (modelOverride === null && heroMode !== 'detaille') {
    try {
      const rig = await StylizedCharacter.create(appearance);
      gltfRig = rig;
      avatar.setRig(rig);
    } catch (err) {
      console.warn('[IRL] Personnage stylisé non chargé, personnage provisoire conservé.', err);
    }
    return;
  }
  const url = modelOverride ?? HERO_MODEL.url;
  try {
    if (!modelOverride) {
      const head = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      if (!head.ok) return; // pas encore de modèle : on garde le personnage provisoire
    }
    const toon = new URLSearchParams(location.search).get('toon') === '1';
    const rig = await GltfCharacter.load(url, { ...HERO_MODEL.options, illustrated: HERO_MODEL.options.illustrated || toon });
    gltfRig = rig;
    rig.applyAppearance(appearance);
    avatar.setRig(rig);
    console.info('[IRL] Modèle chargé, animations :', rig.availableClips.join(', '));
  } catch (err) {
    console.warn('[IRL] Modèle 3D non chargé, personnage provisoire conservé.', err);
    if (modelOverride) hud.toast('Le modèle 3D n’a pas pu être chargé.', 5000);
  }
}

// --- Boucle de jeu -------------------------------------------------------
let last = performance.now();
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  // Joystick relatif à l'écran tel qu'il est maintenant : le doigt indique toujours la direction vue à l'écran.
  if (!paused && !hud.root.querySelector('.overlay')) {
    camera.orient(dt, player);
    player.update(dt, camera.bearing);
  } else {
    joystick.reset();
    player.stop();
  }
  if (previewSpin) player.heading = (player.heading + dt * 40) % 360;
  const moving = player.speed > 0.3;
  avatar.setPose(player.position, player.heading, player.speed, dt, player.turnRate);
  decor.follow(player.position, camera.bearing);
  roads.follow(player.position);
  if (snapToStreet && roads.ready) {
    const p = roads.nearestStreet(player.position);
    if (p) {
      player.position = p;
      snapToStreet = false;
    }
  }
  camera.update(dt, player);
  district.tick(player.position, paused);
  if (moving && !paused) story.check(player.position);
  if (objectiveTarget) {
    const d = distanceMeters(player.position, objectiveTarget);
    hud.updateObjective(d, bearingDeg(player.position, objectiveTarget) - camera.bearing);
  }
  requestAnimationFrame(tick);
}

// --- Démarrage -----------------------------------------------------------
map.on('load', async () => {
  try { installSurfaces(map); } catch (e) { console.warn('Textures indisponibles', e); }
  map.addLayer(decor);
  map.addLayer(avatar);
  void loadHeroModel();
  requestAnimationFrame(tick);
  const actions = ['Me téléporter où je suis (GPS)', savedStart ? 'Reprendre où j’étais' : 'Partir de Paris'];
  const choice = await hud.screen(
    'IRL',
    [
      'Pouce gauche pour marcher ou courir, pouce droit pour regarder autour de toi. Sur PC, utilise ZQSD et glisse à droite. R recentre la caméra.',
    ],
    actions,
  );
  const teleported = choice === 0 && (await teleportToGps());
  if (!loadAppearance()) await editCharacter(true);
  paused = false;
  if (story.started && !teleported) story.resume();
  else await startChapter();
});
