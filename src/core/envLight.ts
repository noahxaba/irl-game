import * as THREE from 'three';

/**
 * Lumière d'ambiance « coucher de soleil » pour les matériaux réalistes (reflets de la peau, des cheveux,
 * du cuir, des tissus) : un ciel dégradé violet → rose → pêche avec un soleil orangé bas sur l'horizon,
 * transformé une fois en carte d'environnement (PMREM). Rien à télécharger.
 */
const cache = new WeakMap<THREE.WebGLRenderer, THREE.Texture>();

export function sunsetEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  let tex = cache.get(renderer);
  if (tex) return tex;
  const scene = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(10, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir;
      void main(){
        float h = vDir.y;
        vec3 top = vec3(0.32, 0.24, 0.62);      // violet du zénith
        vec3 mid = vec3(0.95, 0.55, 0.68);      // rose
        vec3 horizon = vec3(1.0, 0.74, 0.52);   // pêche
        vec3 ground = vec3(0.30, 0.25, 0.30);   // rue dans l'ombre
        vec3 c = h > 0.0 ? mix(horizon, mix(mid, top, smoothstep(0.25, 0.8, h)), smoothstep(0.0, 0.25, h))
                         : mix(horizon * 0.6, ground, smoothstep(0.0, -0.3, h));
        // Soleil bas, côté ouest (-x), et son halo.
        vec3 sunDir = normalize(vec3(-0.75, 0.18, 0.4));
        float d = max(dot(normalize(vDir), sunDir), 0.0);
        c += vec3(1.0, 0.62, 0.32) * (pow(d, 400.0) * 18.0 + pow(d, 12.0) * 0.6);
        gl_FragColor = vec4(c, 1.0);
      }`,
    }),
  );
  scene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  tex = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  sky.geometry.dispose();
  (sky.material as THREE.Material).dispose();
  cache.set(renderer, tex);
  return tex;
}
