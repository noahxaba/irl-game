/**
 * Labo de mouvement : le personnage simple et son moteur de démarche sur un sol dégagé,
 * avec les mêmes commandes et la même inertie que dans le jeu. Sert à régler les mouvements
 * sans charger la carte.
 */
import * as THREE from 'three';
import '@fontsource/outfit/400.css';
import '@fontsource/outfit/700.css';
import './style.css';
import { TouchControls } from './input/touchControls';
import { Player } from './input/location';
import { ProceduralCharacter, type CharacterRig } from './characters/rig';
import { createCharacter } from './characters/factory';
import { PEOPLE } from './characters/people';
import { sunsetEnvironment } from './core/envLight';
import { DEFAULT_APPEARANCE, HAIR_STYLES, SKIN_TONES, loadAppearance, randomAppearance } from './characters/appearance';

const ORIGIN = { lng: 2.3637, lat: 48.8674 };
const M_LAT = 111_320;
const M_LNG = M_LAT * Math.cos((ORIGIN.lat * Math.PI) / 180);
/** Même agrandissement que dans le jeu (lisibilité vue du ciel). */
const DISPLAY = 1.85;

const container = document.getElementById('map')!;
const hudRoot = document.getElementById('hud')!;
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
container.append(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#f3c6d3');
scene.fog = new THREE.Fog('#f3c6d3', 45, 120);
const camera = new THREE.PerspectiveCamera(42, 1, 0.5, 400);
scene.add(new THREE.HemisphereLight(0xfff6df, 0x7787a0, 1.6));
scene.environment = sunsetEnvironment(renderer);
scene.environmentIntensity = 0.4;
const sun = new THREE.DirectionalLight(0xffe6bc, 2.4);
sun.position.set(-40, 60, 30);
scene.add(sun);
// Contre-jour rosé du coucher de soleil : détache la silhouette du sol.
const rim = new THREE.DirectionalLight(0xff9ec4, 1.4);
rim.position.set(30, 25, -50);
scene.add(rim);

// Sol : dalles de place piétonne aux couleurs du coucher de soleil, pour bien voir les pieds rester ancrés.
function groundTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9b7b0';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#c98fa0';
  g.lineWidth = 3;
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(256, i); g.stroke();
  }
  g.fillStyle = '#f4cdbd';
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) if ((x + y) % 2) g.fillRect(x * 64 + 4, y * 64 + 4, 56, 56);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(100, 100);
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ map: groundTexture() }));
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
// Quelques bornes et bancs pour juger les virages et la vitesse.
const pillar = new THREE.MeshLambertMaterial({ color: '#7a4fc2' });
const peach = new THREE.MeshLambertMaterial({ color: '#ff8a3d' });
for (let i = 0; i < 40; i++) {
  const a = i * 2.4, r = 10 + (i * 7.3) % 60;
  const m = new THREE.Mesh(i % 3 ? new THREE.CylinderGeometry(0.35, 0.45, 1.2, 10) : new THREE.BoxGeometry(3, 0.6, 0.9), i % 3 ? pillar : peach);
  m.position.set(Math.cos(a) * r, i % 3 ? 0.6 : 0.3, Math.sin(a) * r);
  m.rotation.y = a;
  scene.add(m);
}

let bearing = 0;
// Labo sans carte : l'appui long avance dans la direction du doigt vue à l'écran.
const controls = new TouchControls(container, hudRoot, { pick: () => null, player: () => player.position, bearing: () => bearing });
const player = new Player(ORIGIN, controls, false);
const labPerson = new URLSearchParams(location.search).get('person');
const labMix: Record<string, string | number> = {};
for (const k of ['realHead', 'realHair', 'realHairTint', 'realEyes', 'realTop', 'realBottom']) {
  const v = new URLSearchParams(location.search).get(k);
  if (v) labMix[k] = v.startsWith('_') ? '#' + v.slice(1) : v;
}
if (new URLSearchParams(location.search).get('realSkin')) labMix.realSkin = Number(new URLSearchParams(location.search).get('realSkin'));
const appearance = { ...(loadAppearance() ?? DEFAULT_APPEARANCE), ...(labPerson ? { person: labPerson } : {}), ...labMix };
let hero: CharacterRig = new ProceduralCharacter(appearance);
hero.object.scale.setScalar(DISPLAY);
scene.add(hero.object);
/** Personnage stylisé (joueurs et PNJ) ou personnage simple construit en code. */
async function useStylized(on: boolean): Promise<void> {
  const next: CharacterRig = on ? await createCharacter(appearance) : new ProceduralCharacter(appearance);
  next.object.scale.setScalar(DISPLAY);
  scene.remove(hero.object);
  hero.dispose?.();
  hero = next;
  scene.add(hero.object);
}
const shadow = (r: number) => {
  const s = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshBasicMaterial({ color: 0x1b2533, transparent: true, opacity: 0.3, depthWrite: false }));
  s.rotation.x = -Math.PI / 2;
  s.position.y = 0.01;
  scene.add(s);
  return s;
};
const heroShadow = shadow(0.52);

// Passants : chacun suit son propre trajet, avec arrêts, reprises et changements d'allure.
type Npc = { rig: CharacterRig; shadow: THREE.Mesh; x: number; z: number; heading: number; speed: number; t: number; mode: number };
const npcs: Npc[] = ['#d47838', '#48878a', '#bf554c', '#324358'].map((color, i) => {
  const rig = new ProceduralCharacter({
    ...DEFAULT_APPEARANCE, skin: SKIN_TONES[(i * 3 + 1) % 7], hairStyle: HAIR_STYLES[i + 1].id,
    topColor: color, jacketColor: color, jacket: i % 2 === 0, pantsColor: i % 2 ? '#383b4a' : '#5f554a',
  }, false);
  rig.object.scale.setScalar(1.58);
  scene.add(rig.object);
  return { rig, shadow: shadow(0.42), x: 6 + i * 4, z: -6 - i * 3, heading: i, speed: 0, t: i * 2.1, mode: 0 };
});
function updateNpc(n: Npc, dt: number): void {
  n.t += dt;
  // Toutes les quelques secondes : changer d'allure (arrêt, marche, petite course).
  if (n.t > 4) {
    n.t = Math.random() * 1.5;
    n.mode = [0, 1, 1, 1, 2][Math.floor(Math.random() * 5)];
  }
  const want = [0, 2.2, 4.8][n.mode];
  n.speed += Math.sign(want - n.speed) * Math.min(Math.abs(want - n.speed), (want > n.speed ? 6 : 9) * dt);
  // Virage doux, et retour vers le centre de la place.
  const home = Math.atan2(-n.x, -n.z);
  const far = Math.hypot(n.x, n.z) > 30 ? 1.2 : 0;
  const wobble = Math.sin(performance.now() * 0.0004 + n.x) * 0.6;
  const d = Math.atan2(Math.sin(home - n.heading), Math.cos(home - n.heading));
  n.heading += (wobble + d * far) * dt * (n.speed > 0.2 ? 1 : 0);
  n.x += Math.sin(n.heading) * n.speed * dt;
  n.z += Math.cos(n.heading) * n.speed * dt;
  n.rig.object.position.set(n.x, 0, n.z);
  n.rig.object.rotation.y = n.heading;
  n.rig.update(dt * timeScale, n.speed / 1.58);
  n.shadow.position.set(n.x, 0.01, n.z);
}

// Interface : vitesse, ralenti, distance de caméra.
const panel = document.createElement('div');
panel.style.cssText = 'position:absolute;top:calc(12px + env(safe-area-inset-top));left:12px;background:#102632ed;color:#fff;border-radius:14px;padding:10px 14px;font:600 13px Outfit,system-ui;max-width:60vw';
panel.innerHTML = '<div style="font-size:16px;color:#ffd278">Labo de mouvement</div><div class="lab-speed">0 m/s</div><div style="opacity:.75;font-weight:400;margin-top:4px">Pouce gauche : marcher / courir · pouce droit : tourner la caméra · PC : ZQSD, Maj = marcher</div>';
hudRoot.append(panel);
const speedEl = panel.querySelector('.lab-speed')!;
// Compteur d'images par seconde (moyenne sur une demi-seconde) : la cible est 60, jamais sous 30.
const fpsEl = document.createElement('div');
fpsEl.style.cssText = 'margin-top:2px;color:#9ff0c0';
panel.append(fpsEl);
let fpsFrames = 0, fpsSince = performance.now();
let timeScale = 1;
/** 0 = caméra du jeu, 1 = proche, 2 = de profil (pour juger la démarche), 3 = portrait (face au personnage), 4 = visage. */
let camMode = 0;
const button = (label: string, top: number, onClick: (b: HTMLButtonElement) => void) => {
  const b = document.createElement('button');
  b.className = 'view-switch';
  b.style.top = `calc(${top}px + env(safe-area-inset-top))`;
  b.textContent = label;
  b.onclick = () => onClick(b);
  hudRoot.append(b);
};
button('Ralenti : non', 12, (b) => {
  timeScale = timeScale === 1 ? 0.3 : 1;
  b.textContent = timeScale === 1 ? 'Ralenti : non' : 'Ralenti : oui';
});
const CAM_LABELS = ['Caméra : jeu', 'Caméra : proche', 'Caméra : profil', 'Caméra : portrait', 'Caméra : visage'];
button(CAM_LABELS[0], 62, (b) => {
  camMode = (camMode + 1) % CAM_LABELS.length;
  b.textContent = CAM_LABELS[camMode];
});

const stylized = new URLSearchParams(location.search).get('hero') !== 'simple';
button(stylized ? 'Modèle : stylisé' : 'Modèle : simple', 112, (b) => {
  const on = b.textContent === 'Modèle : simple';
  b.textContent = '…';
  void useStylized(on).then(() => (b.textContent = on ? 'Modèle : stylisé' : 'Modèle : simple'));
});
// Comparaison avant / après : mouvement capturé (clips) ou ancien mouvement 100 % calculé.
const params = new URLSearchParams(location.search);
const procedural = params.get('anim') === 'procedural';
button(procedural ? 'Mouvement : calculé' : 'Mouvement : capturé', 162, () => {
  if (procedural) params.delete('anim');
  else params.set('anim', 'procedural');
  location.search = params.toString();
});
if (stylized) {
  void useStylized(true).then(() => {
    // Les passants prennent aussi le personnage stylisé, chacun avec une apparence tirée au hasard.
    for (const n of npcs) {
      // Passants réalistes si le héros l'est (une personne différente chacun), sinon stylisés.
      const person = appearance.person ? PEOPLE[Math.floor(Math.random() * PEOPLE.length)].id : undefined;
      void createCharacter({ ...randomAppearance(), person }, false).then((rig) => {
        rig.object.scale.setScalar(1.58);
        scene.remove(n.rig.object);
        n.rig = rig;
        scene.add(rig.object);
      });
    }
  });
}

let camX = 0, camZ = 0;
function resize(): void {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function tick(now: number): void {
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const dt = realDt * timeScale;
  bearing = (bearing + controls.yaw + 360) % 360;
  controls.yaw = controls.tilt = controls.zoom = 0;
  if (controls.recenter) { bearing = player.heading; controls.recenter = false; }
  controls.tick();
  player.update(dt, bearing);
  const east = (player.position.lng - ORIGIN.lng) * M_LNG;
  const north = (player.position.lat - ORIGIN.lat) * M_LAT;
  hero.object.rotation.order = 'YXZ';
  hero.object.rotation.y = Math.PI - (player.heading * Math.PI) / 180;
  hero.object.rotation.z = Math.max(-0.22, Math.min(0.22, ((player.turnRate * Math.PI) / 180) * (player.speed / DISPLAY) * 0.045));
  hero.object.position.set(east, 0, -north);
  hero.update(dt, player.speed / DISPLAY);
  heroShadow.position.set(east, 0.01, -north);
  for (const n of npcs) updateNpc(n, dt);

  // Caméra de suivi, comme dans le jeu : derrière, au-dessus, avec une légère anticipation.
  const k = 1 - Math.exp(-8 * realDt);
  camX += (east + player.velocity.east * 0.18 - camX) * k;
  camZ += (-north - player.velocity.north * 0.18 - camZ) * k;
  if (camMode === 4) {
    // Visage : gros plan sur la tête, de trois quarts.
    const h = (player.heading * Math.PI) / 180 + 0.45;
    camera.position.set(east + Math.sin(h) * 1.7, 3.0, -north - Math.cos(h) * 1.7);
    camera.lookAt(east, 2.9, -north);
  } else if (camMode === 3) {
    // Portrait : face au personnage, à hauteur de buste.
    const h = (player.heading * Math.PI) / 180;
    camera.position.set(east + Math.sin(h) * 4.2, 2.9, -north - Math.cos(h) * 4.2);
    camera.lookAt(east, 2.35, -north);
  } else if (camMode === 2) {
    // De profil : la caméra reste sur le côté droit du personnage.
    const h = (player.heading * Math.PI) / 180;
    camera.position.set(east + Math.cos(h) * 9, 2.2, -north + Math.sin(h) * 9);
    camera.lookAt(east, 1.5, -north);
  } else {
    const b = (bearing * Math.PI) / 180;
    const close = camMode === 1;
    const dist = close ? 9 : 20, pitch = close ? 1.05 : 0.95; // angle depuis la verticale
    camera.position.set(camX - Math.sin(b) * dist * Math.sin(pitch), dist * Math.cos(pitch) + 1, camZ + Math.cos(b) * dist * Math.sin(pitch));
    camera.lookAt(camX, close ? 1.6 : 1, camZ);
  }
  const v = player.speed / DISPLAY;
  speedEl.textContent = `${(v * 3.6).toFixed(1).replace('.', ',')} km/h · ${v < 0.15 ? 'repos' : v < 2.1 ? 'marche' : v < 4 ? 'course' : 'sprint'}`;
  renderer.render(scene, camera);
  fpsFrames++;
  if (now - fpsSince > 500) {
    fpsEl.textContent = `${Math.round((fpsFrames * 1000) / (now - fpsSince))} images/s`;
    fpsFrames = 0;
    fpsSince = now;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

// Accès de débogage depuis la console.
(window as unknown as { __lab: unknown }).__lab = { player, appearance, get hero() { return hero; }, setTimeScale: (t: number) => (timeScale = t), setBearing: (b: number) => (bearing = b), setCam: (m: number) => (camMode = m) };
