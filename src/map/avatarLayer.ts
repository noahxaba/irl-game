import {model} from './parkedCars';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import type { LngLat } from '../core/geo';
import { ProceduralCharacter, type CharacterRig } from '../characters/rig';
import { sunsetEnvironment } from '../core/envLight';
import { SUN_DIR, shadowsWanted } from './sunShadows';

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
  // Les deux rigs placent leur anneau dans un groupe directement sous la racine.
  private findMarker(rig:CharacterRig){
    return rig.object.children.find(g=>g.children.some(o=>o instanceof THREE.Mesh && o.geometry instanceof THREE.RingGeometry));
  }
  private marker = this.findMarker(this.rig);
  private heading = 0;
  private speed = 0;
  private dt = 0;
  private frameDt = 0;
  private turnRate = 0;
  private lean = 0;
  /** Le personnage est agrandi pour rester lisible vu du ciel. */
  private readonly displayScale = 1.85;

  constructor(start: LngLat) {
    this.position = start;
    this.scene.add(this.rig.object);
    const shadow = new THREE.Mesh(new THREE.CircleGeometry(.52, 28),
      new THREE.MeshBasicMaterial({color:0x1b2533, transparent:true, opacity:shadowsWanted ? .2 : .34,depthWrite:false}));
    shadow.rotation.x = -Math.PI/2;
    shadow.scale.set(1, .66, 1);
    shadow.position.y = .008;
    this.scene.add(shadow);
    this.scene.add(new THREE.HemisphereLight(0xfff6df, 0x7787a0, 1.6));
    const sun = new THREE.DirectionalLight(0xffe6bc, 2.4);
    // Même soleil que la ville : l'ombre du personnage part dans le même sens que celle des immeubles.
    sun.position.copy(SUN_DIR).multiplyScalar(10);
    this.scene.add(sun, sun.target);
    if (shadowsWanted) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(512, 512);
      const cam = sun.shadow.camera as THREE.OrthographicCamera;
      cam.left = cam.bottom = -2.2;
      cam.right = cam.top = 2.2;
      cam.near = 0.5;
      cam.far = 30;
      sun.shadow.bias = -0.001;
      sun.shadow.radius = 3;
      // Ombre portée du personnage sur la chaussée (plaque transparente qui ne montre que l'ombre).
      const catcher = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShadowMaterial({ color: 0x2a1640, opacity: 0.42, depthWrite: false }));
      catcher.rotation.x = -Math.PI / 2;
      catcher.position.y = 0.01;
      catcher.receiveShadow = true;
      this.scene.add(catcher);
    }
    // Contre-jour rosé du coucher de soleil : détache la silhouette du sol.
    const rim = new THREE.DirectionalLight(0xff9ec4, 1.4);
    rim.position.set(30, 25, -50);
    this.scene.add(rim);
  }

  /** Remplace le personnage (ex. modèle 3D GLB chargé). */
  private car?:THREE.Group;
  setVehicle(item?:{shape:number;paint:number}){
    if(this.car){
      this.scene.remove(this.car);
      for(const m of this.car.children){
        if(m instanceof THREE.InstancedMesh){m.geometry.dispose();m.material.dispose();m.dispose();}
      }
      this.car=undefined;
    }
    this.rig.object.visible=!item;
    if(!item)return;
    const parts=model(item.shape);
    for(const m of parts){
      m.count=1;m.setMatrixAt(0,new THREE.Matrix4());m.castShadow=true;
    }
    parts[0].setColorAt(0,new THREE.Color(item.paint));
    this.car=new THREE.Group().add(...parts);
    this.scene.add(this.car);
  }

  setRig(rig: CharacterRig): void {
    this.scene.remove(this.rig.object);
    this.rig.dispose?.();
    this.rig = rig;
    rig.object.visible=!this.car;
    this.marker=this.findMarker(rig);
    this.scene.add(rig.object);
  }

  private asleep = false;
  /** Écran plein par-dessus la carte (boutique) : on arrête de la redessiner pour laisser toute la puissance à l'écran. */
  sleep(on: boolean): void {
    this.asleep = on;
    if (!on) this.map?.triggerRepaint();
  }

  setPose(p: LngLat, headingDeg: number, speed: number, dt: number, turnRate = 0): void {
    this.position = p;
    this.turnRate = turnRate;
    this.heading = headingDeg;
    this.speed = speed;
    this.dt += dt;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = shadowsWanted;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    const merc = maplibregl.MercatorCoordinate.fromLngLat([this.position.lng, this.position.lat], 0);
    const s = merc.meterInMercatorCoordinateUnits() * (this.car?1:this.displayScale);

    // Le perso est agrandi : on anime à sa vitesse "à son échelle" pour que les pieds ne glissent pas.
    if(this.marker){
      const alpha=THREE.MathUtils.smoothstep(19.65-this.map.getZoom(),0,1.35);
      this.marker.visible=alpha>0;
      for(const child of this.marker.children){
        if(child instanceof THREE.Mesh && child.material instanceof THREE.MeshBasicMaterial){
          child.material.transparent=true;
          child.material.depthWrite=false;
          child.material.opacity=alpha*.88;
        }
      }
    }
    this.frameDt = this.dt;
    if(this.car)this.car.rotation.y=Math.PI-this.heading*Math.PI/180;
    else this.rig.update(this.dt, this.speed / this.displayScale);
    this.dt = 0;
    // Cap : 0° = nord. En Three.js (et en glTF), le personnage regarde vers +z.
    this.rig.object.rotation.order = 'YXZ';
    this.rig.object.rotation.y = Math.PI - (this.heading * Math.PI) / 180;
    // Penche dans les virages, proportionnellement à la vitesse (comme un vrai coureur).
    const lean = Math.max(-0.22, Math.min(0.22, ((this.turnRate * Math.PI) / 180) * (this.speed / this.displayScale) * 0.045));
    this.lean += (lean - this.lean) * Math.min(1, this.frameDt * 8);
    this.rig.object.rotation.z = this.lean;

    const world = new THREE.Matrix4()
      .makeTranslation(merc.x, merc.y, merc.z)
      .scale(new THREE.Vector3(s, -s, s))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

    const m = new THREE.Matrix4().fromArray(options.defaultProjectionData.mainMatrix as unknown as number[]);
    this.camera.projectionMatrix = m.multiply(world);
    if (!this.scene.environment) {
      // Reflets du ciel du soir sur la peau, les cheveux et les tissus des personnages réalistes.
      this.renderer.resetState();
      this.scene.environment = sunsetEnvironment(this.renderer);
      this.scene.environmentIntensity = 0.4;
    }
    this.renderer.resetState();
    // Le personnage reste toujours visible, même derrière un immeuble.
    this.renderer.clearDepth();
    this.renderer.render(this.scene, this.camera);
    if (!this.asleep) this.map.triggerRepaint();
  }
}
