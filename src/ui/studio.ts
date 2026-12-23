import * as THREE from 'three';
import type { Appearance } from '../characters/appearance';
import { createCharacter, type AppearanceRig } from '../characters/factory';
import { sunsetEnvironment } from '../core/envLight';

/** Cadrages du studio : corps entier, buste, visage. */
export type Framing = 'corps' | 'buste' | 'visage' | 'tenue' | 'tete';

const FRAMES: Record<Framing, { y: number; dist: number; look: number }> = {
  corps: { y: 1.0, dist: 4.4, look: 0.9 },
  buste: { y: 1.46, dist: 2.2, look: 1.4 },
  visage: { y: 1.66, dist: 0.95, look: 1.63 },
  // Boutique et casier : silhouette entière avec le chapeau, ou la tête et son couvre-chef.
  tenue: { y: 1.15, dist: 4.35, look: 1.0 },
  tete: { y: 1.78, dist: 1.75, look: 1.7 },
};

/**
 * Décor de boutique dessiné en 2D (murs, étagères de vêtements pliés, portants, néon),
 * affiché flou derrière le personnage. Tout est généré : aucune image externe.
 */
function paintShop(canvas: HTMLCanvasElement): void {
  const w = (canvas.width = 640), h = (canvas.height = 960);
  const g = canvas.getContext('2d')!;
  const wall = g.createLinearGradient(0, 0, 0, h);
  wall.addColorStop(0, '#1d4552');
  wall.addColorStop(0.55, '#3f7f86');
  wall.addColorStop(1, '#e7b07a');
  g.fillStyle = wall;
  g.fillRect(0, 0, w, h);
  // Spots au plafond.
  for (let i = 0; i < 5; i++) {
    const x = 60 + i * 130;
    const spot = g.createRadialGradient(x, 40, 4, x, 120, 220);
    spot.addColorStop(0, 'rgba(255,240,205,0.9)');
    spot.addColorStop(1, 'rgba(255,240,205,0)');
    g.fillStyle = spot;
    g.fillRect(x - 220, 0, 440, 420);
  }
  const cloth = ['#ff7a45', '#f4d35e', '#7c5cd6', '#3a6ea5', '#e94f6d', '#2fb59a', '#fff4ea', '#283845'];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // Étagères murales avec piles de vêtements pliés.
  for (const side of [0, 1]) {
    const x0 = side ? w - 190 : 20;
    for (let s = 0; s < 4; s++) {
      const y = 190 + s * 120;
      g.fillStyle = '#f3e3c8';
      g.fillRect(x0, y, 170, 10);
      for (let k = 0; k < 4; k++) {
        const n = 2 + Math.floor(rnd() * 3);
        for (let j = 0; j < n; j++) {
          g.fillStyle = cloth[Math.floor(rnd() * cloth.length)];
          g.fillRect(x0 + 8 + k * 40, y - 14 - j * 14, 34, 12);
        }
      }
    }
  }
  // Portant central avec t-shirts suspendus.
  g.strokeStyle = '#d9d2c4';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(170, 640);
  g.lineTo(470, 640);
  g.stroke();
  for (let k = 0; k < 8; k++) {
    const x = 190 + k * 37;
    g.fillStyle = cloth[(k * 3) % cloth.length];
    g.beginPath();
    g.moveTo(x - 16, 650);
    g.lineTo(x + 16, 650);
    g.lineTo(x + 20, 740);
    g.lineTo(x - 20, 740);
    g.closePath();
    g.fill();
  }
  // Néon de l'enseigne.
  g.font = 'bold 86px sans-serif';
  g.textAlign = 'center';
  g.shadowColor = '#ff6fa3';
  g.shadowBlur = 40;
  g.fillStyle = '#ffd1e3';
  g.fillText('STYLE', w / 2, 130);
  g.shadowBlur = 0;
  // Sol.
  const floor = g.createLinearGradient(0, h * 0.8, 0, h);
  floor.addColorStop(0, '#c98e63');
  floor.addColorStop(1, '#7b4f3a');
  g.fillStyle = floor;
  g.fillRect(0, h * 0.8, w, h * 0.2);
}

/**
 * Scène du créateur : le personnage, immobile et de face, cadré de près, sur un décor de boutique flou.
 * Il ne tourne pas tout seul ; on peut le faire pivoter en glissant le doigt.
 */
export class Studio {
  readonly element = document.createElement('div');
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 0.05, 50);
  private rig: AppearanceRig | null = null;
  /** Style du personnage affiché (réaliste ou dessin animé) : on le reconstruit quand il change. */
  private realistic = false;
  private loading = 0;
  private frame: Framing = 'buste';
  private cam = { ...FRAMES.buste };
  private yaw = 0;
  private height = 1;
  private raf = 0;
  private last = performance.now();
  private alive = true;

  /** Appelé quand le personnage est affiché pour la première fois. */
  onReady: (() => void) | null = null;

  /** `backdrop` = false : fond transparent, l'écran qui l'accueille dessine le sien. */
  constructor(appearance: Appearance, backdrop = true, framing: Framing = 'buste') {
    this.element.className = 'studio-stage';
    this.frame = framing;
    this.cam = { ...FRAMES[framing] };
    if (backdrop) {
      const bg = document.createElement('canvas');
      bg.className = 'studio-bg';
      paintShop(bg);
      this.element.append(bg);
    }
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = 'studio-canvas';
    this.element.append(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight(0xfff6df, 0x6f7f96, 1.7));
    const key = new THREE.DirectionalLight(0xffe6bc, 2.3);
    key.position.set(1.5, 3, 3);
    const rim = new THREE.DirectionalLight(0xff9ec4, 1.6);
    rim.position.set(-2.5, 2, -2.5);
    const fill = new THREE.DirectionalLight(0x9fd7ff, 0.6);
    fill.position.set(-3, 1, 2);
    this.scene.add(key, rim, fill);

    // Rotation au doigt (seulement quand le joueur glisse).
    let dragX: number | null = null;
    const c = this.renderer.domElement;
    c.addEventListener('pointerdown', (e) => {
      dragX = e.clientX;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener('pointermove', (e) => {
      if (dragX === null) return;
      this.yaw += (e.clientX - dragX) * 0.012;
      dragX = e.clientX;
    });
    const up = () => (dragX = null);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);

    this.scene.environment = sunsetEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.45;
    this.load(appearance);
    this.raf = requestAnimationFrame(this.tick);
  }

  private wanted!: Appearance;
  private load(a: Appearance): void {
    this.wanted = a;
    this.realistic = !!a.person;
    const id = ++this.loading;
    void createCharacter(a, false).then((rig) => {
      if (!this.alive || id !== this.loading) return rig.dispose?.();
      if (this.rig) {
        this.scene.remove(this.rig.object);
        this.rig.dispose?.();
      }
      rig.object.rotation.y = this.yaw;
      this.rig = rig;
      this.scene.add(rig.object);
      // Un article essayé pendant le chargement n'est pas perdu.
      if (this.wanted !== a) rig.applyAppearance(this.wanted);
      this.onReady?.();
      this.onReady = null;
    });
  }

  setAppearance(a: Appearance): void {
    this.height = a.height / 1.75;
    this.wanted = a;
    if (!!a.person !== this.realistic) this.load(a);
    else this.rig?.applyAppearance(a);
  }

  /** Change le cadrage en douceur (visage pour les cheveux, corps pour la tenue…). */
  setFraming(f: Framing): void {
    this.frame = f;
  }

  /** Remet le personnage de face (ou au cap demandé, pour montrer le dos). */
  resetTurn(yaw = 0): void {
    this.yaw = yaw;
  }

  private tick = (now: number): void => {
    if (!this.alive) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const box = this.renderer.domElement.parentElement?.getBoundingClientRect();
    if (box && box.width > 0) {
      const w = Math.round(box.width), h = Math.round(box.height);
      const size = this.renderer.getSize(new THREE.Vector2());
      if (size.x !== w || size.y !== h) {
        this.renderer.setSize(w, h, false);
        this.camera.aspect = w / h;
        this.camera.updateProjectionMatrix();
      }
    }
    const target = FRAMES[this.frame];
    const k = 1 - Math.exp(-6 * dt);
    this.cam.y += (target.y - this.cam.y) * k;
    this.cam.dist += (target.dist - this.cam.dist) * k;
    this.cam.look += (target.look - this.cam.look) * k;
    // Sur écran étroit (portrait), on recule un peu pour garder les épaules.
    const narrow = Math.max(1, 0.8 / Math.max(0.3, this.camera.aspect));
    const s = this.height;
    this.camera.position.set(0, this.cam.y * s, this.cam.dist * narrow);
    this.camera.lookAt(0, this.cam.look * s, 0);
    if (this.rig) {
      this.rig.object.rotation.y += (this.yaw - this.rig.object.rotation.y) * Math.min(1, dt * 12);
      this.rig.update(dt, 0); // respiration au repos, sans déplacement
    }
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.tick);
  };

  dispose(): void {
    this.alive = false;
    cancelAnimationFrame(this.raf);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.element.remove();
  }
}
