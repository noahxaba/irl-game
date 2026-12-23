import {Storefronts} from './storefronts';
import type {District} from './economy';
import { ParkedCars } from './parkedCars';
import { bays, carPosts, selectCars, type Car } from './parking';
import { celebrationTree, streetLights } from './festive';
import { Season } from './season';
import {StreetSpace,setStreetSpace,postIndex,type Seat} from './streetSpace';
import { GroundDetail } from './surfaces';
import { featureNear, sourceFeatures, tileNear, tileStore, type MapFeature } from './tileStore';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MlMap } from 'maplibre-gl';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { distanceMeters, type LngLat } from '../core/geo';
import { SunShadows } from './sunShadows';
import { buildingView, buildingGeometrySteps, buildingMaterial, hasPitchedRoof, type BuildingHint, type Footprint } from './buildings';

/**
 * Mobilier urbain en 3D autour du joueur : arbres (parcs, grandes avenues) et lampadaires.
 * Placés à partir des vraies données OSM déjà chargées par la carte, recalculés quand le joueur s'éloigne.
 * Rendu en instances (un seul appel de dessin par type d'objet), style illustré avec contours.
 */

const RADIUS = 420; // mètres autour du joueur (arbres, lampadaires, voitures)
const BUILDING_RADIUS = 750;
const REBUILD_DISTANCE = 90;
const MAX_TREES = 2500;
const MAX_LAMPS = 900;

/** Demi-largeur de chaussée (m), identique à style.ts. */
const HALF_ROAD: Record<string, number> = {
  motorway: 9, trunk: 9, primary: 7, secondary: 6, tertiary: 5, minor: 3.5, service: 2.25,
};
const AVENUES = new Set(['primary', 'secondary', 'tertiary', 'trunk']);
/** Classes de points d'intérêt OSM qui signalent une boutique ou un café au rez-de-chaussée. */
const SHOP_POI = new Set(['shop', 'grocery', 'clothing_store', 'bakery', 'butcher', 'restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'beer',
  'ice_cream', 'pharmacy', 'bank', 'hairdresser', 'jewelry', 'laundry', 'books', 'alcohol_shop', 'florist', 'furniture', 'hardware',
  'mobile_phone', 'optician', 'shoe', 'toys', 'gift', 'music', 'art_gallery', 'stationery', 'bicycle', 'deli', 'confectionery']);
const MAJOR = new Set(['primary', 'secondary', 'tertiary', 'trunk', 'motorway']);

type Pt = [number, number]; // x = est, z = sud (mètres)
type Ring = { pts: Pt[]; minX: number; minZ: number; maxX: number; maxZ: number };

function ringOf(pts: Pt[]): Ring {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { pts, minX, minZ, maxX, maxZ };
}

function inRing(r: Ring, x: number, z: number): boolean {
  if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) return false;
  let inside = false;
  const p = r.pts;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Index spatial simple (grille) pour tester vite si un point tombe dans un immeuble. */
class RingGrid {
  private readonly cells = new Map<string, Ring[]>();
  constructor(private readonly size = 30) {}
  add(r: Ring): void {
    for (let cx = Math.floor(r.minX / this.size); cx <= Math.floor(r.maxX / this.size); cx++)
      for (let cz = Math.floor(r.minZ / this.size); cz <= Math.floor(r.maxZ / this.size); cz++) {
        const k = `${cx},${cz}`;
        const list = this.cells.get(k);
        if (list) list.push(r);
        else this.cells.set(k, [r]);
      }
  }
  hits(x: number, z: number, margin = 0): boolean {
    const list = this.cells.get(`${Math.floor(x / this.size)},${Math.floor(z / this.size)}`);
    if (!list) return false;
    for (const r of list) {
      if (inRing(r, x, z)) return true;
      if (margin && (inRing(r, x + margin, z) || inRing(r, x - margin, z) || inRing(r, x, z + margin) || inRing(r, x, z - margin))) return true;
    }
    return false;
  }
}

function rand(seed: number): number {
  const s = Math.sin(seed * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

const matte = (color:number) => new THREE.MeshLambertMaterial({color});

/** Un type d'objet = plusieurs pièces qui partagent les mêmes positions d'instances (et, en option, une teinte par instance). */
class Kind {
  readonly group = new THREE.Group();
  private readonly meshes: Array<{ mesh: THREE.InstancedMesh; tint: boolean }> = [];
  count = 0;
  constructor(parts: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material; tint?: boolean }>, readonly max: number) {
    for (const p of parts) {
      const m = new THREE.InstancedMesh(p.geo, p.mat, max);
      m.frustumCulled = false;
      m.count = 0;
      this.meshes.push({ mesh: m, tint: !!p.tint });
      this.group.add(m);

    }
  }
  private matrices: THREE.Matrix4[] = [];
  private hidden = new Set<number>();
  private lastX = NaN;
  private lastZ = NaN;
  private lastFx = NaN;
  private lastFz = NaN;
  private lastReach = NaN;
  // Garder les matrices initiales pour restituer la végétation après la rotation.
  clearView(px:number,pz:number,fx:number,fz:number,reach:number):void {
    if(!reach && !this.hidden.size)return;
    if(px===this.lastX && pz===this.lastZ && fx===this.lastFx && fz===this.lastFz && reach===this.lastReach)return;
    this.lastX=px; this.lastZ=pz; this.lastFx=fx; this.lastFz=fz; this.lastReach=reach;
    const limit=reach*reach+12;
    for(let i=0;i<this.count;i++){
      const m=this.matrices[i];
      const dx=m.elements[12]-px, dz=m.elements[14]-pz;
      if(dx*dx+dz*dz>limit && (!this.hidden.size || !this.hidden.has(i))) continue;
      const back=-(dx*fx+dz*fz);
      const hide=reach>0 && back>-.6 && back<reach && Math.abs(dx*fz-dz*fx)<3.2;
      if(hide===this.hidden.has(i)) continue;
      if(hide) this.hidden.add(i); else this.hidden.delete(i);
      for(const {mesh} of this.meshes){
        if(hide) mesh.instanceMatrix.array[i*16+13]=-1000;
        else mesh.setMatrixAt(i,m);
        mesh.instanceMatrix.needsUpdate=true;
      }
    }
  }
  set(items: Array<{ m: THREE.Matrix4; c?: THREE.Color }>): void {
    this.matrices=items.map(item=>item.m);
    this.hidden.clear();
    this.lastX=NaN;
    this.count = Math.min(items.length, this.max);
    for (const { mesh, tint } of this.meshes) {
      for (let i = 0; i < this.count; i++) {
        mesh.setMatrixAt(i, items[i].m);
        if (tint) mesh.setColorAt(i, items[i].c ?? WHITE);
      }
      mesh.count = this.count;
      mesh.instanceMatrix.needsUpdate = true;
      if (tint && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}
const WHITE = new THREE.Color(1, 1, 1);

const flat = (c: number) => Object.assign(matte(c), { flatShading: true });

// Branches fourchues et bouquets de feuilles. Une géométrie partagée par espèce.
function roundTreeKind(): Kind {
  const wood=[new THREE.CylinderGeometry(.15,.27,3,7).translate(0,1.5,0)];
  const foliage:THREE.BufferGeometry[]=[];
  for(let i=0;i<6;i++){
    const a=i*2.4, x=Math.cos(a), z=Math.sin(a);
    const y=4.05+.39*i, r=i===5?.26:1.55;
    const axis=new THREE.Vector3(x*r,y-2.1,z*r);
    const limb=new THREE.CylinderGeometry(.065,.14,axis.length(),5,1,true);
    limb.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.clone().normalize()));
    limb.translate(axis.x*.5,2.1+axis.y*.5,axis.z*.5);
    wood.push(limb);
    const ball=new THREE.IcosahedronGeometry(i===5?1.95:1.6,i===5?1:0);
    ball.scale(1.05,.86,1).rotateY(a).translate(x*r,y,z*r);
    const p=ball.getAttribute('position');
    const colors:number[]=[];
    for(let n=0;n<p.count;n++){
      const light=.48+.105*(p.getY(n)-2.5)+.12*rand(i*39+Math.floor(n/3));
      // Vary leaf colour between the core and outer crown.
      const sun=Math.min(1,Math.hypot(p.getX(n),p.getZ(n))*.32);
      const leaf=light*(.84+.32*sun);
      colors.push(leaf*(.84+.35*sun),leaf,leaf*(1.02-.27*sun));
    }
    ball.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    foliage.push(ball);
  }
  return new Kind([
    {geo:mergeGeometries(wood)!,mat:new THREE.MeshLambertMaterial({color:0x684a34})},
    {geo:mergeGeometries(foliage)!,mat:new THREE.MeshLambertMaterial({vertexColors:true}),tint:true},
  ], MAX_TREES);
}

// Banc à lattes de bois, deux jardinières en pierre et fleurs.
function seatKind():Kind{
  const parts:THREE.BufferGeometry[]=[];
  function box(w:number,h:number,d:number,x:number,y:number,z:number,color:number){
    const g=new THREE.BoxGeometry(w,h,d).translate(x,y,z);
    const c=new THREE.Color(color), attr=[];
    for(let j=0;j<g.getAttribute('position').count;j++)attr.push(c.r,c.g,c.b);
    g.setAttribute('color',new THREE.Float32BufferAttribute(attr,3));
    parts.push(g);
  }
  for(const side of [-1,1]){
    box(.12,.48,.68,.94*side,.24,0,0x263e43);
    box(.1,.67,.09,.94*side,.83,-.31,0x263e43);
    const x=1.73*side;
    box(.83,.64,.84,x,.32,0,0xb7aa8d);
    box(.94,.12,.94,x,.67,0,0xe8d8ba);
    box(.82,.22,.82,x,.81,0,0x527346);
    for(let j=0;j<6;j++){
      const t=j*2.4;
      box(.19,.16+rand(j)*.16,.19,x+.31*Math.cos(t),.95,.31*Math.sin(t),[0xe86a50,0xffc549,0xfff1de][j%3]);
    }
  }
  for(let i=0;i<4;i++) box(2.56,.105,.15,0,.53,.27-.18*i,0xb76e38);
  for(let i=0;i<3;i++) box(2.56,.14,.105,0,.74+.17*i,-.29,0xcf8448);
  return new Kind([{geo:mergeGeometries(parts)!,mat:new THREE.MeshLambertMaterial({vertexColors:true})}],100);
}

/** Conifères en étages. */
function pineKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.18, 0.26, 2, 6).translate(0, 1, 0);
  const crown = mergeGeometries([
    new THREE.ConeGeometry(2.3, 3.2, 7).translate(0, 3.2, 0),
    new THREE.ConeGeometry(1.8, 2.8, 7).translate(0, 4.8, 0),
    new THREE.ConeGeometry(1.2, 2.4, 7).translate(0, 6.3, 0),
  ])!;
  return new Kind([
    { geo: trunk, mat: matte(0x624938) },
    { geo: crown, mat: new THREE.MeshLambertMaterial({color:0xffffff}), tint: true },
  ], 900);
}

/** Peupliers élancés. */
function poplarKind(): Kind {
  const trunk = new THREE.CylinderGeometry(0.16, 0.24, 2.4, 6).translate(0, 1.2, 0);
  const crown = mergeGeometries([
    new THREE.IcosahedronGeometry(1.45,0).scale(1,1.48,1).translate(0,3.8,0),
    new THREE.IcosahedronGeometry(1.32,1).scale(.94,1.76,.94).translate(.16,5.75,-.1),
    new THREE.IcosahedronGeometry(.98,0).scale(1,1.9,1).translate(-.14,7.36,0),
  ])!;
  return new Kind([
    { geo: trunk, mat: matte(0x624938) },
    { geo: crown, mat: new THREE.MeshLambertMaterial({color:0xffffff}), tint: true },
  ], 900);
}

/** Buissons et haies basses. */
function bushKind(): Kind {
  const geo = mergeGeometries([
    new THREE.IcosahedronGeometry(0.9, 0).translate(0, 0.6, 0),
    new THREE.IcosahedronGeometry(0.7, 0).translate(0.8, 0.5, 0.2),
    new THREE.IcosahedronGeometry(0.6, 0).translate(-0.7, 0.45, -0.3),
  ])!;
  return new Kind([{ geo, mat: flat(0xffffff), tint: true }], 2500);
}

function lampKind(pool:THREE.ShaderMaterial): Kind {
  const pole = mergeGeometries([
    new THREE.CylinderGeometry(0.07, 0.12, 6, 6).translate(0, 3, 0),
    new THREE.CylinderGeometry(0.2, 0.24, 0.5, 8).translate(0, 0.25, 0),
    new THREE.BoxGeometry(0.09, 0.09, 1.3).translate(0, 5.95, 0.6),
    new THREE.BoxGeometry(0.5, 0.18, 0.34).translate(0, 5.85, 1.2),
  ])!;
  const light = new THREE.BoxGeometry(0.4, 0.06, 0.26).translate(0, 5.74, 1.2);
  return new Kind([
    { geo: new THREE.PlaneGeometry(12,12).rotateX(-Math.PI/2).translate(0,.045,1.2), mat:pool },
    { geo: pole, mat: matte(0x37434e) },
    { geo: light, mat: new THREE.MeshBasicMaterial({ color: 0xffe2a8 }) },
  ], MAX_LAMPS);
}

/** Bandes blanches : pointillés centraux et passages piétons, à taille réelle. */
function stripeKind(): Kind {
  const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
  return new Kind([{ geo, mat: new THREE.MeshBasicMaterial({ color: 0xe0dcc9, side: THREE.DoubleSide }) }], 9000);
}

/** Objets sur les toits : blocs de climatisation, cheminées, édicules. */
function roofPropKind(): Kind {
  const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  return new Kind([{ geo, mat: matte(0xffffff), tint: true }], 3000);
}

const LEAVES = ['#4e8256','#8da74d','#3b6b4d','#79974a','#64853b','#ad823c'].map((c) => new THREE.Color(c));
const PINES = ['#326458','#3d7360','#2f544c'].map((c) => new THREE.Color(c));
const BUSHES = ['#71964f','#618553','#567d52','#7b9b5b'].map((c) => new THREE.Color(c));
const ROOF_PROPS = ['#d5d4ce', '#a8b3b7', '#596977', '#bcae9c'].map((c) => new THREE.Color(c));

/** Tuile z14 (celle des données) qui contient un point. */
function tileBounds(lng: number, lat: number): [number, number, number, number] {
  const n = 2 ** 14;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  const lngOf = (tx: number) => (tx / n) * 360 - 180;
  const latOf = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return [lngOf(x), latOf(y + 1), lngOf(x + 1), latOf(y)];
}

/** Découpe un contour au rectangle de sa tuile (Sutherland-Hodgman) : supprime les recouvrements entre tuiles voisines. */
function clipRing(ring: number[][], [w, s, e, n]: [number, number, number, number]): number[][] {
  let out = ring;
  const edges: Array<[(p: number[]) => boolean, (a: number[], b: number[]) => number[]]> = [
    [(p) => p[0] >= w, (a, b) => [w, a[1] + ((b[1] - a[1]) * (w - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= e, (a, b) => [e, a[1] + ((b[1] - a[1]) * (e - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= s, (a, b) => [a[0] + ((b[0] - a[0]) * (s - a[1])) / (b[1] - a[1]), s]],
    [(p) => p[1] <= n, (a, b) => [a[0] + ((b[0] - a[0]) * (n - a[1])) / (b[1] - a[1]), n]],
  ];
  for (const [inside, cut] of edges) {
    const src = out;
    out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i], prev = src[(i + src.length - 1) % src.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (!out.length) break;
  }
  return out;
}

export class CityDecorLayer implements CustomLayerInterface {
  readonly id = 'city-decor-3d';
  readonly type = 'custom' as const;
  readonly renderingMode = '3d' as const;

  private map!: MlMap;
  private renderer!: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly stores=new Storefronts();
  private district?:District;
  setDistrict(area:District){
    this.district=area;
    if(this.origin)this.stores.place(area,this.originX,this.originY,this.unitScale);
  }
  private readonly season = new Season(this.scene);
  private readonly parking = new ParkedCars();
  private readonly firs = new Kind(celebrationTree(this.season.pool),48);
  private readonly garlands = new Kind(streetLights(),96);
  private decorated=false;
  private readonly ground = new GroundDetail();
  private readonly camera = new THREE.Camera();
  private readonly trees = roundTreeKind();
  private readonly pines = pineKind();
  private readonly poplars = poplarKind();
  private readonly bushes = bushKind();
  private readonly lamps = lampKind(this.season.pool);
  private readonly seats = seatKind();
  private readonly stripes = stripeKind();
  private readonly roofProps = roofPropKind();
  private readonly buildingMesh = new THREE.Mesh(new THREE.BufferGeometry(), buildingMaterial());
  /** Ombres portées du soleil (immeubles, arbres, mobilier) autour du joueur. */
  readonly shadows = new SunShadows(this.season.sun, this.scene);
  private origin: LngLat | null = null;
  private center: LngLat;
  /** Centre du décor : un peu devant le joueur, là où regarde la caméra, pour que tout soit prêt avant d'y arriver. */
  private anchor: LngLat;
  private bearing = 0;
  private dirty = true;
  private readonly groundTiles=new Map<string,MapFeature[]>();
  private groundLayer(layer:string, origin:maplibregl.MercatorCoordinate){
    const features=sourceFeatures(this.map,layer);
    const groups=new Map<string,MapFeature[]>();
    for(const f of features){
      const tile=f.tile;
      if(!tile || !Number.isFinite(tile.z))return features;
      // Ignorer les tuiles simplifiées de l'horizon et limiter le cache au carré de l'atlas.
      const n=2**tile.z, pad=420*n/40075016.686;
      if(tile.z<14 || Math.abs(origin.x*n-tile.x-.5)>.5+pad ||
          Math.abs(origin.y*n-tile.y-.5)>.5+pad)continue;
      const key=layer+'/'+tile.z+'/'+tile.x+'/'+tile.y;
      if(!groups.has(key))groups.set(key,[]);
      groups.get(key)!.push(f);
    }
    // Conserver les tuiles déjà chargées tant que le secteur est le même.
    for(const [key,group] of groups)this.groundTiles.set(key,group);
    return [...this.groundTiles.keys()].filter(k=>k.startsWith(layer+'/')).sort()
      .flatMap(k=>this.groundTiles.get(k)!);
  }
  private lastBuild = 0;
  private job: Generator<'wait' | void, void> | null = null;
  private readonly worldMatrix=new THREE.Matrix4();
  private readonly projectedHead=new THREE.Vector3();
  private originX=0;
  private originY=0;
  private unitScale=1;
  lastBuildings: Array<{ x: number; z: number; seed: number }> = [];

  constructor(start: LngLat) {
    this.center = start;
    this.anchor = start;
    this.buildingMesh.frustumCulled = false;
    for (const k of [this.trees, this.pines, this.poplars, this.bushes, this.lamps, this.seats, this.stripes, this.roofProps]) this.scene.add(k.group);
    this.scene.add(this.stores,this.ground.mesh, this.buildingMesh,this.firs.group,this.garlands.group,this.parking.group);
    this.buildingMesh.castShadow = this.buildingMesh.receiveShadow = true;
    for (const k of [this.trees, this.pines, this.poplars, this.bushes, this.lamps, this.seats, this.roofProps, this.firs, this.parking]) {
      k.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    }
    const {night,snow}=this.season;
    Object.assign(this.ground.mesh.material.uniforms,{uNight:night,uSnow:snow});
    buildingView.uNight=night;
    buildingView.uSnow=snow;
    // Frost only the upper faces of crowns. Keep bark and street furniture dark.
    for(const kind of [this.trees,this.pines,this.poplars,this.bushes]){
      const crown=kind.group.children[kind.group.children.length-1] as THREE.InstancedMesh;
      const material=crown.material as THREE.MeshLambertMaterial;
      material.onBeforeCompile=shader=>{
        shader.uniforms.uFrost=snow;
        shader.fragmentShader='uniform float uFrost;\n'+shader.fragmentShader.replace(
          '#include <normal_fragment_begin>',
          '#include <normal_fragment_begin>\ndiffuseColor.rgb=mix(diffuseColor.rgb,vec3(.78,.89,.97),uFrost*smoothstep(.22,.82,normal.y));');
      };
    }
  }

  /** Appelé à chaque image avec la position du joueur et l'orientation de la caméra. */
  follow(p: LngLat, cameraBearing = 0, anchor: LngLat = p): void {
    this.center = p;
    this.anchor = anchor;
    this.bearing = cameraBearing;
    if (!this.origin || distanceMeters(anchor, this.origin) > REBUILD_DISTANCE) this.dirty = true;
  }

  onAdd(map: MlMap, gl: WebGLRenderingContext | WebGL2RenderingContext): void {
    this.map = map;
    this.renderer = new THREE.WebGLRenderer({ canvas: map.getCanvas(), context: gl, antialias: true });
    this.renderer.autoClear = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // De nouvelles tuiles arrivent : on replace les objets (au plus une fois par seconde).
    // Seulement quand une nouvelle tuile de données arrive (et non à chaque événement de la carte).
    // Avec le préchargement, seules les tuiles qui touchent le quartier relancent la construction.
    map.on('sourcedata', (e) => {
      if (!tileStore()?.active && e.sourceId === 'osm' && (e as { tile?: unknown }).tile) this.dirty = true;
    });
    tileStore()?.onTile((t) => {
      if (tileNear(t, this.anchor, BUILDING_RADIUS)) this.dirty = true;
    });
  }

  /**
   * Reconstruction du quartier, découpée en étapes : elle s'étale sur quelques images (quelques ms par image)
   * au lieu de figer le jeu, puis tout change d'un coup quand c'est prêt. 'wait' = attendre l'image suivante.
   */
  private *rebuild(): Generator<'wait' | void, void> {
    // Origine fixe par secteur. Un nouveau lot de données ne décale plus le décor.
    const center = maplibregl.MercatorCoordinate.fromLngLat([this.anchor.lng,this.anchor.lat],0);
    const grid = 64 / 40075016.686;
    const snap = (v:number)=>Math.round(v/grid)*grid;
    const o = new maplibregl.MercatorCoordinate(snap(center.x),snap(center.y),0).toLngLat();
    const om = maplibregl.MercatorCoordinate.fromLngLat([o.lng, o.lat], 0);
    const unit = om.meterInMercatorCoordinateUnits();
    // Repère « monde » fixe (mètres à l'équateur), indépendant de la position du joueur :
    // un immeuble ou un arbre garde toujours le même aspect, quelle que soit la reconstruction.
    const W = 40075016.686;
    const wx = (x: number) => (om.x + x * unit) * W;
    const wz = (z: number) => (om.y + z * unit) * W;
    const local = (c: number[]): Pt => {
      const m = maplibregl.MercatorCoordinate.fromLngLat([c[0], c[1]], 0);
      return [(m.x - om.x) / unit, (m.y - om.y) / unit];
    };
    const near = ([x, z]: Pt, extra = 0) => x * x + z * z < (RADIUS + extra) ** 2;
    const q = (layer: string, reach = BUILDING_RADIUS) => sourceFeatures(this.map, layer).filter((f) => featureNear(f, o, reach));
    // Hasard stable attaché au monde (et non au joueur) : un objet reste identique d'une reconstruction à l'autre.
    const wr = (x: number, z: number, k: number) => rand((Math.round(wx(x)) % 100003) * 0.731 + (Math.round(wz(z)) % 100019) * 1.917 + k * 13.1);

    let work = 0;
    this.ground.begin(om.x*W,om.y*W,unit*W);
    yield;
    if(!this.origin || distanceMeters(o,this.origin)>1)this.groundTiles.clear();
    for(const [layer,color] of [['landuse','#c6c2a8'],['park','#91ac6d'],['water','#5594a4']] as const){
      for(const f of this.groundLayer(layer,om)){
        if(!featureNear(f,o,RADIUS))continue;
        if (++work % 8 === 0) yield;
        const g=f.geometry;
        const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
        for(const poly of polys)this.ground.terrain((poly as number[][][]).map(r=>r.map(local)),color);
      }
      yield;
    }
    const streets=this.groundLayer('transportation',om).filter(f=>featureNear(f,o,RADIUS+60));
    for(const f of streets){
      const g=f.geometry;
      const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
      const props=f.properties;
      if((props?.class==='path'||props?.class==='track') && props.brunnel!=='tunnel'){
        const width=props.subclass==='pedestrian'?9:props.subclass==='cycleway'?3:2.2;
        const lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
        for(const line of lines)this.ground.path(line.map(local),width);
      }
      for(const poly of polys) this.ground.plaza((poly as number[][][]).map(r=>r.map(local)));
    }

    const taken = new Set<string>();
    const free = (x: number, z: number, cell: number, tag = '') => {
      const k = `${tag}${cell}:${Math.round(wx(x) / cell)},${Math.round(wz(z) / cell)}`;
      if (taken.has(k)) return false;
      taken.add(k);
      return true;
    };
    type Item = { m: THREE.Matrix4; c?: THREE.Color };
    const festive=this.season.snow.value>0;
    const out = { fir:[] as Item[],garland:[] as Item[], seats: [] as Item[], tree: [] as Item[], pine: [] as Item[], poplar: [] as Item[], bush: [] as Item[], lamp: [] as Item[], stripe: [] as Item[], prop: [] as Item[] };
    const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const put = (list: Item[], x: number, y: number, z: number, angle: number, sx: number, sy = sx, sz = sx, c?: THREE.Color) => {
      list.push({ m: new THREE.Matrix4().compose(pos.set(x, y, z), quat.setFromAxisAngle(up, angle), scl.set(sx, sy, sz)), c });
    };
    const pick = <T,>(arr: T[], r: number) => arr[Math.floor(r * arr.length) % arr.length];

    // --- Immeubles : découpés à leur tuile (plus de doublons qui scintillent), dessinés en 3D ---
    const buildings = new RingGrid();
    const footprints: Footprint[] = [];
    const seenB = new Map<string, Footprint>();
    // Même identité pour les différentes découpes d'un bâtiment OSM.
    const buildingSeed=(id:string)=>{
      let hash=17;
      for(let i=0;i<id.length;i++)hash=(Math.imul(hash,31)+id.charCodeAt(i))>>>0;
      return hash%99991;
    };
    // Ce que la carte dit autour des immeubles : zones (habitat, commerce, industrie), commerces et lieux de culte.
    // Seules les tuiles détaillées comptent : un immeuble garde le même style d'une reconstruction à l'autre.
    const detailed = (layer: string) => q(layer).filter((f) => {
      const tile = f.tile;
      return !tile || !Number.isFinite(tile.z) || tile.z >= 14;
    });
    const zones: Array<{ ring: Ring; cls: string }> = [];
    for (const f of detailed('landuse')) {
      const cls = String(f.properties?.class ?? '');
      if (!cls) continue;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const outer = (poly as number[][][])[0];
        if (outer && outer.length >= 3) zones.push({ ring: ringOf(outer.map(local)), cls });
      }
    }
    const spots: Array<{ x: number; z: number; worship: boolean }> = [];
    for (const f of detailed('poi')) {
      if (f.geometry.type !== 'Point') continue;
      const cls = String(f.properties?.class ?? '');
      const worship = cls === 'place_of_worship';
      if (!worship && !SHOP_POI.has(cls)) continue;
      const [x, z] = local(f.geometry.coordinates as number[]);
      spots.push({ x, z, worship });
    }
    const hintFor = (r: Ring): BuildingHint => {
      const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2;
      const cell = (size: number, k: number) => (Math.floor(wx(cx) / size) % 100003) * 0.731 + (Math.floor(wz(cz) / size) % 100019) * 1.917 + k;
      const hint: BuildingHint = { district: cell(220, 3.1), block: cell(80, 7.7) };
      for (const zone of zones) if (inRing(zone.ring, cx, cz)) { hint.landuse = zone.cls; break; }
      for (const s of spots) {
        // Un commerce est souvent placé sur la façade, juste au bord du contour.
        if (s.x < r.minX - 3 || s.x > r.maxX + 3 || s.z < r.minZ - 3 || s.z > r.maxZ + 3) continue;
        if (!inRing(r, s.x, s.z) && !inRing(r, s.x + 2, s.z) && !inRing(r, s.x - 2, s.z) && !inRing(r, s.x, s.z + 2) && !inRing(r, s.x, s.z - 2)) continue;
        if (s.worship) hint.worship = true;
        else hint.shop = true;
      }
      return hint;
    };
    for (const f of q('building')) {
      if (++work % 10 === 0) yield;
      // Contour d'un immeuble décrit aussi par ses « parties » : on ne dessine que les parties (sinon deux murs au même endroit scintillent).
      if (f.properties?.hide_3d) continue;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      const height = Math.max(3, Number(f.properties?.render_height ?? 10));
      const base = Math.min(height - 1, Number(f.properties?.render_min_height ?? 0));
      for (const poly of polys) {
        const outer0 = poly[0] as number[][];
        let cx = 0, cy = 0;
        for (const c of outer0) { cx += c[0]; cy += c[1]; }
        const tb = tileBounds(cx / outer0.length, cy / outer0.length);
        const outerLL = clipRing(outer0, tb);
        if (outerLL.length < 3) continue;
        const pts = outerLL.map(local);
        if (!pts.some((p: Pt) => near(p, BUILDING_RADIUS - RADIUS))) continue;
        const r = ringOf(pts);
        // Même emprise et même base = même volume (doublon de tuile ou partie superposée) : on garde le plus haut, une seule fois.
        const key = `${Math.round(wx(r.minX) * 2)},${Math.round(wz(r.minZ) * 2)},${Math.round(wx(r.maxX) * 2)},${Math.round(wz(r.maxZ) * 2)},${Math.round(base)}`;
        const prev = seenB.get(key);
        if (prev) {
          prev.height = Math.max(prev.height, height);
          continue;
        }
        const holes = (poly.slice(1) as number[][][]).map((h) => clipRing(h, tb)).filter((h) => h.length >= 3).map((h) => h.map(local));
        const seed=buildingSeed(f.id!=null && f.id!==0 ? 'osm:'+f.id : key);
        if (pts.some((p: Pt) => near(p, 80))) buildings.add(r);
        const hint = hintFor(r);
        const colour = f.properties?.colour;
        if (typeof colour === 'string') hint.colour = colour;
        const fp: Footprint = { outer: pts, holes, height, base, seed, hint };
        seenB.set(key, fp);
        footprints.push(fp);
        // Objets sur le toit (climatisation, cheminées) pour les immeubles assez grands.
        const area = (r.maxX - r.minX) * (r.maxZ - r.minZ);
        if (area > 60 && near([r.minX, r.minZ], 100) && !hasPitchedRoof(fp)) {
          const nProps = Math.min(4, Math.floor(area / 120) + 1);
          for (let i = 0; i < nProps; i++) {
            const px = r.minX + (r.maxX - r.minX) * (0.2 + 0.6 * rand(seed + i * 3));
            const pz = r.minZ + (r.maxZ - r.minZ) * (0.2 + 0.6 * rand(seed + i * 3 + 1));
            if (!inRing(r, px, pz)) continue;
            const kind = rand(seed + i * 5);
            const c = pick(ROOF_PROPS, rand(seed + i * 7));
            if (kind < 0.55) put(out.prop, px, height, pz, rand(seed + i) * 3, 1.6, 0.9, 1.1, c); // climatisation
            else if (kind < 0.85) put(out.prop, px, height, pz, 0, 0.6, 1.8, 0.6, c); // cheminée
            else put(out.prop, px, height, pz, rand(seed + i) * 3, 3, 2.6, 3, c); // édicule d'ascenseur
          }
        }
      }
    }
    // Pour vérifier la stabilité depuis la console : centre « monde » et graine de chaque immeuble.
    this.lastBuildings = footprints.map((f) => {
      const r = ringOf(f.outer);
      return { x: Math.round(wx((r.minX + r.maxX) / 2)), z: Math.round(wz((r.minZ + r.maxZ) / 2)), seed: f.seed };
    });
    for(const f of footprints){
      if (++work % 50 === 0) yield;
      if(f.base<.5)this.ground.castWall(f.outer,f.height);
    }
    yield;
    const geo: THREE.BufferGeometry = yield* buildingGeometrySteps(footprints);

    // --- Rues : arbres d'alignement, lampadaires, voitures garées, marquages ---
    const roads = streets.filter((f) => HALF_ROAD[f.properties?.class as string] !== undefined && f.properties?.brunnel !== 'tunnel');
    // Carrefours : extrémités de lignes partagées par au moins 3 tronçons.
    const candidates:Car[]=[];
    const space = new StreetSpace();
    const ends = new Map<string, number>();
    const endKey = (p: Pt) => `${Math.round(wx(p[0]))},${Math.round(wz(p[1]))}`;
    const linesOf = (f: (typeof roads)[number]) =>
      (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) as number[][][];
    for (const f of roads)
      for (const line of linesOf(f)) {
        if (line.length < 2) continue;
        space.add(line.map(local),HALF_ROAD[f.properties?.class as string]);
        for (const p of [local(line[0]), local(line[line.length - 1])]) ends.set(endKey(p), (ends.get(endKey(p)) ?? 0) + 1);
      }

    for (const f of roads) {
      if (++work % 3 === 0) yield;
      const cls = f.properties?.class as string;
      const half = HALF_ROAD[cls];
      const avenue = AVENUES.has(cls);
      const major = MAJOR.has(cls);
      for (const line of linesOf(f)) {
        const pts = line.map(local);
        if (pts.length < 2) continue;
        this.ground.road(pts,half);
        let total = 0;
        const cum = [0];
        for (let i = 1; i < pts.length; i++) cum.push((total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])));
        // Point et direction à une distance donnée le long de la ligne.
        const at = (d: number) => {
          let i = 1;
          while (i < pts.length - 1 && cum[i] < d) i++;
          const [ax, az] = pts[i - 1], [bx, bz] = pts[i];
          const len = cum[i] - cum[i - 1] || 1;
          const k = (d - cum[i - 1]) / len;
          return { x: ax + (bx - ax) * k, z: az + (bz - az) * k, dx: (bx - ax) / len, dz: (bz - az) / len };
        };
        const startJ = (ends.get(endKey(pts[0])) ?? 0) >= 3;
        const endJ = (ends.get(endKey(pts[pts.length - 1])) ?? 0) >= 3;
        // Passages piétons près des carrefours.
        if (cls !== 'service' && total > 16) {
          for (const [isJ, d0] of [[startJ, 7], [endJ, total - 7]] as Array<[boolean, number]>) {
            if (!isJ) continue;
            const p = at(d0);
            if (!near([p.x, p.z]) || !free(p.x, p.z, 6, 'zebra')) continue;
            const ang = Math.atan2(p.dx, p.dz);
            const nx = -p.dz, nz = p.dx;
            for (let w = -half + 0.5; w <= half - 0.5; w += 1.1) put(out.stripe, p.x + nx * w, 0, p.z + nz * w, ang, 0.55, 1, 3);
          }
        }
        // Pointillés centraux (3 m tous les 8 m), hors carrefours.
        if (major)
          for (let d = 10; d < total - 10; d += 8) {
            const p = at(d);
            if (near([p.x, p.z]) && free(p.x, p.z, 3, 'dash')) put(out.stripe, p.x, 0, p.z, Math.atan2(p.dx, p.dz), 0.22, 1, 3);
          }
        // Mobilier le long des trottoirs.
        if(avenue && cls!=='trunk' && !f.properties?.brunnel &&
           !f.properties?.ramp && !f.properties?.roundabout){
          const way=String(f.properties?.oneway??'');
          bays(candidates,total,half,at,wr,
            (x,z,r)=>buildings.hits(x,z,r),(x,z,r)=>space.hits(x,z,r),
            way==='-1'?-1:way==='1'||way==='yes'?1:0);
        }
        let lastLamp:Pt|undefined;
        const step = avenue ? 13 : 24;
        for (let d = step / 2, i = 0; d < total; d += step, i++) {
          const p = at(d);
          if (!near([p.x, p.z])) continue;
          const nx = -p.dz, nz = p.dx;
          for (const side of [1, -1]) {
            const lampHere = cls !== 'service' && (avenue ? (i + (side > 0 ? 0 : 1)) % 2 === 0 : side === 1 && i % 1 === 0);
            const off = half + (lampHere ? 0.6 : 1.8);
            const x = p.x + nx * off * side, z = p.z + nz * off * side;
            if (buildings.hits(x, z, 0.8) || space.hits(x,z,.24)) continue;
            if (lampHere) {
              if (free(x, z, 8, 'lamp')) {
                if(festive && out.lamp.length<MAX_LAMPS && x*x+z*z<210*210){
                  if(lastLamp){
                    const [a,b]=lastLamp,dx=x-a,dz=z-b;
                    const length=Math.hypot(dx,dz);
                    let clear=length>=7 && length<=29;
                    for(let j=1;clear && j<length;j++)
                      clear=!buildings.hits(a+dx*j/length,b+dz*j/length,.28);
                    if(clear)put(out.garland,(a+x)/2,0,(b+z)/2,Math.atan2(-dz,dx),length,1,1);
                  }
                  lastLamp=[x,z];
                }
                put(out.lamp, x, 0, z, Math.atan2(-nx * side, -nz * side), 1);
              }
            } else if (avenue && free(x, z, 6, 'tree')) {
              const r = wr(x, z, 1);
              const sc = 0.85 + wr(x, z, 2) * 0.35;
              if (r < 0.8) put(out.tree, x, 0, z, wr(x, z, 3) * 6.28, sc, sc, sc, pick(LEAVES, wr(x, z, 4)));
              else put(out.poplar, x, 0, z, 0, sc, sc, sc, pick(LEAVES, wr(x, z, 4)));
            }
          }
        }
      }
    }

    // --- Parcs : bosquets variés et buissons, en grille irrégulière attachée au monde ---
    for (const f of q('park', RADIUS)) {
      yield;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const poly of polys) {
        const ring = ringOf((poly[0] as number[][]).map(local));
        const holes = (poly.slice(1) as number[][][]).map((h) => ringOf(h.map(local)));
        // Grille de semis en mètres « monde » (≈ 9 m sur place à Paris).
        const g = 13;
        const toLocalX = (X: number) => (X / W - om.x) / unit;
        const toLocalZ = (Z: number) => (Z / W - om.y) / unit;
        const minX = wx(Math.max(ring.minX, -RADIUS)), maxX = wx(Math.min(ring.maxX, RADIUS));
        const minZ = wz(Math.max(ring.minZ, -RADIUS)), maxZ = wz(Math.min(ring.maxZ, RADIUS));
        for (let gx = Math.floor(minX / g); gx * g <= maxX; gx++)
          for (let gz = Math.floor(minZ / g); gz * g <= maxZ; gz++) {
            const seed = (gx % 100003) * 131 + (gz % 100019) * 71;
            const r0 = rand(seed);
            if (r0 < 0.22) continue; // clairières
            const x = toLocalX((gx + 0.5 + (rand(seed + 1) - 0.5) * 0.75) * g);
            const z = toLocalZ((gz + 0.5 + (rand(seed + 2) - 0.5) * 0.75) * g);
            if (!near([x, z]) || !inRing(ring, x, z) || holes.some((h) => inRing(h, x, z)) || buildings.hits(x, z, 1.5)) continue;
            if (!free(x, z, 5, 'park')) continue;
            const sc = 0.75 + rand(seed + 4) * 0.6;
            const a = rand(seed + 3) * 6.28;
            if(festive && r0>=.42 && r0<.62 && x*x+z*z<180*180 &&
               out.fir.length<26 && !space.hits(x,z,2.4) && !buildings.hits(x,z,2.4) &&
               free(x,z,50,'fir'))put(out.fir,x,0,z,a,Math.min(1.14,sc));
            else if (r0 < 0.42) put(out.bush, x, 0, z, a, sc, sc, sc, pick(BUSHES, rand(seed + 5)));
            else if (r0 < 0.62) put(out.pine, x, 0, z, a, sc, sc, sc, pick(PINES, rand(seed + 5)));
            else if (r0 < 0.7) put(out.poplar, x, 0, z, a, sc, sc, sc, pick(LEAVES, rand(seed + 5)));
            else put(out.tree, x, 0, z, a, sc, sc, sc, pick(LEAVES, rand(seed + 5)));
          }
      }
    }

    // Sur les grandes places, réserver une bande libre au centre et le long des axes.
    const seats:Seat[]=[];
    const gap=30;
    for(const f of streets){
      if (++work % 5 === 0) yield;
      const shape=f.geometry;
      const polys=shape.type==='Polygon'?[shape.coordinates]:shape.type==='MultiPolygon'?shape.coordinates:[];
      for(const poly of polys){
        const rings=(poly as number[][][]).map(r=>ringOf(r.map(local)));
        const outer=rings[0];
        if(!outer || Math.min(outer.maxX-outer.minX,outer.maxZ-outer.minZ)<14)continue;
        const valid=(x:number,z:number)=>inRing(outer,x,z) && !rings.slice(1).some(r=>inRing(r,x,z))
          && !buildings.hits(x,z,1.4) && !space.hits(x,z,3);
        const maxX=wx(Math.min(outer.maxX,220)),maxZ=wz(Math.min(outer.maxZ,220));
        for(let gx=Math.ceil(wx(Math.max(outer.minX,-220))/gap);gx*gap<=maxX;gx++)
          for(let gz=Math.ceil(wz(Math.max(outer.minZ,-220))/gap);gz*gap<=maxZ;gz++){
            const x=(gx*gap/W-om.x)/unit,z=(gz*gap/W-om.y)/unit;
            if(seats.length>=100 || !valid(x,z) || wr(x,z,8)<.36)continue;
            const angle=wr(x,z,2)<.5 ? Math.PI/2 : 0;
            const c=Math.cos(angle),t=Math.sin(angle);
            if(!valid(x-3*c,z+3*t)||!valid(x+3*c,z-3*t))continue;
            if(seats.some(p=>Math.hypot(p.x-x,p.z-z)<9))continue;
            if(out.lamp.some(p=>Math.hypot(p.m.elements[12]-x,p.m.elements[14]-z)<3))continue;
            seats.push({x,z,angle});
            put(out.seats,x,0,z,angle,1,1.52,1.25);
            const tx=x-t*2.35,tz=z-c*2.35;
            if(valid(tx,tz) && free(tx,tz,7,'tree')){
              const size=.72+.19*wr(x,z,3);
              if(festive && out.fir.length<this.firs.max && x*x+z*z<180*180 &&
                 !buildings.hits(tx,tz,2) && free(tx,tz,45,'squareFir')){
                put(out.fir,tx,0,tz,angle,.95);
              }else put(out.tree,tx,0,tz,wr(x,z,5)*6.28,size,size,size,pick(LEAVES,wr(x,z,7)));
            }
          }
      }
    }
    // When the district exceeds the budget, retain the nearest streets first.
    if(out.garland.length>this.garlands.max){
      const dist=(i:Item)=>i.m.elements[12]**2+i.m.elements[14]**2;
      out.garland.sort((a,b)=>dist(a)-dist(b));
    }
    const gifts=out.fir.map(({m})=>({x:m.elements[12],z:m.elements[14],radius:1.43*m.elements[5]}));
    const cars=selectCars(candidates);
    const obstacles=carPosts(cars);
    for(const c of obstacles)this.ground.shade(c.x,c.z,1.18);
    const posts=postIndex([...out.tree,...out.pine,...out.poplar,...out.lamp].map(item=>{
      const e=item.m.elements;
      return {x:e[12],z:e[14],radius:.46+.25*e[5]};
    }).concat(gifts,obstacles));
    for(const tree of [...out.fir,...out.tree,...out.pine,...out.poplar]){
      const e=tree.m.elements;
      this.ground.shade(e[12],e[14],e[5]*3.1);
    }
    for(const lamp of out.lamp){
      const e=lamp.m.elements;
      this.ground.lampShadow(e[12],e[14],e[5],e[8],e[10]);
    }
    for(const seat of seats)this.ground.shade(seat.x,seat.z,1.65);
    // Les données de transport déjà visibles survivent aux changements de cadrage.
    const coverage:number[]=[];
    for(const key of this.groundTiles.keys()){
      const [layer,z,x,y]=key.split('/');
      if(layer!=='transportation')continue;
      const span=1/2**Number(z);
      coverage.push((Number(x)*span-om.x)/unit,(Number(y)*span-om.y)/unit,span/unit,span/unit);
    }
    const covered=coverage.length>0;
    yield;
    this.ground.finish(covered?coverage:null);
    yield;
    // Copie de l'atlas préparée par le navigateur pendant que le jeu continue.
    let atlas:ImageBitmap|HTMLCanvasElement|undefined;
    this.ground.snapshot().then(image=>{atlas=image;});
    while(!atlas)yield 'wait';

    // --- Tout change d'un coup : objets, immeubles, sol et repère ---
    this.parking.set(cars);
    this.firs.set(out.fir);
    this.garlands.set(out.garland);
    this.decorated=festive;
    setStreetSpace(this.map,{x:om.x,y:om.y,unit,seats,posts});
    this.seats.set(out.seats);
    this.ground.mesh.visible=streets.length>0;
    this.ground.apply(atlas);
    this.buildingMesh.geometry.dispose();
    this.buildingMesh.geometry = geo;
    this.trees.set(out.tree);
    this.pines.set(out.pine);
    this.poplars.set(out.poplar);
    this.bushes.set(out.bush);
    this.lamps.set(out.lamp);
    this.stripes.set(out.stripe);
    this.roofProps.set(out.prop);
    this.origin = o;
    this.originX=om.x;
    this.originY=om.y;
    this.unitScale=unit;
    if(this.district)this.stores.place(this.district,om.x,om.y,unit);
    this.worldMatrix.makeTranslation(om.x,om.y,om.z)
      .scale(new THREE.Vector3(unit,-unit,unit))
      .multiply(new THREE.Matrix4().makeRotationX(Math.PI/2));
  }

  /** Fait avancer la reconstruction en cours pendant quelques millisecondes au plus. */
  private step(budgetMs: number): void {
    if (!this.job) return;
    const end = performance.now() + budgetMs;
    do {
      const r = this.job.next();
      if (r.done) { this.job = null; return; }
      if (r.value === 'wait') return;
    } while (performance.now() < end);
  }

  render(_gl: WebGLRenderingContext | WebGL2RenderingContext, options: maplibregl.CustomRenderMethodInput): void {
    const now = performance.now();
    this.season.refresh(now,this.center.lat,this.center.lng,this.map.getCanvas());
    if(this.decorated!==(this.season.snow.value>0))this.dirty=true;
    const store = tileStore();
    const ready = store?.active ? store.covers(this.anchor) : this.map.isSourceLoaded('osm');
    if (this.dirty && now - this.lastBuild > 1500 && (!this.origin || ready || now - this.lastBuild > 4500)) {
      this.dirty = false;
      this.lastBuild = now;
      if (!this.job) this.job = this.rebuild();
      else this.dirty = true; // une construction est déjà en route : on refera la suivante après
    }
    // Répartir la construction du quartier sur plusieurs images.
    this.step(this.origin ? 2.5 : 10);
    if (!this.origin) return;
    this.camera.projectionMatrix.fromArray(options.defaultProjectionData.mainMatrix as unknown as number[])
      .multiply(this.worldMatrix);

    const pos = maplibregl.MercatorCoordinate.fromLngLat([this.center.lng,this.center.lat],0);
    const px=(pos.x-this.originX)/this.unitScale, pz=(pos.y-this.originY)/this.unitScale;
    this.season.update(now,px,pz,this.map.getZoom());
    const angle=this.bearing*Math.PI/180;
    const fx=Math.sin(angle), fz=-Math.cos(angle);
    const pitch=this.map.getPitch();
    const screen=this.projectedHead.set(px,1.65,pz).applyMatrix4(this.camera.projectionMatrix);
    const w=_gl.drawingBufferWidth, h=_gl.drawingBufferHeight;
    buildingView.uPlayer.value.set(px,pz);
    buildingView.uForward.value.set(fx,fz);
    buildingView.uHolePx.value.set((screen.x+1)*w*.5,(screen.y+1)*h*.5);
    // Au dézoom, ne pas effacer un quartier entier autour du personnage.
    const zoomFactor = Math.min(1, 2 ** (this.map.getZoom() - 20.25));
    buildingView.uHoleR.value=Math.min(w*.53,h*.36)*Math.min(1,Math.max(0,(pitch-23)/20))*zoomFactor;
    const reach=pitch<30 ? 0 : Math.min(34, 9*Math.tan(pitch*Math.PI/180));
    for (const k of [this.trees,this.pines,this.poplars,this.firs]) k.clearView(px,pz,fx,fz,reach);
    this.shadows.follow(px, pz);
    this.renderer.resetState();
    this.renderer.render(this.scene, this.camera);
  }
}
