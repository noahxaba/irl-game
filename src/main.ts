import { Driving } from './input/driving';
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
import { type LngLat } from './core/geo';
import { Lobby } from './map/lobby';
import { BUILD_ID, watchForUpdates } from './core/update';
import { TouchControls } from './input/touchControls';
import { distanceMeters, offsetMeters } from './core/geo';
import { TileStore, setTileStore } from './map/tileStore';
import { FrameBudget } from './core/frameBudget';
import { Player } from './input/location';
import { AvatarLayer } from './map/avatarLayer';
import { CityDecorLayer } from './map/cityDecor';
import { RoadNetwork } from './map/roads';
import { GltfCharacter, ProceduralCharacter } from './characters/rig';
import { DEFAULT_APPEARANCE, loadAppearance, saveAppearance, type Appearance } from './characters/appearance';
import { openCreator } from './ui/creator';
import { HERO_MODEL } from './characters/roster';
import { createCharacter } from './characters/factory';
import { renderPortrait } from './ui/portraitRender';
import { experience } from './map/economy';
import { Shop } from './shop/shop';
import { noelOpen } from './shop/calendar';
import { stamp } from './map/ink';
import { FollowCamera } from './map/camera';
import { sunsetCityStyle } from './map/style';
import { Hud } from './ui/hud';

maplibregl.setWorkerUrl(maplibreWorkerUrl);
watchForUpdates();

/** Point de départ par défaut : Paris, place de la République. */
const DEFAULT_START: LngLat = { lng: 2.3637, lat: 48.8674 };
const savedStart = Player.lastPosition();
const start = savedStart ?? DEFAULT_START;

const hud = new Hud(document.getElementById('hud')!);
// Déplacement au doigt : toucher la carte pour y aller, garder le doigt appuyé pour avancer.
const controls = new TouchControls(document.getElementById('map')!, hud.root, {
  pick: (x, y) => {
    const ll = map.unproject([x, y]);
    const p = { lng: ll.lng, lat: ll.lat };
    // Au-dessus de l'horizon, le point touché part très loin : on l'ignore.
    return distanceMeters(player.position, p) < 400 ? p : null;
  },
  route: (from, to) => roads.route(from, to),
  screen: (p) => map.project([p.lng, p.lat]),
  player: () => player.position,
  bearing: () => camera.bearing,
  showTarget: (p) => {
    if (!p) { targetMarker.remove(); return; }
    targetMarker.setLngLat([p.lng, p.lat]).addTo(map);
  },
});
const player = new Player(start, controls);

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
  // Les écrans de téléphone vont jusqu'à 3 pixels par point : au-delà de 2, la différence ne se voit pas
  // mais coûte plus du double à dessiner. La résolution baisse encore toute seule si le téléphone peine.
  pixelRatio: FrameBudget.startRatio(),
  // Anticrénelage matériel : arêtes des immeubles et poteaux nets, sans scintillement.
  canvasContextAttributes: { antialias: true },
});
const camera = new FollowCamera(map, controls, hud.root);
const frameBudget = new FrameBudget(map);
// Téléphone trop juste même en baissant la résolution : on retire les ombres portées des immeubles.
frameBudget.onStillSlow = () => {
  decor.shadows.setEnabled(false);
  console.info('[IRL] Ombres du soleil coupées pour garder la fluidité.');
};
// Données du quartier préchargées autour du joueur et sur sa trajectoire (décor, rues, mini-carte).
const tiles = new TileStore(map);
setTileStore(tiles);
const targetEl = document.createElement('div');
targetEl.className = 'move-target';
const targetMarker = new maplibregl.Marker({ element: targetEl, pitchAlignment: 'map', rotationAlignment: 'map' });

const avatar = new AvatarLayer(player.position);
const decor = new CityDecorLayer(player.position);
const roads = new RoadNetwork(map, player.position);
player.nav = roads;
// Accès de débogage depuis la console du navigateur.
(window as unknown as { __irl: unknown }).__irl = { map, player, roads, decor, tiles, frameBudget, camera };
/** Après un départ ou une téléportation : se poser sur la rue la plus proche dès que les rues sont chargées. */
let snapToStreet = true;
let appearance: Appearance = loadAppearance() ?? DEFAULT_APPEARANCE;
/** Personnage chargé (stylisé ou détaillé) : il change d'apparence sans être reconstruit. */
const heroMode = new URLSearchParams(location.search).get('hero');
let gltfRig: { applyAppearance(a: Appearance): void } | null = null;
/** Le héros est-il une personne réaliste (true) ou le personnage dessin animé (false) ? */
let heroRealistic: boolean | null = null;
let heroLoad = 0;
function applyAppearance(a: Appearance): void {
  if (gltfRig && heroRealistic !== null && heroRealistic !== !!a.person) void loadStyledHero(a);
  else if (gltfRig) gltfRig.applyAppearance(a);
  else avatar.setRig(new ProceduralCharacter(a));
  hud.setProfile(a);
  schedulePortrait(a);
}
/** Portrait 3D du personnage, refait un instant après la dernière retouche. */
let portraitTimer = 0;
function schedulePortrait(a: Appearance): void {
  if (heroMode === 'simple') return;
  window.clearTimeout(portraitTimer);
  portraitTimer = window.setTimeout(() => {
    renderPortrait(a).then((url) => hud.setPortraitImage(url)).catch((err) => console.warn('[IRL] Portrait non rendu.', err));
  }, 400);
}
applyAppearance(appearance);
const district = new DistrictUI(map, roads, hud.root);
const shop = new Shop({
  root: hud.root,
  district,
  appearance: () => appearance,
  wear: (change) => {
    appearance = { ...appearance, ...change };
    saveAppearance(appearance);
    applyAppearance(appearance);
  },
  // La boutique couvre tout l'écran : la carte se met en veille derrière.
  opened: () => { shopOpen = true; avatar.sleep(true); },
  closed: () => { shopOpen = false; avatar.sleep(false); last = performance.now(); },
});
let shopOpen = false;
district.onShop = () => shop.open();
// Raccourci vers la boutique sur la carte (paquet cadeau pendant les fêtes).
const shopBtn = document.createElement('button');
shopBtn.className = 'irl-shop' + (noelOpen() ? ' noel' : '');
shopBtn.setAttribute('aria-label', 'Boutique');
shopBtn.innerHTML = noelOpen()
  ? '<svg viewBox="0 0 32 32" fill="currentColor" aria-hidden="true"><path d="M3 9h11v6H3Zm15 0h11v6H18ZM5 17h9v12H5Zm13 0h9v12h-9Z"/><path d="M16 8Q7 8 7 4.500 9 1 13 4l3 4 3-4q4-3 6 .500Q25 8 16 8Z" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linejoin="round"/></svg><span class="new">Noël</span>'
  : stamp('skin').innerHTML;
shopBtn.addEventListener('click', () => { if (!paused) shop.open(); });
hud.root.append(shopBtn);
const driving=new Driving(player,roads,hud.root,item=>{
  controls.reset();player.stop();avatar.setVehicle(item);
  if(item)hud.toast(item.name+' · Maintiens Frein pour reculer');
});
district.onDistrict=area=>decor.setDistrict(area);
district.navigate=site=>{
  if(player.driving)return;
  controls.reset();
  if(site)controls.walkTo(site);
};
district.drive=item=>driving.enter(item);
// Niveau du joueur sous son nom, d'après ce qu'il a fait en jeu.
const showLevel = () => {
  const xp = experience(district.state);
  hud.setLevel(xp.level, xp.progress);
};
showLevel();
window.setInterval(showLevel, 1000);

/** Ouvre l'écran de création (au premier lancement, ou depuis le portrait en bas à gauche). */
async function editCharacter(firstTime: boolean): Promise<void> {
  driving.exit();
  paused = true;
  hud.bottomBar.style.visibility = 'hidden';
  const before = appearance;
  appearance = await openCreator(hud.root, appearance, applyAppearance, firstTime);
  if (appearance !== before) saveAppearance(appearance);
  applyAppearance(appearance);
  hud.bottomBar.style.visibility = '';
  paused = false;
}
let paused = true;
hud.profileBtn.addEventListener('click', () => {
  if (!paused) void editCharacter(false);
});
const lobby = new Lobby(hud, district, BUILD_ID,
  () => { void editCharacter(false); },
  () => { void teleportToGps(); },
  () => shop.open());
document.addEventListener('fullscreenchange', () => map.resize());
// Sur l'écran d'accueil iPhone, la fenêtre grandit juste après le lancement :
// la carte se redimensionne à chaque changement pour couvrir tout l'écran.
for (const event of ['pageshow', 'orientationchange']) addEventListener(event, () => requestAnimationFrame(() => map.resize()));
window.visualViewport?.addEventListener('resize', () => requestAnimationFrame(() => map.resize()));

async function teleportToGps(): Promise<boolean> {
  hud.toast('Recherche de ta position…', 10000);
  const here = await Player.locateOnce();
  if (!here) {
    hud.toast('Position introuvable. Vérifie que la localisation est autorisée pour ce site.', 6000);
    return false;
  }
  driving.exit();
  player.teleport(here);
  snapToStreet = true;
  hud.toast('Téléporté à ta position réelle.');
  return true;
}

/**
 * Le héros est une vraie personne réaliste choisie dans le créateur (avatars Rocketbox, voir realistic.ts),
 * ou le personnage stylisé réglable (style « Dessin animé »), animés par les mêmes mouvements capturés.
 * ?hero=detaille reprend l'ancien modèle MakeHuman (public/models/hero.glb), ?hero=simple le personnage simple.
 * Pour tester un autre modèle sans le publier : ajoute ?model=<adresse du .glb> au lien.
 */
const modelOverride = new URLSearchParams(location.search).get('model');
/** Personne réaliste (si choisie) ou personnage dessin animé. */
async function loadStyledHero(a: Appearance): Promise<void> {
  const id = ++heroLoad;
  heroRealistic = !!a.person;
  try {
    const rig = await createCharacter(a);
    if (id !== heroLoad) return rig.dispose?.();
    gltfRig = rig;
    avatar.setRig(rig);
  } catch (err) {
    console.warn('[IRL] Personnage non chargé, personnage provisoire conservé.', err);
  }
}
async function loadHeroModel(): Promise<void> {
  if (heroMode === 'simple') return;
  if (modelOverride === null && heroMode !== 'detaille') {
    await loadStyledHero(appearance);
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
  if (shopOpen) {
    controls.reset();
    driving.stop();
    player.stop();
    requestAnimationFrame(tick);
    return;
  }
  if (!paused && !hud.root.querySelector('.overlay')) {
    if(!player.driving)controls.tick();
    camera.orient(dt, player);
    if(player.driving)driving.update(dt);
    else player.update(dt, camera.bearing);
  } else {
    controls.reset();
    driving.stop();
    player.stop();
  }
  avatar.setPose(player.position, player.heading, player.speed, dt, player.turnRate);
  // Anticipation : les tuiles se chargent jusqu'à ~30 s de course devant, et le décor 3D se centre
  // un peu devant le joueur, dans l'axe de la caméra, pour être prêt avant qu'on y arrive.
  const v = player.velocity;
  const reach = Math.min(1, 600 / Math.max(1, Math.hypot(v.east, v.north) * 30));
  tiles.update(player.position, offsetMeters(player.position, v.east * 30 * reach, v.north * 30 * reach));
  const look = (camera.bearing * Math.PI) / 180;
  const anchor = offsetMeters(player.position, Math.sin(look) * 60 + v.east * 2, Math.cos(look) * 60 + v.north * 2);
  decor.follow(player.position, camera.bearing, anchor);
  roads.follow(player.position);
  if (snapToStreet && roads.ready) {
    const p = roads.nearestStreet(player.position);
    if (p) {
      player.position = p;
      snapToStreet = false;
    }
  }
  camera.update(dt, player);
  district.tick(player.position, paused,player.driving);
  frameBudget.frame(now);
  requestAnimationFrame(tick);
}

// --- Démarrage -----------------------------------------------------------
map.on('load', async () => {
  try { installSurfaces(map); } catch (e) { console.warn('Textures indisponibles', e); }
  map.addLayer(decor);
  map.addLayer(avatar);
  void loadHeroModel();
  requestAnimationFrame(tick);
  const choice = await lobby.launch(!!savedStart);
  if (choice === 0) await teleportToGps();
  if (!loadAppearance()) await editCharacter(true);
  paused = false;
});
