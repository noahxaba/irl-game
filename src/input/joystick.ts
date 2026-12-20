/** Deux pointeurs indépendants. Chaque pouce garde sa fonction hors de sa moitié. */
export class Joystick {
  readonly value = { x: 0, y: 0 };
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private moveId: number | null = null;
  private viewId: number | null = null;
  private ring = document.createElement('div');
  private knob = document.createElement('div');
  yaw = 0;
  tilt = 0;
  zoom = 0;
  recenter = false;
  constructor(surface: HTMLElement, hud: HTMLElement) {
    this.ring.className = 'touch-ring';
    this.knob.className = 'touch-knob';
    hud.append(this.ring, this.knob);
    let ox = 0, oy = 0, vx = 0, vy = 0;
    const place = (el: HTMLElement, x: number, y: number) => {
      el.style.transform = 'translate('+x+'px,'+y+'px) translate(-50%,-50%)';
    };
    surface.addEventListener('pointerdown', e => {
      if (e.target instanceof Element && e.target.closest('a,button,.maplibregl-ctrl')) return;
      const look = e.button === 2 || e.clientX >= innerWidth * .5;
      if (look) {
        if (this.viewId !== null) return;
        this.viewId = e.pointerId;
        vx = e.clientX; vy = e.clientY;
      } else {
        if (this.moveId !== null) return;
        this.moveId = e.pointerId;
        ox = e.clientX; oy = e.clientY;
        for (const el of [this.ring, this.knob]) {
          place(el, ox, oy);
          el.classList.add('show');
        }
      }
      surface.setPointerCapture(e.pointerId);
    });
    surface.addEventListener('contextmenu', e => e.preventDefault());
    surface.addEventListener('pointermove', e => {
      if (e.pointerId === this.viewId) {
        this.yaw += (e.clientX - vx) * .32;
        this.tilt += (e.clientY - vy) * .17;
        vx = e.clientX; vy = e.clientY;
      }
      if (e.pointerId !== this.moveId) return;
      const dx = e.clientX - ox, dy = e.clientY - oy;
      const r = Math.max(.001, Math.hypot(dx, dy));
      const power = Math.max(0, Math.min(1, (r - 5) / 47));
      this.touch = {x: dx / r * power, y: -dy / r * power};
      place(this.knob, ox + this.touch.x * 47, oy - this.touch.y * 47);
      this.update();
    });
    const end = (e: PointerEvent) => {
      if (this.viewId === e.pointerId) this.viewId = null;
      if (this.moveId === e.pointerId) this.release();
    };
    for (const name of ['pointerup','pointercancel','lostpointercapture'] as const)
      surface.addEventListener(name, end);
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target instanceof HTMLElement &&
        (e.target.matches('input,textarea,select') || e.target.isContentEditable))) return;
      this.keys.add(e.key.toLowerCase());
      if (e.key.toLowerCase() === 'r') this.recenter = true;
      this.update();
    });
    window.addEventListener('keyup', e => {
      this.keys.delete(e.key.toLowerCase());
      this.update();
    });
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => this.reset());
  }
  reset(): void {
    this.keys.clear();
    this.viewId = null;
    this.yaw = this.tilt = this.zoom = 0;
    this.recenter = false;
    this.release();
  }
  private release(): void {
    this.moveId = null;
    this.touch = {x:0, y:0};
    for (const el of [this.ring, this.knob]) {
      el.classList.remove('show');
      el.style.transform = '';
    }
    this.update();
  }
  private update(): void {
    const k = this.keys;
    let {x,y} = this.touch;
    if (k.has('z') || k.has('w') || k.has('arrowup')) y++;
    if (k.has('s') || k.has('arrowdown')) y--;
    if (k.has('q') || k.has('a') || k.has('arrowleft')) x--;
    if (k.has('d') || k.has('arrowright')) x++;
    const scale = (k.has('shift') ? .46 : 1) / Math.max(1, Math.hypot(x,y));
    this.value.x = x * scale;
    this.value.y = y * scale;
  }
}