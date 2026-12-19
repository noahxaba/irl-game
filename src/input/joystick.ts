/**
 * Joystick invisible : pose le doigt n'importe où sur la carte et glisse.
 * Le point de contact devient le centre du joystick. Un repère très discret
 * apparaît seulement pendant le toucher. Deux doigts = zoom (le joystick s'efface).
 * Au clavier : ZQSD / WASD / flèches.
 */
export class Joystick {
  /** Vecteur normalisé : x = droite, y = haut de l'écran, longueur 0..1 */
  readonly value = { x: 0, y: 0 };
  /** Distance du doigt (px) pour atteindre la vitesse maximale. */
  private readonly radius = 55;
  private keys = new Set<string>();
  private touch = { x: 0, y: 0 };
  private origin = { x: 0, y: 0 };
  private pointerId: number | null = null;
  private readonly pointers = new Set<number>();
  private readonly ring: HTMLDivElement;
  private readonly knob: HTMLDivElement;

  constructor(surface: HTMLElement, overlayParent: HTMLElement) {
    this.ring = document.createElement('div');
    this.ring.className = 'touch-ring';
    this.knob = document.createElement('div');
    this.knob.className = 'touch-knob';
    overlayParent.append(this.ring, this.knob);

    surface.addEventListener('pointerdown', (e) => {
      this.pointers.add(e.pointerId);
      if (this.pointers.size > 1) {
        // Deuxième doigt : on laisse la carte gérer le zoom.
        this.release();
        return;
      }
      this.pointerId = e.pointerId;
      this.origin = { x: e.clientX, y: e.clientY };
      this.place(this.ring, e.clientX, e.clientY);
      this.place(this.knob, e.clientX, e.clientY);
      this.ring.classList.add('show');
      this.knob.classList.add('show');
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.pointerId) return;
      let dx = (e.clientX - this.origin.x) / this.radius;
      let dy = (e.clientY - this.origin.y) / this.radius;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        // Le centre suit le doigt s'il va trop loin : on ne perd jamais le contrôle, et changer de direction reste immédiat.
        dx /= len;
        dy /= len;
        this.origin = { x: e.clientX - dx * this.radius, y: e.clientY - dy * this.radius };
        this.place(this.ring, this.origin.x, this.origin.y);
      }
      // Petite zone morte pour ne pas bouger sur un simple tapotement.
      this.touch = len < 0.12 ? { x: 0, y: 0 } : { x: dx, y: -dy };
      this.place(this.knob, this.origin.x + dx * this.radius, this.origin.y + dy * this.radius);
      this.update();
    });
    const end = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (e.pointerId === this.pointerId) this.release();
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      this.update();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.key.toLowerCase());
      this.update();
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.release();
    });
  }

  private release(): void {
    this.pointerId = null;
    this.touch = { x: 0, y: 0 };
    this.ring.classList.remove('show');
    this.knob.classList.remove('show');
    this.update();
  }

  private place(el: HTMLElement, x: number, y: number): void {
    el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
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
