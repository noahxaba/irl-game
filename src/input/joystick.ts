/** Joystick tactile (et clavier ZQSD / WASD / flèches) pour le mode simulation. */
export class Joystick {
  /** Vecteur normalisé : x = est, y = nord, longueur 0..1 */
  readonly value = { x: 0, y: 0 };
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;
  private pointerId: number | null = null;

  constructor(parent: HTMLElement) {
    this.base = document.createElement('div');
    this.base.className = 'joystick';
    this.knob = document.createElement('div');
    this.knob.className = 'joystick-knob';
    this.base.appendChild(this.knob);
    parent.appendChild(this.base);

    this.base.addEventListener('pointerdown', (e) => {
      this.pointerId = e.pointerId;
      this.base.setPointerCapture(e.pointerId);
      this.onMove(e);
    });
    this.base.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointerId) this.onMove(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointerId) return;
      this.pointerId = null;
      this.touch = { x: 0, y: 0 };
      this.knob.style.transform = 'translate(-50%, -50%)';
      this.update();
    };
    this.base.addEventListener('pointerup', end);
    this.base.addEventListener('pointercancel', end);

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      this.update();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
      this.update();
    });
  }

  setVisible(visible: boolean): void {
    this.base.style.display = visible ? 'block' : 'none';
  }

  private onMove(e: PointerEvent): void {
    const r = this.base.getBoundingClientRect();
    const radius = r.width / 2;
    let dx = (e.clientX - (r.left + radius)) / radius;
    let dy = (e.clientY - (r.top + radius)) / radius;
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    this.touch = { x: dx, y: -dy };
    this.knob.style.transform = `translate(calc(-50% + ${dx * radius * 0.6}px), calc(-50% + ${dy * radius * 0.6}px))`;
    this.update();
  }

  private update(): void {
    const k = this.keys;
    let x = this.touch.x;
    let y = this.touch.y;
    if (k.has('arrowup') || k.has('z') || k.has('w')) y += 1;
    if (k.has('arrowdown') || k.has('s')) y -= 1;
    if (k.has('arrowleft') || k.has('q') || k.has('a')) x -= 1;
    if (k.has('arrowright') || k.has('d')) x += 1;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.value.x = x;
    this.value.y = y;
  }
}
