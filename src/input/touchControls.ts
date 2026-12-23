import { bearingDeg, distanceMeters, type LngLat } from '../core/geo';

/**
 * Déplacement sans joystick.
 * - Toucher la carte (appui bref) : le personnage s'y rend en suivant les rues.
 * - Poser le doigt n'importe où puis le faire glisser : stick flottant invisible. On glisse dans la direction
 *   voulue telle qu'on la voit à l'écran (haut = devant, bas = vers soi, donc demi-tour immédiat).
 *   Petit glissement = marche, grand = course, puis sprint si on reste à fond. Le stick suit le doigt s'il s'éloigne trop.
 *   La caméra suit en retard et en douceur (voir FollowCamera.orient), comme dans les jeux à la 3e personne.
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
const HOLD_SPRINT_AFTER = 0.55;
/** Trajet après un toucher : course rapide, sprint sur les longues lignes droites. */
const PATH_RUN = 0.86;

/** Stick flottant : zone morte, course à pleine poussée, et distance max avant que la base suive le doigt (px). */
const STICK_DEAD = 10;
const STICK_FULL = 64;
const STICK_FOLLOW = 90;

const speedOf = (a: LngLat | null, b: LngLat, dt: number) => (a && dt > 0 ? distanceMeters(a, b) / dt : 0);

export class TouchControls {
  yaw = 0;
  tilt = 0;
  zoom = 0;
  recenter = false;
  /** Doigt posé qui dirige le personnage avec le stick flottant. */
  get steering(): boolean { return this.stick !== null; }
  /** Cap à viser pour la caméra pendant un trajet : un point situé un peu plus loin sur l'itinéraire. */
  travelBearing: number | null = null;
  /** Deux doigts posés (ou clic droit) : l'utilisateur règle la vue lui-même. */
  get looking(): boolean { return this.second !== null || this.lookId !== null; }

  private keys = new Set<string>();
  private first: { id: number; x: number; y: number; sx: number; sy: number; t: number; hold: boolean } | null = null;
  private pinchStart=0;
  private pinching=false;
  private second: { id: number; x: number; y: number } | null = null;
  private lookId: number | null = null;
  private lookX = 0;
  private lookY = 0;
  /** Stick flottant : base (là où le doigt s'est posé), poussée actuelle (-1..1, y vers le haut) et moment de la pleine poussée. */
  private stick: { bx: number; by: number; x: number; y: number; fullSince: number | null } | null = null;
  /** Itinéraire en cours après un toucher. */
  private path: LngLat[] = [];
  private stuck = 0;
  private lastDist = Infinity;
  private lastPos: LngLat | null = null;
  private running = false;
  private run = document.createElement('button');
  private finger = document.createElement('div');
  private knob = document.createElement('div');

  constructor(surface: HTMLElement, hud: HTMLElement, private readonly world: TouchWorld) {
    this.finger.className = 'touch-finger';
    this.knob.className = 'touch-finger knob';
    hud.append(this.finger, this.knob);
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
        this.pinchStart=Math.hypot(this.first.x-e.clientX,this.first.y-e.clientY);
        this.pinching=false;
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
        const span=Math.hypot(a.x-b.x,a.y-b.y);
        if(this.pinching)this.zoom+=Math.log2(Math.max(24,span)/before)*.82;
        else if(Math.abs(span-this.pinchStart)>Math.max(14,this.pinchStart*.075))this.pinching=true;
        const turn = Math.atan2(b.y - a.y, b.x - a.x) - angle0;
        this.yaw -= ((((turn * 180) / Math.PI) + 540) % 360) - 180;
        return;
      }
      if (!a || e.pointerId !== a.id) return;
      a.x = e.clientX; a.y = e.clientY;
      if (!a.hold && Math.hypot(a.x - a.sx, a.y - a.sy) > TAP_SLOP) this.startHold();
      if (a.hold) this.moveStick(a.x, a.y);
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

  /** Un appui qui dure devient un appui long (stick posé, en attente d'un glissement). */
  tick(): void {
    const a = this.first;
    if (a && !a.hold && !this.second && performance.now() - a.t > TAP_MS) this.startHold();
  }

  private setRunning(on: boolean): void {
    this.running = on;
    this.run.textContent = on ? 'Stop' : 'Auto';
    this.run.setAttribute('aria-pressed', String(on));
    this.run.style.background = on ? '#955129' : '';
    if (on) this.clearPath();
  }

  private startHold(): void {
    const a = this.first;
    if (!a) return;
    a.hold = true;
    this.setRunning(false);
    this.clearPath();
    this.stick = { bx: a.sx, by: a.sy, x: 0, y: 0, fullSince: null };
    this.place(this.finger, a.sx, a.sy);
    this.finger.classList.add('show');
    this.moveStick(a.x, a.y);
  }

  private place(el: HTMLElement, x: number, y: number): void {
    el.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`;
  }

  /** Le doigt bouge : nouvelle poussée. Si le doigt s'éloigne trop, la base le suit. */
  private moveStick(x: number, y: number): void {
    const st = this.stick;
    if (!st || this.second) return;
    let dx = x - st.bx, dy = y - st.by;
    const r = Math.hypot(dx, dy);
    if (r > STICK_FOLLOW) {
      st.bx = x - (dx / r) * STICK_FOLLOW;
      st.by = y - (dy / r) * STICK_FOLLOW;
      dx = x - st.bx; dy = y - st.by;
      this.place(this.finger, st.bx, st.by);
    }
    const d = Math.hypot(dx, dy);
    const power = Math.max(0, Math.min(1, (d - STICK_DEAD) / (STICK_FULL - STICK_DEAD)));
    st.x = d > 0 ? (dx / d) * power : 0;
    st.y = d > 0 ? (-dy / d) * power : 0;
    if (power >= 1) st.fullSince ??= performance.now();
    else st.fullSince = null;
    this.place(this.knob, x, y);
    this.knob.classList.toggle('show', d > STICK_DEAD);
  }

  private stopHold(): void {
    this.stick = null;
    this.finger.classList.remove('show');
    this.knob.classList.remove('show');
  }

  private goTo(x: number, y: number): void {
    const target = this.world.pick(x, y);
    if (!target) return;
    this.walkTo(target);
  }

  walkTo(target:LngLat):void{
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
      // Comme le stick : direction relative à la caméra, relue à chaque image.
      return { heading: (cameraBearing + (Math.atan2(x, y) * 180) / Math.PI + 360) % 360, push: k.has('shift') ? 0.46 : 1 };
    }
    const st = this.stick;
    if (st) {
      // Direction lue par rapport à la caméra, à chaque image : haut = devant, bas = demi-tour vers soi.
      const p = Math.hypot(st.x, st.y);
      if (p <= 0) return null;
      const heading = (cameraBearing + (Math.atan2(st.x, st.y) * 180) / Math.PI + 360) % 360;
      // Marche puis course selon la poussée ; à fond, le sprint monte en une seconde environ.
      const held = st.fullSince === null ? 0 : (performance.now() - st.fullSince) / 1000;
      const push = p < 1 ? 0.25 + 0.55 * p : HOLD_RUN + 0.2 * Math.min(1, held / HOLD_SPRINT_AFTER);
      return { heading, push };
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
