import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat } from '../core/geo';

/** Personnage low-poly original, construit en code (aucun asset externe). */
function buildCharacter(): THREE.Group {
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0xc68642 });
  const jacket = new THREE.MeshStandardMaterial({ color: 0x8b1e3f });
  const pants = new THREE.MeshStandardMaterial({ color: 0x1f2937 });
  const shoes = new THREE.MeshStandardMaterial({ color: 0xf5f5f5 });

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
    return mesh;
  };
  box(0.18, 0.1, 0.3, shoes, -0.12, 0.05, 0.04);
  box(0.18, 0.1, 0.3, shoes, 0.12, 0.05, 0.04);
  box(0.18, 0.8, 0.2, pants, -0.12, 0.5);
  box(0.18, 0.8, 0.2, pants, 0.12, 0.5);
  box(0.56, 0.65, 0.3, jacket, 0, 1.22);
  box(0.14, 0.6, 0.16, jacket, -0.36, 1.2);
  box(0.14, 0.6, 0.16, jacket, 0.36, 1.2);
  box(0.3, 0.32, 0.3, skin, 0, 1.73);
  // Repère de direction : petit cône devant le personnage.
  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.25, 0.5, 12),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b }),
  );
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.05, 0.75);
  g.add(arrow);
  // Halo au sol, pour rester visible de loin.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.9, 1.15, 32),
    new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.6, side: THREE.DoubleSide }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  g.add(ring);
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
  private readonly displayScale = 3;

  constructor(start: LngLat) {
    this.position = start;
    this.scene.add(this.character);
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x202030, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(30, 80, 40);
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
    this.renderer.render(this.scene, this.camera);
    this.map.triggerRepaint();
  }
}
