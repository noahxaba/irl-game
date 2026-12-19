import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat } from '../core/geo';
import { ProceduralCharacter, type CharacterRig } from '../characters/rig';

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
  private rig: CharacterRig = new ProceduralCharacter();
  private position: LngLat;
  private heading = 0;
  private speed = 0;
  private dt = 0;
  /** Le personnage est agrandi pour rester lisible vu du ciel. */
  private readonly displayScale = 2.5;

  constructor(start: LngLat) {
    this.position = start;
    this.scene.add(this.rig.object);
    this.scene.add(new THREE.HemisphereLight(0xffd6e8, 0x6b4a9a, 1.6));
    const sun = new THREE.DirectionalLight(0xffc49a, 2.4);
    sun.position.set(-40, 60, 30);
    this.scene.add(sun);
  }

  /** Remplace le personnage (ex. modèle 3D GLB chargé). */
  setRig(rig: CharacterRig): void {
    this.scene.remove(this.rig.object);
    this.rig.dispose?.();
    this.rig = rig;
    this.scene.add(rig.object);
  }

  setPose(p: LngLat, headingDeg: number, speed: number, dt: number): void {
    this.position = p;
    this.heading = headingDeg;
    this.speed = speed;
    this.dt += dt;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    const merc = maplibregl.MercatorCoordinate.fromLngLat([this.position.lng, this.position.lat], 0);
    const s = merc.meterInMercatorCoordinateUnits() * this.displayScale;

    // Le perso est agrandi : on anime à sa vitesse "à son échelle" pour que les pieds ne glissent pas.
    this.rig.update(this.dt, this.speed / this.displayScale);
    this.dt = 0;
    // Cap : 0° = nord. En Three.js (et en glTF), le personnage regarde vers +z.
    this.rig.object.rotation.y = Math.PI - (this.heading * Math.PI) / 180;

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
