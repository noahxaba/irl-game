import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat } from '../core/geo';

/** Dégradé à 3 paliers : donne l'ombrage "dessin animé" (cel-shading). */
function toonRamp(): THREE.DataTexture {
  const data = new Uint8Array([90, 90, 90, 255, 180, 180, 180, 255, 255, 255, 255, 255]);
  const tex = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

const OUTLINE = new THREE.MeshBasicMaterial({ color: 0x2a1640, side: THREE.BackSide });

/** Personnage low-poly original, style illustré (cel-shading + contour). Aucun asset externe. */
function buildCharacter(): THREE.Group {
  const g = new THREE.Group();
  const ramp = toonRamp();
  const toon = (color: number) => new THREE.MeshToonMaterial({ color, gradientMap: ramp });
  const skin = toon(0xd99a6c);
  const hair = toon(0x2b1b2e);
  const jacket = toon(0x1fb5a8);
  const tee = toon(0xfff4ea);
  const pants = toon(0x2d2a5a);
  const shoes = toon(0xff8a3d);

  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    // Contour : copie légèrement agrandie, rendue de l'intérieur.
    const outline = new THREE.Mesh(geo, OUTLINE);
    outline.scale.setScalar(1.08);
    mesh.add(outline);
    g.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

  part(box(0.2, 0.12, 0.32), shoes, -0.12, 0.06, 0.04);
  part(box(0.2, 0.12, 0.32), shoes, 0.12, 0.06, 0.04);
  part(box(0.19, 0.78, 0.21), pants, -0.12, 0.5);
  part(box(0.19, 0.78, 0.21), pants, 0.12, 0.5);
  part(box(0.5, 0.62, 0.26), tee, 0, 1.2);
  part(box(0.2, 0.64, 0.3), jacket, -0.2, 1.21);
  part(box(0.2, 0.64, 0.3), jacket, 0.2, 1.21);
  part(box(0.15, 0.6, 0.17), jacket, -0.37, 1.2);
  part(box(0.15, 0.6, 0.17), jacket, 0.37, 1.2);
  part(new THREE.SphereGeometry(0.19, 16, 12), skin, 0, 1.74);
  part(new THREE.SphereGeometry(0.2, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), hair, 0, 1.78, -0.02);

  // Halo au sol, pour repérer le joueur.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.05, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  g.add(ring);
  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.45, 3),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.03, 1.25);
  g.add(arrow);
  return g;
}

/**
 * Calque MapLibre qui dessine des objets Three.js à des coordonnées réelles.
 * Unités de la scène : 1 = 1 mètre, y = haut.
 */
export class AvatarLayer implements CustomLayerInterface {
  readonly id = 'avatar-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map!: MlMap;
  private renderer!: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly character = buildCharacter();
  private position: LngLat;
  private heading = 0;
  private walkTime = 0;
  /** Le personnage est agrandi pour rester lisible vu du ciel. */
  private readonly displayScale = 2.5;

  constructor(start: LngLat) {
    this.position = start;
    this.scene.add(this.character);
    this.scene.add(new THREE.HemisphereLight(0xffd6e8, 0x6b4a9a, 1.6));
    const sun = new THREE.DirectionalLight(0xffc49a, 2.4);
    sun.position.set(-40, 60, 30);
    this.scene.add(sun);
  }

  setPose(p: LngLat, headingDeg: number, moving: boolean, dt: number): void {
    this.position = p;
    this.heading = headingDeg;
    this.walkTime = moving ? this.walkTime + dt : 0;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    const merc = maplibregl.MercatorCoordinate.fromLngLat([this.position.lng, this.position.lat], 0);
    const s = merc.meterInMercatorCoordinateUnits() * this.displayScale;

    // Petit rebond de marche.
    const bob = this.walkTime > 0 ? Math.abs(Math.sin(this.walkTime * 9)) * 0.08 : 0;
    this.character.position.y = bob;
    // Cap : 0° = nord. En Three.js, le personnage regarde vers +z.
    this.character.rotation.y = Math.PI - (this.heading * Math.PI) / 180;

    const world = new THREE.Matrix4()
      .makeTranslation(merc.x, merc.y, merc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

    const m = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix = m.multiply(world);
    this.renderer.resetState();
    // Le personnage reste toujours visible, même derrière un immeuble.
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
    this.map.triggerRepaint();
  }
}
