import * as THREE from 'three';

/**
 * Immeubles 3D dessinés par le jeu. Tout le détail (fenêtres, balcons, volets, vitrines, stores, contours encrés)
 * est calculé dans le shader en mètres réels : rien ne bouge ni ne change d'aspect au zoom, et le détail
 * s'estompe proprement au loin (pas de fourmillement).
 *
 * Styles de façade :
 *  0 classique (balcons filants, toit mansardé), 1 tour de verre, 2 maison colorée à volets, 3 bureaux à bandeaux.
 */

export type Footprint = {
  outer: Array<[number, number]>;
  holes: Array<Array<[number, number]>>;
  height: number;
  base: number;
  seed: number;
};

const WALLS = ['#e9e3d6','#d7d2c8','#c88469','#d2dbdc','#c7b9a5','#f1e7d2','#dfb5a2','#96b4b5','#e2c7af','#d0aa81','#c8c8bc'];
const GLASS_WALLS = ['#739097','#859eac','#647d91','#91adb1'];
const ROOFS = ['#667787','#707d85','#a36044','#526573','#996652'];
const SLATE = '#505e72';

export type Style = { style: number; floor: number; bay: number; awning: number; wall: THREE.Color; roof: THREE.Color; lit: number };

const rnd = (seed: number, k: number) => {
  const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
};

export function styleFor(b: Footprint): Style {
  const r = (k: number) => rnd(b.seed, k);
  const h = b.height;
  let style: number;
  if (h <= 8) style = r(1) < 0.65 ? 2 : 0;
  else if (h <= 32) style = r(1) < 0.6 ? 0 : r(1) < 0.82 ? 2 : 3;
  else style = r(1) < 0.6 ? 1 : 3;
  const wallHex = style === 1 ? GLASS_WALLS[Math.floor(r(2) * GLASS_WALLS.length)] : WALLS[Math.floor(r(2) * WALLS.length)];
  const wall = new THREE.Color(wallHex).offsetHSL((r(3) - 0.5) * 0.03, (r(4) - 0.5) * 0.08, (r(5) - 0.5) * 0.06);
  const roof = new THREE.Color(style === 0 && h > 11 ? SLATE : ROOFS[Math.floor(r(6) * ROOFS.length)]).offsetHSL(0, 0, (r(7) - 0.5) * 0.06);
  return {
    style,
    floor: style === 1 ? 3.6 : style === 3 ? 3.8 : 2.95 + r(8) * 0.45,
    bay: style === 1 ? 2.2 : style === 3 ? 6 : 3.2 + r(9) * 0.9,
    // Commerces au rez-de-chaussée (-1 = pas de commerce).
    awning: h > 6 && r(10) < (style === 2 ? 0.45 : 0.8) ? Math.floor(r(11) * 4) : -1,
    wall,
    roof,
    lit: 0.18 + r(12) * 0.3,
  };
}

function inRing(p: Array<[number, number]>, x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i];
    const [xj, zj] = p[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const clean = (r: Array<[number, number]>) => {
  const ring = r.slice();
  if (ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]) ring.pop();
  return ring;
};

export function buildingGeometry(list: Footprint[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], a1: number[] = [], a2: number[] = [], a3: number[] = [];
  const fabric=['#ad4536','#26756e','#285075','#c4853a'].map(c=>new THREE.Color(c));
  const edge=new THREE.Color('#f5e1bf');
  const iron=new THREE.Color('#344047');
  // Un pan mitoyen n'est émis qu'une fois pour une même base. Le volume
  // le plus haut gagne, puis la graine géographique départage les ex æquo.
  const walls=new Set<string>();
  const pointKey=(x:number,z:number)=>Math.round(x*100)+','+Math.round(z*100);
  const ordered=list.slice().sort((a,b)=>b.height-a.height || a.seed-b.seed);
  for (const b of ordered) {
    const st = styleFor(b);
    const top = b.height, y0 = b.base;
    // aA : u (m, continu le long de la façade), t (m depuis le coin), longueur du mur, type (0 mur, 1 toit)
    // aB : haut, bas, hauteur d'étage, largeur de travée ; aC : style, store, part de fenêtres allumées, graine
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, u: number, t: number, len: number, kind: number) => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      col.push(c.r, c.g, c.b);
      a1.push(u, t, len, kind);
      a2.push(top, y0, st.floor, st.bay);
      a3.push(st.style, st.awning, st.lit, b.seed % 1000);
    };
    [b.outer, ...b.holes].forEach((ring0, ri) => {
      const ring = clean(ring0);
      if (ring.length < 3) return;
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const a=pointKey(ax,az), end=pointKey(bx,bz);
        const key=y0+':'+(a<end?a+'/'+end:end+'/'+a);
        const duplicate=walls.has(key);
        walls.add(key);
        let nx = (bz - az) / len, nz = -(bx - ax) / len;
        // La normale doit sortir du bâtiment : vers l'extérieur du contour, vers l'intérieur d'une cour.
        const inside = inRing(ring, (ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05);
        if (inside === (ri === 0)) { nx = -nx; nz = -nz; }
        // Travées centrées sur chaque pan de mur.
        const n = Math.max(1, Math.floor(len / st.bay));
        const u0 = u - (len - n * st.bay) / 2;
        if(duplicate){
          u+=Math.ceil(len/st.bay+1)*st.bay;
          continue;
        }
        const c = st.wall;
        v(ax, y0, az, nx, 0, nz, c, u0, 0, len, 0);
        v(bx, y0, bz, nx, 0, nz, c, u0 + len, len, len, 0);
        v(bx, top, bz, nx, 0, nz, c, u0 + len, len, len, 0);
        v(ax, y0, az, nx, 0, nz, c, u0, 0, len, 0);
        v(bx, top, bz, nx, 0, nz, c, u0 + len, len, len, 0);
        v(ax, top, az, nx, 0, nz, c, u0, 0, len, 0);
        // Les saillies utilisent le même matériau et la même découpe de caméra que le mur.
        if(ri===0 && len>3.5 && y0<.1 && Math.hypot((ax+bx)/2,(az+bz)/2)<220){
          const dx=(bx-ax)/len, dz=(bz-az)/len;
          const band=(low:number,high:number,front:number,back:number,color:THREE.Color,kind=2)=>{
            const normalY=front-back;
            const inv=1/Math.hypot(high-low,normalY);
            const push=(d:number,y:number,offset:number)=>{
              v(ax+dx*d+nx*offset,y,az+dz*d+nz*offset,
                nx*(high-low)*inv,normalY*inv,nz*(high-low)*inv,color,d,offset,len,kind);
            };
            push(.14,low,front);push(len-.14,low,front);push(len-.14,high,back);
            push(.14,low,front);push(len-.14,high,back);push(.14,high,back);
          };
          const lip=(y:number,width:number)=>{
            band(y,y+.16,width,width,edge);
            band(y+.16,y+.16,width,0,edge);
            band(y,y,0,width,iron);
          };
          const shopHeight=Math.max(st.floor*1.25,3.6);
          if(st.awning>=0){
            band(shopHeight*.66,shopHeight*.84,1.12,.01,fabric[st.awning],3);
            band(shopHeight*.60,shopHeight*.66,1.12,1.12,fabric[st.awning],3);
            lip(shopHeight-.1,.22);
          }
          if(top>8 && st.style!==1){
            lip(top-.13,.27);
            const balcony=shopHeight+st.floor*1.12;
            if(st.style===0 && top>balcony+3){
              lip(balcony,.79);
              band(balcony+.17,balcony+1.05,.74,.74,iron,4);
              band(balcony+1.05,balcony+1.13,.77,.77,iron);
            }
          }
        }
        u += Math.ceil(len / st.bay + 1) * st.bay;
      }
    });
    // Les coordonnées de toiture partent du coin de l'emprise, jamais du joueur.
    let roofX=Infinity, roofZ=Infinity;
    for(const [x,z] of b.outer){roofX=Math.min(roofX,x);roofZ=Math.min(roofZ,z);}
    const outer = clean(b.outer).map(([x, z]) => new THREE.Vector2(x, z));
    const holes = b.holes.map((h) => clean(h).map(([x, z]) => new THREE.Vector2(x, z))).filter((h) => h.length >= 3);
    if (outer.length < 3) continue;
    const all = [...outer, ...holes.flat()];
    for (const tri of THREE.ShapeUtils.triangulateShape(outer, holes))
      for (const i of tri) v(all[i].x, top, all[i].y, 0, 1, 0, st.roof, all[i].x-roofX, all[i].y-roofZ, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(a1, 4));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(a2, 4));
  g.setAttribute('aC', new THREE.Float32BufferAttribute(a3, 4));
  return g;
}

/**
 * Trou de visibilité autour du joueur : les surfaces situées entre la caméra et lui, près de lui à l'écran,
 * sont effacées en douceur (bord tramé). Rien ne bouge tant qu'aucun immeuble ne le cache.
 */
export const buildingView = {
  uNight:{value:0}, uSnow:{value:0},
  uPlayer: { value: new THREE.Vector2() },
  uForward: { value: new THREE.Vector2(0, -1) },
  uHolePx: { value: new THREE.Vector2(-9999, -9999) },
  uHoleR: { value: 0 },
};

const FRAG_HEAD = /* glsl */ `
varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; varying vec3 vPos;
uniform float uNight,uSnow;
uniform vec2 uPlayer; uniform vec2 uForward; uniform vec2 uHolePx; uniform float uHoleR;
vec3 winGlow = vec3(0.0);
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// Masque de rectangle anti-crénelé (bords adoucis d'un pixel).
float box(vec2 f, vec2 lo, vec2 hi, vec2 w) {
  vec2 a = smoothstep(lo - w, lo + w, f) * (1.0 - smoothstep(hi - w, hi + w, f));
  return a.x * a.y;
}
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  int i = int(q.x + q.y * 4.0);
  float m[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return m[i] / 16.0;
}
const vec3 INK = vec3(.034,.051,.068);
// 1 quand un motif répété est assez grand à l'écran pour être net, 0 quand il deviendrait plus fin qu'un pixel (il crénelerait).
float aa(float coord) { return 1.0 - smoothstep(0.2, 0.45, fwidth(coord)); }
vec3 awningColor(float i) {
  if (i < 0.5) return vec3(0.94, 0.38, 0.5);
  if (i < 1.5) return vec3(1.0, 0.62, 0.35);
  if (i < 2.5) return vec3(0.55, 0.42, 0.85);
  return vec3(1.0, 0.83, 0.42);
}
`;

const FRAG_BODY = /* glsl */ `
// Percée progressive uniquement du côté caméra, jusqu'au pied du joueur.
if (uHoleR > 0.0 && dot(vPos.xz - uPlayer, uForward) < 0.05) {
  vec2 delta = (gl_FragCoord.xy - uHolePx) / uHoleR;
  float fade = 1.0 - smoothstep(0.78, 1.12, length(delta * vec2(1.0,0.82)));
  if (fade > bayer4(gl_FragCoord.xy)) discard;
}
if (vA.w < 0.5) {
  float u = vA.x, t = vA.y, len = vA.z;
  float top = vB.x, base = vB.y, fh = vB.z, bay = vB.w;
  float style = vC.x, awn = vC.y, litRate = vC.z, seed = vC.w;
  float y = vPos.y;
  vec3 wall = diffuseColor.rgb;
  vec3 col = wall;
  float gh = awn >= 0.0 ? max(fh * 1.25, 3.6) : fh; // rez-de-chaussée plus haut s'il y a des commerces
  bool groundZone = y - base < gh && base < 0.5;
  float fy = groundZone ? (y - base) / gh : (y - base - gh) / fh;
  vec2 cell = vec2(u / bay, fy);
  vec2 f = fract(cell);
  vec2 id = floor(cell);
  // Dérivées continues même à la séparation entre commerces et étages.
  vec2 w = max(vec2(.0001),vec2(fwidth(u)/bay,fwidth(y)/(groundZone ? gh : fh))*.75);
  // Au loin, le détail se fond dans une teinte moyenne au lieu de fourmiller.
  float detail = 1.0 - smoothstep(0.07, 0.2, max(w.x, w.y));
  bool mansard = style < 0.5 && top - base > 11.0 && y > top - fh * 0.95;
  float hi = hash12(id + floor(seed + .5) * 1.37);
  float lightLevel=1.-smoothstep(litRate*(.32+uNight*1.03),litRate*(.32+uNight*1.03)+.055,hi);
  bool lit = lightLevel > .001;
  vec3 glassDark = mix(vec3(.022,.058,.094), vec3(.24,.45,.60), clamp((y - base) / max(top - base, 1.0), 0.0, 1.0));
  // Variations stables par baie, ciel plus clair vers le haut du vitrage.
  glassDark *= .78 + .32 * hi;
  glassDark += vec3(.065,.098,.13) * smoothstep(.28,.83,f.y) * detail;
  vec3 litCol = mix(vec3(1.0, 0.8, 0.5), vec3(1.0, 0.92, 0.72), fract(hi * 13.0));
  litCol=mix(glassDark,litCol*mix(vec3(1.),vec3(1.,.72,.41),uNight),lightLevel);
  vec3 avg = mix(wall, glassDark, 0.35);

  if (groundZone && awn >= 0.0) {
    // --- Commerces : vitrine éclairée, store rayé, socle sombre ---
    float shop = box(f, vec2(0.07, 0.06), vec2(0.93, 0.6), w);
    float door = step(0.82, fract(hi * 7.0));
    // Vitrages en retrait, montants, reflets obliques et éclairage intérieur.
    vec3 shopCol = mix(vec3(.014,.028,.042),vec3(.18,.32,.41),f.y);
    float sheen=1.0-smoothstep(.04,.16,abs(f.x-.23-f.y*.52));
    shopCol += vec3(.16,.19,.19)*sheen*detail;
    shopCol=mix(shopCol,litCol*.78,step(.55,hi)*(1.0-door)*.65);
    float mull=1.0-smoothstep(.012,.024+w.x,abs(f.x-.5));
    shopCol*=1.0-.82*mull*detail;
    col = mix(wall * 0.82, shopCol, shop);
    winGlow += shopCol * 0.15 * shop * (1.0 - door);
    winGlow += shop * uNight * vec3(1.,.49,.16) * (.19+.42*hi) * (1.-.91*mull) * (.42+f.y) * (1.-.72*door);
    float awnMask = smoothstep(0.6 - w.y, 0.6 + w.y, f.y) * (1.0 - smoothstep(0.8 - w.y, 0.8 + w.y, f.y));
    float stripes = mix(0.5, smoothstep(0.42, 0.58, fract(u * 0.9)), aa(u * 0.9));
    vec3 aw = mix(awningColor(awn), vec3(1.0, 0.95, 0.9), stripes * 0.85);
    col = mix(col, aw, awnMask);
    // Enseigne au-dessus du store.
    col = mix(col, mix(wall, INK, 0.45), box(f, vec2(0.2, 0.84), vec2(0.8, 0.95), w) * 0.6);
  } else if (mansard) {
    // --- Toit mansardé en zinc avec lucarnes ---
    col = vec3(0.29, 0.36, 0.41);
    col *= 0.96 + 0.04 * mix(0.5, smoothstep(0.4, 0.6, fract(u * 1.2)), aa(u * 1.2));
    float dormer = box(f, vec2(0.33, 0.2), vec2(0.67, 0.75), w);
    col = mix(col, lit ? litCol : glassDark, dormer);
    winGlow += lit ? litCol * 0.5 * dormer : vec3(0.0);
  } else if (style < 0.5) {
    // --- Classique : hautes fenêtres, balcons filants aux 2e et 5e étages, bandeaux ---
    float win = box(f, vec2(0.3, 0.2), vec2(0.7, 0.86), w);
    float frame = box(f, vec2(0.26, 0.16), vec2(0.74, 0.9), w);
    col = mix(col, wall * 0.84, frame);
    vec3 glass = lit ? litCol : glassDark;
    float crossbar=min(abs(f.x-.5),abs(f.y-.64));
    glass *= .52 + .48*smoothstep(.009,.021+max(w.x,w.y),crossbar);
    glass *= .68 + .32*smoothstep(.0,.13,min(f.x-.3,.86-f.y));
    float refl = (1.0 - smoothstep(0.04, 0.12, abs(f.x - 0.3 - (1.0 - f.y) * 0.5))) * (lit ? 0.0 : 0.3) * detail;
    col = mix(col, mix(glass, vec3(.62,.83,.97), refl*.55), win);
    winGlow += lit ? litCol * 0.55 * win : vec3(0.0);
    float balcony = (abs(id.y - 1.0) < 0.5 || abs(id.y - 4.0) < 0.5) ? 1.0 : 0.0;
    float rail = box(f, vec2(-0.1, 0.18), vec2(1.1, 0.34), w) * balcony;
    float bars = mix(0.8, 0.6 + 0.4 * smoothstep(0.35, 0.65, fract(u * 5.0)), aa(u * 5.0));
    col = mix(col, mix(INK, wall, 0.25) * bars, rail * 0.85);
    col = mix(col, wall * 0.78, box(f, vec2(-0.1, -0.02), vec2(1.1, 0.05), w)); // bandeau
    if (groundZone) col *= 0.965 + 0.035 * mix(0.0, smoothstep(0.4, 0.6, fract(y / 0.55)) * 2.0 - 1.0, aa(y / 0.55)); // pierre de taille
  } else if (style < 1.5) {
    // --- Tour de verre : mur-rideau, reflets du ciel ---
    float win = box(f, vec2(0.04, 0.08), vec2(0.96, 0.96), w);
    float sky = clamp((y - base) / max(top - base, 1.0), 0.0, 1.0);
    vec3 glass = mix(vec3(0.22, 0.35, 0.44), vec3(0.84, 0.89, 0.93), sky * 0.8);
    float band = smoothstep(0.0, 0.06, abs(fract((u + y * 0.7) * 0.035) - 0.5) - 0.38);
    glass = mix(glass, vec3(1.0, 0.82, 0.86), band * 0.5);
    if (lit) glass = mix(glass, litCol, 0.6);
    col = mix(wall * 0.7, glass, win);
    winGlow += lit ? litCol * 0.3 * win : vec3(0.0);
  } else if (style < 2.5) {
    // --- Maison colorée : petites fenêtres à volets ---
    float win = box(f, vec2(0.35, 0.24), vec2(0.65, 0.8), w);
    float shutters = box(f, vec2(0.22, 0.24), vec2(0.35, 0.8), w) + box(f, vec2(0.65, 0.24), vec2(0.78, 0.8), w);
    vec3 shutterCol = mix(vec3(.046,.16,.17), vec3(.36,.14,.08), step(0.5, fract(seed * 0.173)));
    shutterCol *= 0.94 + 0.06 * mix(0.0, smoothstep(0.35, 0.65, fract(y * 7.0)) * 2.0 - 1.0, aa(y * 7.0));
    col = mix(col, shutterCol, shutters);
    // Recessed sash, reflected sky, plaster reveal and projecting sill.
    float reveal = box(f,vec2(.325,.206),vec2(.675,.83),w);
    float sill = box(f,vec2(.30,.18),vec2(.70,.233),w);
    float shade = box(f,vec2(.31,.123),vec2(.72,.18),w);
    float frameV = 1.0-smoothstep(.008,.015+w.x,abs(f.x-.5));
    float frameH = 1.0-smoothstep(.008,.016+w.y,abs(f.y-.60));
    vec3 pane = lit ? litCol : glassDark;
    pane *= .54+.46*smoothstep(.0,.08,min(f.x-.35,.8-f.y));
    pane = mix(pane,vec3(.62,.67,.64),max(frameH,frameV)*detail*.83);
    col = mix(col,wall*.52,reveal);
    col = mix(col,pane,win);
    col = mix(col,vec3(.87,.83,.72),sill);
    col *= 1.0-.28*shade;
    winGlow += lit ? litCol * 0.55 * win : vec3(0.0);
    col = mix(col, wall * 0.8, box(f, vec2(-0.1, -0.02), vec2(1.1, 0.04), w));
  } else {
    // --- Bureaux : bandeaux de fenêtres horizontaux ---
    float win = box(f, vec2(-0.1, 0.3), vec2(1.1, 0.86), w);
    float mullion = 1.0 - box(vec2(fract(u / 1.5), 0.5), vec2(0.04, 0.0), vec2(0.96, 1.0), vec2(fwidth(u / 1.5)));
    vec3 glass = lit ? litCol : glassDark;
    col = mix(col, mix(glass, wall * 0.6, mullion), win);
    winGlow += lit ? litCol * 0.35 * win : vec3(0.0);
  }
  // Relief architectural en espace facade, filtre suivant la taille du pixel.
  float lintel = 1.0 - smoothstep(.0,.105+w.y,1.0-f.y);
  float cornice = 1.0 - smoothstep(.0,.035+w.y,f.y);
  col *= 1.0 + detail * (.09 * cornice - .21 * lintel);
  if(groundZone && awn>=0.0){
    float below = smoothstep(.30,.60,f.y) * (1.0-smoothstep(.57,.61,f.y));
    col *= 1.0-.36*below;
  }
  col = mix(avg, col, detail);
  winGlow *= detail;
  if(!groundZone || awn<0.)winGlow*=lightLevel;
  winGlow += uNight*vec3(.026,.015,.006)*(1.-detail)*litRate;
  // Ombre douce au pied des murs.
  col *= mix(0.56, 1.0, smoothstep(0.0, 1.95, y - base));
  // Contours encrés : arêtes verticales et haut des murs, épaisseur constante à l'écran.
  float dt = min(t, len - t);
  float inkV = 1.0 - smoothstep(0.0, max(0.001, fwidth(dt) * 1.35), dt);
  float dTop = top - y;
  float inkT = 1.0 - smoothstep(0.0, max(0.001, fwidth(dTop) * 1.5), dTop);
  col = mix(col, INK, max(inkV, inkT) * mix(.03,.24,detail));
  diffuseColor.rgb = col;
  // Voile atmospherique uniquement au loin, en metres autour du joueur.
  float distanceFade = smoothstep(65.,360.,length(vPos.xz-uPlayer));
  diffuseColor.rgb *= 1.0 - .34*distanceFade;
  winGlow += vec3(.14,.20,.25)*distanceFade*(1.-.83*uNight);
} else if(vA.w > 1.5) {
  if(vA.w > 3.5){
    float rail=vA.x*4.4;
    float show=aa(rail);
    if(show<.35 || fract(rail)>.18)discard;
  } else if(vA.w > 2.5) {
    // Festoon along the lower edge of the awning. Coordinates are in metres.
    float spacing=vA.x*2.35;
    float edgeY=vPos.y-max(3.6,vB.z*1.25)*.60;
    float bulb=length(vec2((fract(spacing)-.5)/2.35,edgeY-.10));
    float pixel=max(.004,fwidth(vA.x)*.42);
    vec3 festive=mix(vec3(1.,.45,.085),vec3(.95,.05,.024),mod(floor(spacing),3.)*.45);
    winGlow += festive*uSnow*(.34+uNight)*aa(spacing)*
      (1.65*(1.-smoothstep(.035,.07+pixel,bulb))+.4*(1.-smoothstep(.03,.20,bulb)));
    float fabricU=vA.x*1.65;
    float transition=max(.01,.5*fwidth(fabricU));
    float stripe=mix(.5,smoothstep(-transition,transition,abs(fract(fabricU+.25)-.5)-.25),aa(fabricU));
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93,.81,.62),.82*stripe);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.83,.9,.98),uSnow*.7*(1.-smoothstep(.78,1.08,vA.y)));
  }
} else {
  // Toit : légère variation en grandes dalles, qui s'efface au loin.
  vec2 c = vA.xy / vec2(.84,3.8);
  vec2 w = fwidth(c);
  float detail = 1.0 - smoothstep(0.06, 0.16, max(w.x, w.y));
  float tile = hash12(floor(c) + vC.w);
  // Standing seams with a light lip. Fade before subpixel sampling.
  vec2 phase = fract(c);
  float relief = smoothstep(.91-w.x,.91+w.x+.001,phase.x)
               - smoothstep(.972-w.x,.972+w.x+.001,phase.x);
  float rib = 1.0-smoothstep(.012,.036+w.x,phase.x);
  float joint = 1.0-smoothstep(.003,.009+w.y,phase.y);
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.79,.88,.97),.9*uSnow);
  diffuseColor.rgb *= 1.0 + detail*((tile-.5)*.11+.17*relief-.28*rib-.17*joint);
}
`;

export function buildingMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, buildingView);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aA; attribute vec4 aB; attribute vec4 aC;\nvarying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; varying vec3 vPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA = aA; vB = aB; vC = aC; vPos = position;')
      // Deux murs au même endroit (parties d'un même immeuble) : le plus haut passe devant, sans clignoter.
      .replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= (min(aB.x, 80.0) + fract(aC.w * .618034) * 7.0) * 1.0e-7 * gl_Position.w;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_BODY}`)
      // Normales déjà orientées vers l'extérieur : on ne les retourne pas selon la face vue.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += winGlow;');
  };
  return m;
}
