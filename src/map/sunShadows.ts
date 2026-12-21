import * as THREE from 'three';

/**
 * Vraies ombres portées du soleil (immeubles, arbres, lampadaires) autour du joueur.
 *
 * Le soleil de la saison projette une carte d'ombre qui suit le joueur (carré de RANGE mètres de côté).
 * Le sol de la ville est dessiné par la carte (pas par Three.js) : une plaque transparente « attrape-ombre »
 * posée sur la chaussée assombrit seulement là où l'ombre tombe, dans une teinte violette du soir.
 * La carte d'ombre avance par pas d'un texel dans le repère du soleil : les bords des ombres ne
 * fourmillent pas quand le joueur marche.
 * ?ombres=0 les coupe (comparaison, vieux téléphones).
 */
const RANGE = 260;
const MAP_SIZE = 2048;
/** Direction d'où vient la lumière (soleil bas du soir, à l'ouest) : la même pour la ville et le personnage. */
export const SUN_DIR = new THREE.Vector3(-40, 42, 30).normalize();

export const shadowsWanted = new URLSearchParams(location.search).get('ombres') !== '0';

export class SunShadows {
  readonly catcher: THREE.Mesh<THREE.PlaneGeometry, THREE.ShadowMaterial>;
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private enabled = shadowsWanted;

  constructor(private readonly sun: THREE.DirectionalLight, scene: THREE.Scene) {
    sun.castShadow = this.enabled;
    const s = sun.shadow;
    s.mapSize.set(MAP_SIZE, MAP_SIZE);
    const cam = s.camera as THREE.OrthographicCamera;
    cam.left = cam.bottom = -RANGE / 2;
    cam.right = cam.top = RANGE / 2;
    cam.near = 1;
    cam.far = 900;
    cam.updateProjectionMatrix();
    s.bias = -0.0004;
    s.normalBias = 0.04;
    s.radius = 2.5;
    scene.add(sun.target);
    // Axes du repère du soleil, pour caler la carte d'ombre sur sa grille de texels.
    const fwd = SUN_DIR.clone().negate();
    this.right.crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    this.up.crossVectors(this.right, fwd).normalize();

    const mat = new THREE.ShadowMaterial({ color: 0x2a1640, opacity: 0.42, depthWrite: false });
    // Juste au-dessus de la chaussée, sans se battre avec elle.
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    this.catcher = new THREE.Mesh(new THREE.PlaneGeometry(RANGE, RANGE), mat);
    this.catcher.rotation.x = -Math.PI / 2;
    this.catcher.position.y = 0.04;
    this.catcher.receiveShadow = true;
    this.catcher.renderOrder = 1;
    this.catcher.frustumCulled = false;
    this.catcher.visible = this.enabled;
    scene.add(this.catcher);
  }

  get on(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = on && shadowsWanted;
    this.sun.castShadow = this.enabled;
    this.catcher.visible = this.enabled;
  }

  /** Centre les ombres sur le joueur (x, z en mètres dans le repère du décor). */
  follow(x: number, z: number): void {
    const texel = RANGE / MAP_SIZE;
    const c = new THREE.Vector3(x, 0, z);
    // Coordonnées du centre dans le plan du soleil, arrondies au texel.
    const a = Math.round(c.dot(this.right) / texel) * texel;
    const b = Math.round(c.dot(this.up) / texel) * texel;
    const along = c.dot(SUN_DIR);
    c.copy(this.right).multiplyScalar(a).addScaledVector(this.up, b).addScaledVector(SUN_DIR, along);
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(SUN_DIR, 400);
    this.sun.target.updateMatrixWorld();
    this.catcher.position.set(x, 0.04, z);
  }
}
