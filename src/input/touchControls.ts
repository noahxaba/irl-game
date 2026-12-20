import { bearingDeg, distanceMeters, type LngLat } from '../core/geo';

/**
 * Déplacement sans joystick.
 * - Toucher la carte (appui bref) : le personnage s'y rend en suivant les rues.
 * - Garder le doigt appuyé : il avance vers le doigt, et continue tant que le doigt reste posé.
 *   La caméra passe aussitôt derrière lui ; on tourne ensuite en glissant le doigt à gauche ou à droite.
 * - Deux doigts : pincer pour zoomer, tourner pour pivoter la vue.
 * Clavier (ZQSD / flèches) et clic droit pour regarder restent disponibles sur ordinateur.
 */

/** Ce que le jeu fournit pour relier l'écran et la carte. */
export interface TouchWorld {
  /** Point de la carte sous un point de l'écran. */
  pick(x: number, y: number): LngLat | null;
  /** Itinéraire par les rues (sans le point de départ). */
  route?(from: LngLat, to: LngLat): LngLat[] | null;
  /** Point de l'écran où se trouve un lieu de la carte. */
  screen?(p: LngLat): { x: number; y: number };
  /** Position actuelle du joueur. */
  player(): LngLat;
  /** Orientation actuelle de la caméra (degrés). */
  bearing(): number;
  /** Destination affichée sur la carte (null pour l'effacer). */
  showTarget?(p: LngLat | null): void;
}

/** Ce que le personnage doit faire maintenant : cap (degrés, 0 = nord) et allure (0 à 1). */
export type Desire = { heading: number; push: number };

const TAP_MS = 230;
const TAP_SLOP = 12;
/** Appui long : course, puis sprint quand on garde le doigt (montée en allure naturelle). */
const HOLD_RUN = 0.8;
const HOLD_SPRINT_AFTER = 0.9;
/** Trajet après un toucher : course rapide, sprint sur les longues lignes droites. */
const PATH_RUN = 0.86;

/** Glisser de 1 px tourne de 0,5° ; au-delà de 150 px on continue de tourner (jusqu'à 1,2°/s par px en plus). */
const STEER_DEG_PER_PX = 0.5;
const STEER_EDGE = 150;
const STEER_KEEP = 1.2;
let lastTick = performance.now();
const dt = () => { const now = performance.now(), d = Math.min(0.1, (now - lastTick) / 1000); lastTick = now; return d; };

const speedOf = (a: LngLat | null, b: LngLat, dt: number) => (a && dt > 0 ? distanceMeters(a, b) / dt : 0);

export class TouchControls {
  yaw = 0;
  tilt = 0;
  zoom = 0;
  recenter = false;
  /** Doigt posé qui dirige le personnage : la caméra ne pivote pas pendant ce temps. */
  get steering(): boolean { return this.holdHeading !== null || (this.first?.hold ?? false); }
  /** Cap voulu pendant un appui long (la caméra se cale dessus). */
  get steerHeading(): number | null { return this.holdHeading; }
  /** Cap à viser pour la caméra pendant un trajet : un point situé un peu plus loin sur l'itinéraire. */
  travelBearing: number | null = null;
  /** Deux doigts posés (ou clic droit) : l'utilisateur règle la vue lui-même. */
  get looking(): boolean { return this.second !== null || this.lookId !== null; }

  private keys = new Set<string>();
  private first: { id: number; x: number; y: number; sx: number; sy: number; t: number; hold: boolean } | null = null;
  private second: { id: number; x: number; y: number } | null = null;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  /** Cap figé pendant un appui long. */
  private holdHeading: number | null = null;
  private holdPush = HOLD_RUN;
  /** Cap de référence du volant et position du doigt qui lui correspond. */
  private holdBase: number | null = null;
  private anchorX = 0;
  /** Itinéraire en cours après un toucher. */
  private path: LngLat[] = [];
  private stuck = 0;
  private lastDist = Infinity;
  private lastPos: LngLat | null = null;
  private keyCombo = '';
  private keyHeading = 0;
  private running = false;
  private run = document.createElement('button');
  private finger = document.createElement('div');

  constructor(surface: HTMLElement, hud: HTMLElement, private readonly world: TouchWorld) {
    this.finger.className = 'touch-finger';
    hud.append(this.finger);
    this.run.className = 'view-reset';
    this.run.style.top = 'calc(156px + env(safe-area-inset-top))';
    this.run.style.fontSize = '12px';
    this.run.setAttribute('aria-label', 'Course automatique');
    this.run.onclick = () => { this.setRunning(!this.running); this.run.blur(); };
    hud.append(this.run);
    this.setRunning(false);

    surface.addEventListener('pointerdown', (e) => {
      if (e.target instanceof Element && e.target.closest('a,button,.profile,.maplibregl-ctrl')) return;
      if (e.button === 2) {
        this.lookId = e.pointerId; this.lookX = e.clientX; this.lookY = e.clientY;
        surface.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      if (!this.first) {
        this.first = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), hold: false };
      } else if (!this.second) {
        // Deuxième doigt : on passe aux gestes de caméra et on lâche la marche.
        this.second = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.first.hold = true;
        this.stopHold();
      } else return;
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('contextmenu', (e) => e.preventDefault());
    surface.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.lookId) {
        this.yaw += (e.clientX - this.lookX) * 0.32;
        this.tilt += (e.clientY - this.lookY) * 0.17;
        this.lookX = e.clientX; this.lookY = e.clientY;
        return;
      }
      const a = this.first, b = this.second;
      if (a && b && (e.pointerId === a.id || e.pointerId === b.id)) {
        const before = Math.max(24, Math.hypot(a.x - b.x, a.y - b.y));
        const angle0 = Math.atan2(b.y - a.y, b.x - a.x);
        const p = e.pointerId === a.id ? a : b;
        p.x = e.clientX; p.y = e.clientY;
        this.zoom += Math.log2(Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)) / before);
        const turn = Math.atan2(b.y - a.y, b.x - a.x) - angle0;
        this.yaw -= ((((turn * 180) / Math.PI) + 540) % 360) - 180;
        return;
      }
      if (!a || e.pointerId !== a.id) return;
      a.x = e.clientX; a.y = e.clientY;
      if (!a.hold && Math.hypot(a.x - a.sx, a.y - a.sy) > TAP_SLOP) this.startHold();
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId === this.lookId) { this.lookId = null; return; }
      const a = this.first;
      if (this.second && e.pointerId === this.second.id) { this.second = null; return; }
      if (!a || e.pointerId !== a.id) return;
      const tap = !a.hold && e.type === 'pointerup' && performance.now() - a.t < TAP_MS * 2;
      this.first = this.second ? { ...a, id: this.second.id, x: this.second.x, y: this.second.y, hold: true } : null;
      this.second = null;
      this.stopHold();
      if (tap) this.goTo(e.clientX, e.clientY);
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) surface.addEventListener(name, end);

    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement &&
        (e.target.matches('input,textarea,select') || e.target.isContentEditable))) return;
      if (/^(arrow(up|down|left|right)|[wazqsd]|escape)$/i.test(e.key)) { this.setRunning(false); this.clearPath(); }
      this.keys.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === 'r') this.recenter = true;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
  }

  /** Un appui qui dure devient un appui long, même sans bouger. */
  tick(): void {
    const a = this.first;
    if (!a?.hold) dt();
    if (a && !a.hold && !this.second && performance.now() - a.t > TAP_MS) this.startHold();
    else if (a?.hold && !this.second) this.steerHold(a.x, dt());
  }

  private setRunning(on: boolean): void {
    this.running = on;
    this.run.textContent = on ? 'Stop' : 'Auto';
    this.run.setAttribute('aria-pressed', String(on));
    this.run.style.background = on ? '#955129' : '';
    if (on) this.clearPath();
  }

  private startHold(): void {
    if (!this.first) return;
    this.first.hold = true;
    this.setRunning(false);
    this.clearPath();
    this.aimHold();
  }

  /**
   * Direction relative pendant l'appui : la caméra passe derrière le personnage, donc on ne vise plus
   * un point de l'écran (il tournerait avec elle). Glisser à droite tourne à droite, à gauche tourne à gauche.
   * Doigt gardé loin sur le côté : on continue de tourner, comme un volant braqué.
   */
  private steerHold(x: number, dt: number): void {
    const a = this.first;
    if (!a || this.holdBase === null) return;
    this.finger.style.transform = `translate(${a.x}px,${a.y}px) translate(-50%,-50%)`;
    const dx = x - this.anchorX;
    const over = Math.max(0, Math.abs(dx) - STEER_EDGE);
    this.holdBase = (this.holdBase + Math.sign(dx) * over * STEER_KEEP * dt + 360) % 360;
    const offset = Math.sign(dx) * Math.min(Math.abs(dx), STEER_EDGE) * STEER_DEG_PER_PX;
    this.holdHeading = (this.holdBase + offset + 360) % 360;
  }

  /** Direction de départ d'un appui long : vers le point de la carte sous le doigt. */
  private aimHold(): void {
    const a = this.first;
    if (!a || this.second) return;
    this.finger.style.transform = `translate(${a.x}px,${a.y}px) translate(-50%,-50%)`;
    this.finger.classList.add('show');
    const here = this.world.player();
    const p = this.world.pick(a.x, a.y);
    if (p && distanceMeters(here, p) > 1.2) {
      this.holdHeading = bearingDeg(here, p);
      // Doigt tout près du personnage à l'écran : marche ; plus loin : course.
      const s = this.world.screen?.(here);
      this.holdPush = s && Math.hypot(a.x - s.x, a.y - s.y) < 70 ? 0.45 : HOLD_RUN;
    } else if (!p) {
      // Sans carte (labo) : direction depuis le bas-centre de l'écran.
      const dx = a.x - innerWidth / 2, dy = a.y - innerHeight * 0.62;
      if (Math.hypot(dx, dy) > 20) this.holdHeading = (this.world.bearing() + (Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
      this.holdPush = HOLD_RUN;
    }
    // Point de départ du volant : la suite se dirige en glissant le doigt.
    this.holdBase = this.holdHeading;
    this.anchorX = a.x;
  }

  private stopHold(): void {
    this.holdHeading = null;
    this.holdBase = null;
    this.finger.classList.remove('show');
  }

  private goTo(x: number, y: number): void {
    const target = this.world.pick(x, y);
    if (!target) return;
    this.setRunning(false);
    const here = this.world.player();
    this.path = this.world.route?.(here, target) ?? [target];
    if (!this.path.length) this.path = [target];
    this.stuck = 0;
    this.lastDist = Infinity;
    this.lastPos = null;
    this.world.showTarget?.(this.path[this.path.length - 1]);
  }

  private clearPath(): void {
    this.travelBearing = null;
    if (!this.path.length) return;
    this.path = [];
    this.world.showTarget?.(null);
  }

  /** Cap et allure voulus pour cette image, ou null pour s'arrêter. */
  desire(position: LngLat, heading: number, cameraBearing: number, dt: number): Desire | null {
    const k = this.keys;
    let x = 0, y = 0;
    if (k.has('z') || k.has('w') || k.has('arrowup')) y++;
    if (k.has('s') || k.has('arrowdown')) y--;
    if (k.has('q') || k.has('a') || k.has('arrowleft')) x--;
    if (k.has('d') || k.has('arrowright')) x++;
    if (x || y) {
      // Cap figé tant que les mêmes touches restent appuyées : la caméra qui pivote ne le fait pas tourner en rond.
      const combo = x + ',' + y;
      if (combo !== this.keyCombo) {
        this.keyCombo = combo;
        this.keyHeading = (cameraBearing + (Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
      }
      return { heading: this.keyHeading, push: k.has('shift') ? 0.46 : 1 };
    }
    this.keyCombo = '';
    if (this.holdHeading !== null) {
      // Plus on garde le doigt, plus on accélère : course, puis sprint au bout d'une seconde environ.
      const held = this.first ? (performance.now() - this.first.t) / 1000 : 0;
      const ramp = this.holdPush < HOLD_RUN ? this.holdPush : HOLD_RUN + 0.2 * Math.min(1, Math.max(0, held - 0.3) / HOLD_SPRINT_AFTER);
      return { heading: this.holdHeading, push: ramp };
    }
    if (this.running) return { heading, push: 0.8 };
    while (this.path.length) {
      const next = this.path[0];
      const d = distanceMeters(position, next);
      const lastPoint = this.path.length === 1;
      // Lancé, on coupe un peu les angles au lieu de piler sur chaque point.
      if (d < (lastPoint ? 0.6 : Math.min(6, 2 + speedOf(this.lastPos, position, dt) * 0.3))) { this.path.shift(); this.lastDist = Infinity; this.stuck = 0; continue; }
      // Bloqué contre un obstacle : on abandonne au lieu de piétiner.
      if (d > this.lastDist - 0.02) this.stuck += dt; else this.stuck = 0;
      this.lastDist = d;
      if (this.stuck > 1.2) break;
      this.travelBearing = this.lookAhead(position, 12);
      // Ralentir en arrivant, et avant un virage serré ; sprinter sur une longue ligne droite.
      const straight = this.straightAhead(position);
      const push = lastPoint ? Math.min(PATH_RUN, 0.2 + d / 10) : straight > 40 ? 0.96 : straight < 8 && this.sharpTurnNext() ? 0.72 : PATH_RUN;
      this.lastPos = position;
      return { heading: bearingDeg(position, next), push };
    }
    this.clearPath();
    return null;
  }

  /** Distance en ligne droite avant le prochain virage marqué (plus de 35°). */
  private straightAhead(position: LngLat): number {
    let from = position, total = 0, dir: number | null = null;
    for (const q of this.path) {
      const d = distanceMeters(from, q);
      if (d < 0.5) { from = q; continue; }
      const b = bearingDeg(from, q);
      if (dir !== null && Math.abs(((b - dir + 540) % 360) - 180) > 35) break;
      dir ??= b;
      total += d;
      from = q;
    }
    return total;
  }

  /** Le prochain point de l'itinéraire est-il un virage serré (plus de 60°) ? */
  private sharpTurnNext(): boolean {
    const [a, b] = this.path;
    if (!a || !b) return false;
    const here = this.lastPos ?? a;
    const t = Math.abs(((bearingDeg(a, b) - bearingDeg(here, a) + 540) % 360) - 180);
    return t > 60;
  }

  /** Cap vers le point de l'itinéraire situé `ahead` mètres plus loin : la caméra anticipe les virages. */
  private lookAhead(position: LngLat, ahead: number): number | null {
    let from = position, left = ahead;
    for (const q of this.path) {
      const d = distanceMeters(from, q);
      if (d >= left) {
        const t = left / d;
        const p = { lng: from.lng + (q.lng - from.lng) * t, lat: from.lat + (q.lat - from.lat) * t };
        return bearingDeg(position, p);
      }
      left -= d;
      from = q;
    }
    return distanceMeters(position, from) > 3 ? bearingDeg(position, from) : null;
  }

  reset(): void {
    this.keys.clear();
    this.first = this.second = null;
    this.lookId = null;
    this.stopHold();
    this.clearPath();
    if (this.running) this.setRunning(false);
    this.yaw = this.tilt = this.zoom = 0;
    this.recenter = false;
  }
}
