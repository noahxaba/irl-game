import * as THREE from 'three';

/**
 * Immeubles 3D dessinés par le jeu. Tout le détail (fenêtres, balcons, volets, vitrines, stores, contours encrés)
 * est calculé dans le shader en mètres réels : rien ne bouge ni ne change d'aspect au zoom, et le détail
 * s'estompe proprement au loin (pas de fourmillement).
 *
 * Styles de façade :
 *  0 classique (balcons filants, toit mansardé), 1 tour de verre, 2 maison colorée à volets, 3 bureaux à bandeaux,
 *  4 brique (linteaux de pierre), 5 église (baies en arc, vitraux), 6 entrepôt (grandes verrières à petits carreaux).
 */

export type Footprint = {
  outer: Array<[number, number]>;
  holes: Array<Array<[number, number]>>;
  height: number;
  base: number;
  seed: number;
  hint?: BuildingHint;
};

/**
 * Ce que la carte dit d'un immeuble, pour choisir une façade crédible au lieu d'un tirage au hasard.
 * district / block : graines stables du quartier (~220 m) et de l'îlot (~80 m) ; landuse : zone OSM
 * (residential, commercial, industrial…) ; shop / worship : commerce ou lieu de culte à l'intérieur ;
 * colour : couleur de façade renseignée dans OSM.
 */
export type BuildingHint = {
  district: number;
  block: number;
  landuse?: string;
  shop?: boolean;
  worship?: boolean;
  colour?: string;
};

/** Familles de façades d'un quartier, toutes dessinées dans le shader (aucune image). */
const Facade = { Classic: 0, Glass: 1, House: 2, Office: 3, Brick: 4, Church: 5, Industrial: 6 } as const;
type Facade = (typeof Facade)[keyof typeof Facade];

const STONE = ['#e9e3d6', '#e2d6bf', '#efe5cf', '#d9cdb5', '#e6dccb'];
const PASTEL = ['#dfb5a2', '#e2c7af', '#96b4b5', '#f1e7d2', '#c88469', '#d0aa81', '#e8c08f', '#b9c7b0'];
const BRICK = ['#b0644d', '#a85a48', '#bb7259', '#9c5647', '#c27e62'];
const MODERN = ['#d2dbdc', '#c8c8bc', '#d7d2c8', '#c7b9a5'];
const GLASS_WALLS = ['#739097', '#859eac', '#647d91', '#91adb1'];
const SLATE = '#505e72';
const TILES = ['#a36044', '#996652', '#b0694b'];
const FLAT = ['#667787', '#707d85', '#526573'];

export type Style = { style: number; floor: number; bay: number; awning: number; wall: THREE.Color; roof: THREE.Color; lit: number };

const rnd = (seed: number, k: number) => {
  const s = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
};
const pickOf = <T,>(list: T[], r: number) => list[Math.floor(r * list.length) % list.length];
const INDUSTRY = new Set(['industrial', 'railway', 'quarry', 'garages']);
const BUSINESS = new Set(['commercial', 'retail']);

/**
 * Style d'un immeuble : d'abord ce que dit la carte (lieu de culte, zone industrielle, commerces),
 * puis la « famille » du quartier, partagée par ses voisins pour que les rues restent cohérentes.
 * Quelques exceptions par immeuble évitent l'effet copier-coller.
 */
export function styleFor(b: Footprint): Style {
  const r = (k: number) => rnd(b.seed, k);
  const hint = b.hint;
  const d = (k: number) => rnd(hint?.district ?? b.seed, k);
  const blk = (k: number) => rnd(hint?.block ?? b.seed, k);
  const h = b.height;
  const land = hint?.landuse ?? '';
  // Famille du quartier : pierre de taille, brique ou faubourg coloré.
  const fam = d(1) < 0.46 ? 'stone' : d(1) < 0.74 ? 'brick' : 'pastel';
  const odd = r(1) < 0.12; // l'immeuble qui ne fait pas comme ses voisins
  let style: Facade;
  if (hint?.worship && h >= 6) style = Facade.Church;
  else if (INDUSTRY.has(land)) style = h > 22 ? Facade.Office : Facade.Industrial;
  else if (h > 32) style = (d(2) < 0.55) !== odd ? Facade.Glass : Facade.Office;
  else if (BUSINESS.has(land) && h > 14 && d(3) < 0.5) style = odd ? Facade.Classic : Facade.Office;
  else if (h <= 8) style = fam === 'brick' ? (odd ? Facade.House : Facade.Brick) : odd ? Facade.Classic : Facade.House;
  else if (fam === 'brick') style = odd ? Facade.Classic : Facade.Brick;
  else if (fam === 'pastel' && h <= 20) style = odd ? Facade.Classic : Facade.House;
  else style = odd && h <= 20 ? Facade.House : Facade.Classic;

  // Matériau renseigné dans OSM (OpenMapTiles le traduit en couleur) : la brique reste de la brique.
  const material = hint?.colour?.toLowerCase();
  if (material === '#bd8161' && (style === Facade.Classic || style === Facade.House)) style = Facade.Brick;
  else if (material === '#5a81a0' && h > 20 && style === Facade.Office) style = Facade.Glass;

  const walls = style === Facade.Glass ? GLASS_WALLS : style === Facade.Brick || style === Facade.Industrial ? BRICK :
    style === Facade.Office ? MODERN : style === Facade.Church ? STONE : style === Facade.House && fam !== 'stone' ? PASTEL :
    style === Facade.House ? [...STONE, ...PASTEL] : STONE;
  // Couleur de l'îlot le plus souvent, avec de petites nuances d'un immeuble à l'autre.
  let wall = new THREE.Color(pickOf(walls, r(2) < 0.6 ? blk(4) : r(3)))
    .offsetHSL((r(4) - 0.5) * 0.025, (r(5) - 0.5) * 0.07, (r(6) - 0.5) * 0.06);
  const given = hint?.colour;
  if (given && /^#[0-9a-f]{6}$/i.test(given) && style !== Facade.Glass) {
    // Couleur réelle d'OSM, adoucie pour rester dans la palette du jeu.
    wall = new THREE.Color(given).lerp(wall, 0.4);
  }
  const roofHex = style === Facade.Church || (style === Facade.Classic && h > 11) ? SLATE :
    style === Facade.Brick || style === Facade.House ? pickOf(TILES, blk(5)) : pickOf(FLAT, r(7));
  const roof = new THREE.Color(roofHex).offsetHSL(0, 0, (r(8) - 0.5) * 0.06);

  // Hauteurs d'étage proches dans un même îlot : les bandeaux se répondent d'un immeuble à l'autre.
  const floor = style === Facade.Glass ? 3.6 : style === Facade.Office ? 3.8 : style === Facade.Church ? 7 :
    style === Facade.Industrial ? 5 : 2.95 + blk(6) * 0.4 + (r(9) - 0.5) * 0.12;
  const bay = style === Facade.Glass ? 2.2 : style === Facade.Office ? 6 : style === Facade.Church ? 4.6 :
    style === Facade.Industrial ? 5.2 : 3.2 + blk(7) * 0.8 + (r(10) - 0.5) * 0.15;
  // Commerces : là où la carte en signale, plus souvent en zone commerçante ; jamais sur une église ou un entrepôt.
  const shopChance = style === Facade.Church || style === Facade.Industrial ? 0 :
    BUSINESS.has(land) ? 0.7 : style === Facade.House ? 0.12 : style === Facade.Classic || style === Facade.Brick ? 0.4 : 0.3;
  const shop = h > 4 && (hint?.shop ? style !== Facade.Church : r(11) < shopChance);
  return {
    style,
    floor,
    bay,
    awning: shop ? Math.floor(r(12) * 4) : -1,
    wall,
    roof,
    lit: style === Facade.Church ? 0.5 : 0.18 + r(13) * 0.3,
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

type Ring2 = { ring: Array<[number, number]>; normals: Array<[number, number]>; outer: boolean };
const ringCache = new WeakMap<Footprint, Ring2[]>();

/** Contours nettoyés (sans points doublés) et normale extérieure de chaque pan de mur. */
function ringsOf(b: Footprint): Ring2[] {
  const known = ringCache.get(b);
  if (known) return known;
  const out: Ring2[] = [];
  [b.outer, ...b.holes].forEach((raw, ri) => {
    const ring: Array<[number, number]> = [];
    for (const p of clean(raw)) {
      const last = ring[ring.length - 1];
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 0.05) ring.push(p);
    }
    while (ring.length > 1 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.05) ring.pop();
    if (ring.length < 3) return;
    if (ri > 0 && out.length === 0) return;
    const normals = ring.map(([ax, az], i): [number, number] => {
      const [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      let nx = (bz - az) / len, nz = -(bx - ax) / len;
      // La normale doit sortir du bâtiment : vers l'extérieur du contour, vers l'intérieur d'une cour.
      const inside = inRing(ring, (ax + bx) / 2 + nx * 0.05, (az + bz) / 2 + nz * 0.05);
      if (inside === (ri === 0)) { nx = -nx; nz = -nz; }
      return [nx, nz];
    });
    out.push({ ring, normals, outer: ri === 0 });
  });
  ringCache.set(b, out);
  return out;
}

const box2 = (b: Footprint) => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of b.outer) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  return [x0, z0, x1, z1];
};
const overlaps = (a: Footprint, b: Footprint) => {
  const [ax0, az0, ax1, az1] = box2(a), [bx0, bz0, bx1, bz1] = box2(b);
  return ax0 < bx1 - 0.3 && bx0 < ax1 - 0.3 && az0 < bz1 - 0.3 && bz0 < az1 - 0.3;
};

/**
 * Pans de mur collés à un autre immeuble (mitoyens). Le toit n'y descend pas : le mur monte
 * en pignon jusqu'au faîtage, comme dans une rangée de maisons, et rien ne s'ouvre entre voisins.
 */
function* sharedEdges(list: Footprint[]): Generator<void, (b: Footprint) => boolean[][]> {
  const CELL = 8;
  const grid = new Map<string, Array<{ ax: number; az: number; bx: number; bz: number; owner: Footprint }>>();
  let done = 0;
  for (const owner of list) {
    if (++done % 40 === 0) yield;
    for (const { ring } of ringsOf(owner)) ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const seg = { ax, az, bx, bz, owner };
    for (let cx = Math.floor((Math.min(ax, bx) - 0.5) / CELL); cx <= Math.floor((Math.max(ax, bx) + 0.5) / CELL); cx++)
      for (let cz = Math.floor((Math.min(az, bz) - 0.5) / CELL); cz <= Math.floor((Math.max(az, bz) + 0.5) / CELL); cz++) {
        const k = cx + ',' + cz;
        const cell = grid.get(k);
        if (cell) cell.push(seg); else grid.set(k, [seg]);
      }
    });
  }
  const near = (owner: Footprint, x: number, z: number, dx: number, dz: number) => {
    for (const s of grid.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) ?? []) {
      if (s.owner === owner) continue;
      const ex = s.bx - s.ax, ez = s.bz - s.az, l2 = ex * ex + ez * ez;
      if (l2 < 1e-4) continue;
      const l = Math.sqrt(l2);
      if (Math.abs(dx * ez / l - dz * ex / l) > 0.1) continue; // pas parallèle
      const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / l2));
      if (Math.hypot(s.ax + ex * t - x, s.az + ez * t - z) < 0.4) return true;
    }
    return false;
  };
  return (b) => ringsOf(b).map(({ ring }) => ring.map(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length];
    const len = Math.hypot(bx - ax, bz - az);
    let hits = 0;
    for (const t of [0.2, 0.5, 0.8]) if (near(b, ax + (bx - ax) * t, az + (bz - az) * t, (bx - ax) / len, (bz - az) / len)) hits++;
    return hits >= 2;
  }));
}

/** Toit en pente : retrait horizontal de chaque pan, hauteur, et contour du faîte (plat au sommet). */
type RoofShape = { rise: number; kind: number; rings: Array<{ pts: Array<[number, number]>; run: number[] }> };

/** Le profil prévu pour un style, avant de vérifier que la forme du bâtiment s'y prête. */
function roofPlan(b: Footprint, st: Style): { kind: number; factors: number[]; pitch: number; fixed?: number } | null {
  const h = b.height - b.base;
  if (b.base > 0.5) return null;
  // Mansarde parisienne : pan raide sur le dernier étage, terrasson plat au-dessus.
  if (st.style === Facade.Classic && h > 11) return { kind: 0, factors: [1, 0.6], pitch: 0, fixed: 1.5 };
  if (b.holes.length > 0) return null;
  if ((st.style === Facade.House || st.style === Facade.Brick) && h <= 14) return { kind: 1, factors: [0.98, 0.8, 0.62, 0.5, 0.4], pitch: 0.62 };
  if (st.style === Facade.Church) return { kind: 1, factors: [0.98, 0.8, 0.62, 0.5, 0.4], pitch: 1.0 };
  return null;
}

/** Vrai si l'immeuble aura sans doute un toit de tuiles ou d'ardoise en pente (pas d'objets posés dessus). */
export function hasPitchedRoof(b: Footprint): boolean {
  return roofPlan(b, styleFor(b))?.kind === 1;
}

function insetRing({ ring, normals }: Ring2, run: number[]): Array<[number, number]> | null {
  const n = ring.length, pts: Array<[number, number]> = [];
  const maxRun = Math.max(...run);
  for (let j = 0; j < n; j++) {
    const i = (j + n - 1) % n;
    const [n1x, n1z] = normals[i], [n2x, n2z] = normals[j];
    const [x, z] = ring[j];
    // Droites décalées vers l'intérieur : n·p = n·sommet − retrait.
    const c1 = n1x * x + n1z * z - run[i], c2 = n2x * x + n2z * z - run[j];
    const det = n1x * n2z - n1z * n2x;
    let p: [number, number];
    if (Math.abs(det) < 1e-3) {
      if (Math.abs(run[i] - run[j]) > 0.01) return null;
      p = [x - n2x * run[j], z - n2z * run[j]];
    } else p = [(c1 * n2z - c2 * n1z) / det, (n1x * c2 - n2x * c1) / det];
    if (Math.hypot(p[0] - x, p[1] - z) > 3 * maxRun + 0.01) return null; // angle trop aigu
    pts.push(p);
  }
  // Aucun pan ne doit se retourner : sinon le faîte se croiserait.
  let area = 0, area0 = 0;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % n];
    const [px, pz] = pts[i], [qx, qz] = pts[(i + 1) % n];
    if ((qx - px) * (bx - ax) + (qz - pz) * (bz - az) < -1e-3) return null;
    area += px * qz - qx * pz;
    area0 += ax * bz - bx * az;
  }
  if (area * area0 < 0 && Math.abs(area) > 0.05) return null;
  return pts;
}

function roofShape(b: Footprint, st: Style, rings: Ring2[], shared: boolean[][]): RoofShape | null {
  const plan = roofPlan(b, st);
  if (!plan || rings.length === 0) return null;
  // Largeur caractéristique de l'emprise (rayon inscrit pour un carré, demi-largeur ou largeur pour un rectangle long).
  let area = 0, perim = 0;
  const outer = rings[0].ring;
  outer.forEach(([ax, az], i) => {
    const [bx, bz] = outer[(i + 1) % outer.length];
    area += ax * bz - bx * az;
    perim += Math.hypot(bx - ax, bz - az);
  });
  const width = Math.abs(area) / perim;
  const h = b.height - b.base;
  for (const f of plan.factors) {
    const run = plan.fixed !== undefined ? Math.min(plan.fixed * f, width * 0.6) : width * f;
    if (run < 0.6) return null;
    const rise = plan.kind === 0 ? st.floor * 0.95 - 0.02 : Math.min(run * plan.pitch, h - 2.6);
    if (rise < 1) return null;
    const out: RoofShape['rings'] = [];
    for (let r = 0; r < rings.length; r++) {
      const runs = rings[r].ring.map((_, i) => (shared[r]?.[i] ? 0 : run));
      if (runs.every((x) => x === 0)) return null;
      const pts = insetRing(rings[r], runs);
      if (!pts) break;
      out.push({ pts, run: runs });
    }
    if (out.length === rings.length) return { rise, kind: plan.kind, rings: out };
  }
  return null;
}

export function buildingGeometry(list: Footprint[]): THREE.BufferGeometry {
  const steps = buildingGeometrySteps(list);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** Même construction, découpée en petites étapes : le décor peut s'étaler sur plusieurs images sans à-coup. */
export function* buildingGeometrySteps(list: Footprint[]): Generator<void, THREE.BufferGeometry> {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], a1: number[] = [], a2: number[] = [], a3: number[] = [];
  const fabric=['#ad4536','#26756e','#285075','#c4853a'].map(c=>new THREE.Color(c));
  const edge=new THREE.Color('#f5e1bf');
  const iron=new THREE.Color('#344047');
  // Un pan mitoyen n'est émis qu'une fois pour une même base. Le volume
  // le plus haut gagne, puis la graine géographique départage les ex æquo.
  const walls=new Set<string>();
  const pointKey=(x:number,z:number)=>Math.round(x*100)+','+Math.round(z*100);
  const ordered=list.slice().sort((a,b)=>b.height-a.height || a.seed-b.seed);
  // Bâtiments posés sur un autre volume : celui du dessous garde un toit plat.
  const elevated = list.filter((e) => e.base > 0.5);
  yield;
  const sharedOf = yield* sharedEdges(list);
  let done = 0;
  for (const b of ordered) {
    if (++done % 5 === 0) yield;
    const st = styleFor(b);
    if (ringsOf(b).length === 0) continue;
    // aA : u (m, continu le long de la façade), t (m depuis le coin), longueur du mur, type (0 mur, 1 toit)
    // aB : haut, bas, hauteur d'étage, largeur de travée ; aC : style, store, part de fenêtres allumées, graine
    const top = b.height, y0 = b.base;
    // Toit en pente si la forme s'y prête (sinon toit plat, comme avant).
    const roof = elevated.some((e) => e !== b && overlaps(e, b)) ? null : roofShape(b, st, ringsOf(b), sharedOf(b));
    const wallTop = roof ? top - roof.rise : top;
    const v = (x: number, y: number, z: number, nx: number, ny: number, nz: number, c: THREE.Color, u: number, t: number, len: number, kind: number) => {
      pos.push(x, y, z);
      nor.push(nx, ny, nz);
      col.push(c.r, c.g, c.b);
      a1.push(u, t, len, kind);
      a2.push(top, y0, st.floor, st.bay);
      a3.push(st.style, st.awning, st.lit, b.seed % 1000);
    };
    const quad = (p: number[][], nx: number, ny: number, nz: number, c: THREE.Color, len: number, kind: number) => {
      // p : quatre sommets [x, y, z, u, t] dans l'ordre du contour.
      for (const k of [0, 1, 2, 0, 2, 3]) v(p[k][0], p[k][1], p[k][2], nx, ny, nz, c, p[k][3], p[k][4], len, kind);
    };
    ringsOf(b).forEach(({ ring, normals, outer }, ri) => {
      const inset = roof?.rings[ri];
      let u = 0;
      for (let i = 0; i < ring.length; i++) {
        const [ax, az] = ring[i];
        const [bx, bz] = ring[(i + 1) % ring.length];
        const len = Math.hypot(bx - ax, bz - az);
        const a=pointKey(ax,az), end=pointKey(bx,bz);
        const key=y0+':'+(a<end?a+'/'+end:end+'/'+a);
        const duplicate=walls.has(key);
        walls.add(key);
        const [nx, nz] = normals[i];
        // Travées centrées sur chaque pan de mur.
        const n = Math.max(1, Math.floor(len / st.bay));
        const u0 = u - (len - n * st.bay) / 2;
        if(duplicate){
          u+=Math.ceil(len/st.bay+1)*st.bay;
          continue;
        }
        const c = st.wall;
        quad([[ax, y0, az, u0, 0], [bx, y0, bz, u0 + len, len], [bx, wallTop, bz, u0 + len, len], [ax, wallTop, az, u0, 0]], nx, 0, nz, c, len, 0);
        if (roof && inset) {
          const [px, pz] = inset.pts[i], [qx, qz] = inset.pts[(i + 1) % ring.length];
          const dx = (bx - ax) / len, dz = (bz - az) / len;
          const tp = (px - ax) * dx + (pz - az) * dz, tq = (qx - ax) * dx + (qz - az) * dz;
          if (inset.run[i] < 0.01) {
            // Mur mitoyen : pignon vertical jusqu'au faîtage, caché par le voisin.
            quad([[ax, wallTop, az, u0, 0], [bx, wallTop, bz, u0 + len, len], [qx, top, qz, u0 + tq, tq], [px, top, pz, u0 + tp, tp]], nx, 0, nz, c, len, 0);
          } else {
            const run = inset.run[i], slope = Math.hypot(run, roof.rise);
            const sx = nx * roof.rise / slope, sy = run / slope, sz = nz * roof.rise / slope;
            if (roof.kind === 0) {
              // Mansarde : le shader de façade y peint le zinc et les lucarnes.
              quad([[ax, wallTop, az, u0, 0], [bx, wallTop, bz, u0 + len, len], [qx, top, qz, u0 + tq, tq], [px, top, pz, u0 + tp, tp]], sx, sy, sz, c, len, 0);
            } else {
              // Pan de tuiles ou d'ardoise : coordonnées le long de l'égout et dans la pente.
              quad([[ax, wallTop, az, 0, 0], [bx, wallTop, bz, len, 0], [qx, top, qz, tq, slope], [px, top, pz, tp, slope]], sx, sy, sz, st.roof, len, 1);
            }
          }
        }
        // Les saillies utilisent le même matériau et la même découpe de caméra que le mur.
        if(outer && len>3.5 && y0<.1 && Math.hypot((ax+bx)/2,(az+bz)/2)<220){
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
          const sharedWall = !!inset && inset.run[i] < 0.01;
          if((wallTop>8 || roof) && st.style!==1 && !sharedWall){
            if (roof?.kind === 0) {
              // Balcon filant au pied de la mansarde.
              lip(wallTop - .16, .79);
              band(wallTop + .01, wallTop + .89, .74, .74, iron, 4);
              band(wallTop + .89, wallTop + .97, .77, .77, iron);
            } else lip(wallTop-.13,roof ? .36 : .27);
          }
          if(wallTop>8 && st.style===0){
            const balcony=shopHeight+st.floor*1.12;
            if(wallTop>balcony+3){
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
    const rings = roof ? roof.rings.map((r) => r.pts) : ringsOf(b).map((r) => r.ring);
    const outer = rings[0].map(([x, z]) => new THREE.Vector2(x, z));
    const holes = rings.slice(1).map((h) => h.map(([x, z]) => new THREE.Vector2(x, z)));
    const all = [...outer, ...holes.flat()];
    for (const tri of THREE.ShapeUtils.triangulateShape(outer, holes))
      for (const i of tri) v(all[i].x, top, all[i].y, 0, 1, 0, st.roof, all[i].x-roofX, all[i].y-roofZ, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  // Une copie par étape : chaque tableau peut peser plusieurs mégaoctets.
  for (const [name, data, size] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aA', a1, 4], ['aB', a2, 4], ['aC', a3, 4]] as const) {
    yield;
    g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  }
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
// Matière photo des murs (textures CC0 Poly Haven) : détail de moyenne 0,5, multiplié par la couleur du mur.
uniform sampler2D uBriqueC, uPierreC, uEnduitC, uBetonC, uBriqueN, uPierreN, uEnduitN, uBetonN;
uniform float uPhoto;
vec3 facadeN = vec3(0.0, 0.0, 1.0);
float facadeNK = 0.0;
// Brique : 2,2 m par motif (briques un peu plus grandes que nature, pour rester lisibles vues de la rue).
// style : 0 classique, 1 verre, 2 maison, 3 bureaux, 4 brique, 5 église, 6 entrepôt. m = position sur le mur en mètres.
vec3 facadePhoto(float style, vec2 m, out vec3 nrm) {
  vec4 c; vec3 n;
  if (style > 3.5 && style < 4.5 || style > 5.5) { vec2 q = m / 2.2; c = texture(uBriqueC, q); n = texture(uBriqueN, q).xyz; }
  else if (style < 0.5 || (style > 4.5 && style < 5.5)) { vec2 q = m / 3.0; c = texture(uPierreC, q); n = texture(uPierreN, q).xyz; }
  else if (style > 1.5 && style < 2.5) { vec2 q = m / 2.0; c = texture(uEnduitC, q); n = texture(uEnduitN, q).xyz; }
  else { vec2 q = m / 2.7; c = texture(uBetonC, q); n = texture(uBetonN, q).xyz; }
  nrm = normalize(n * 2.0 - 1.0);
  return c.rgb * 2.0;
}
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
// Mur de brique stylisé : rangs de 30 cm décalés, joints clairs ; le motif s'efface dès qu'il deviendrait plus fin qu'un pixel.
vec3 brickWall(vec3 wall, float u, float y, float seed) {
  float course = y / 0.3;
  float row = floor(course);
  float bu = u / 0.62 + 0.5 * mod(row, 2.0);
  // Plus strict que aa() : un rang de brique doit couvrir plusieurs pixels, sinon le motif fourmillerait en marchant.
  float fade = (1.0 - smoothstep(.1, .22, fwidth(course))) * (1.0 - smoothstep(.1, .22, fwidth(bu)));
  float dH = min(fract(course), 1.0 - fract(course));
  float dV = min(fract(bu), 1.0 - fract(bu));
  float joint = max(1.0 - smoothstep(.05, .05 + fwidth(course) * 1.5, dH), 1.0 - smoothstep(.03, .03 + fwidth(bu) * 1.5, dV));
  float tint = hash12(vec2(floor(bu), row) + seed);
  vec3 c = wall * (1.0 + (tint - .5) * .16 * fade);
  return mix(c, mix(wall, vec3(.86, .8, .72), .55), joint * fade * .7);
}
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
  vec3 photoN;
  vec3 photo = facadePhoto(style, vec2(u, y), photoN);
  wall *= mix(vec3(1.0), photo, uPhoto);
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
  } else if (style < 3.5) {
    // --- Bureaux : bandeaux de fenêtres horizontaux ---
    float win = box(f, vec2(-0.1, 0.3), vec2(1.1, 0.86), w);
    float mullion = 1.0 - box(vec2(fract(u / 1.5), 0.5), vec2(0.04, 0.0), vec2(0.96, 1.0), vec2(fwidth(u / 1.5)));
    vec3 glass = lit ? litCol : glassDark;
    col = mix(col, mix(glass, wall * 0.6, mullion), win);
    winGlow += lit ? litCol * 0.35 * win : vec3(0.0);
  } else if (style < 4.5) {
    // --- Brique : appareil décalé, linteaux et appuis en pierre claire ---
    col = uPhoto > 0.5 ? wall : brickWall(wall, u, y, seed);
    float win = box(f, vec2(0.31, 0.22), vec2(0.69, 0.8), w);
    float reveal = box(f, vec2(0.29, 0.2), vec2(0.71, 0.81), w);
    float lintel = box(f, vec2(0.26, 0.8), vec2(0.74, 0.9), w);
    float sill = box(f, vec2(0.28, 0.16), vec2(0.72, 0.22), w);
    vec3 glass = lit ? litCol : glassDark;
    float crossbar = min(abs(f.x - .5), abs(f.y - .6));
    glass *= .55 + .45 * smoothstep(.008, .02 + max(w.x, w.y), crossbar);
    glass *= .7 + .3 * smoothstep(.0, .1, min(f.x - .31, .8 - f.y));
    col = mix(col, wall * .5, reveal);
    col = mix(col, glass, win);
    col = mix(col, vec3(.87, .82, .72), max(lintel, sill));
    winGlow += lit ? litCol * 0.55 * win : vec3(0.0);
  } else if (style < 5.5) {
    // --- Église : pierre de taille, hautes baies en plein cintre, vitraux ---
    float course = y / 0.62;
    col = wall * (1.0 - .06 * (1.0 - smoothstep(.0, .06 + fwidth(course), fract(course))) * aa(course));
    vec2 m = (f - vec2(.5, 0.)) * vec2(bay, fh);
    float px = max(fwidth(m.x), fwidth(m.y)) + .001;
    float hw = min(.62, bay * .17), low = 1.5, spring = fh - 1.4 - hw;
    float sd = m.y < spring ? max(abs(m.x) - hw, low - m.y) : length(m - vec2(0., spring)) - hw;
    float win = 1.0 - smoothstep(-px, px, sd);
    float surround = (1.0 - smoothstep(-px, px, sd - .2)) * (1.0 - win);
    vec2 pane = floor(m * vec2(2.6, 1.8));
    float hp = hash12(pane + seed);
    vec3 stain = hp < .33 ? vec3(.12,.16,.38) : hp < .66 ? vec3(.36,.08,.12) : vec3(.42,.3,.08);
    float lead = 1.0 - smoothstep(.0, .05 + px * 2.6, min(min(fract(m.x * 2.6), 1. - fract(m.x * 2.6)), min(fract(m.y * 1.8), 1. - fract(m.y * 1.8))));
    stain = mix(glassDark, stain, .55 + .25 * fract(hp * 7.0));
    stain = mix(stain, vec3(.05), lead * aa(m.x * 2.6) * .8);
    col = mix(col, wall * 1.08, surround);
    col = mix(col, stain, win);
    winGlow += win * stain * (.25 + 2.5 * uNight) * .5;
  } else {
    // --- Entrepôt : brique et grandes verrières à petits carreaux ---
    col = uPhoto > 0.5 ? wall : brickWall(wall, u, y, seed);
    float win = box(f, vec2(0.12, 0.28), vec2(0.88, 0.86), w);
    float frame = box(f, vec2(0.1, 0.25), vec2(0.9, 0.88), w);
    vec2 g = vec2(u / 0.62, y / 0.55);
    vec2 gd = min(fract(g), 1.0 - fract(g));
    float bars = (1.0 - smoothstep(.04, .08 + fwidth(g.x), gd.x)) * aa(g.x) + (1.0 - smoothstep(.04, .08 + fwidth(g.y), gd.y)) * aa(g.y);
    vec3 glass = lit ? litCol : mix(glassDark, vec3(.36, .44, .43), .4);
    glass = mix(glass, vec3(.13, .15, .16), clamp(bars, 0., 1.) * .8);
    col = mix(col, vec3(.16, .18, .19), frame);
    col = mix(col, glass, win);
    winGlow += lit ? litCol * 0.4 * win : vec3(0.0);
  }
  // Relief de la matière photo, seulement là où le mur est resté nu (pas sur les vitres ni les stores).
  facadeN = photoN;
  facadeNK = uPhoto * (1.0 - smoothstep(0.02, 0.07, distance(col, wall))) * detail;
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

/**
 * Textures photo des murs (brique, pierre de taille, enduit, béton), tirées de Poly Haven (licence CC0) et
 * préparées par tools/facades/prep.py. Elles se répètent en mètres sur les murs ; les mipmaps et le filtrage
 * anisotrope évitent le fourmillement au loin. ?facades=dessin = anciens murs 100 % dessinés.
 */
const PHOTO = new URLSearchParams(location.search).get('facades') !== 'dessin';
let facadeUniforms: Record<string, { value: unknown }> | null = null;
function facadeTextures(): Record<string, { value: unknown }> {
  if (facadeUniforms) return facadeUniforms;
  const loader = new THREE.TextureLoader();
  const load = (name: string) => {
    const t = loader.load(`./textures/facades/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    // Détail en valeurs linéaires (moyenne 0,5 = couleur du mur inchangée), même pour la couleur.
    t.colorSpace = THREE.NoColorSpace;
    return { value: t };
  };
  facadeUniforms = { uPhoto: { value: PHOTO ? 1 : 0 } };
  for (const n of ['brique', 'pierre', 'enduit', 'beton']) {
    const key = n[0].toUpperCase() + n.slice(1);
    facadeUniforms[`u${key}C`] = load(`${n}_col`);
    facadeUniforms[`u${key}N`] = load(`${n}_nrm`);
  }
  return facadeUniforms;
}

export function buildingMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, buildingView, facadeTextures());
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aA; attribute vec4 aB; attribute vec4 aC;\nvarying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; varying vec3 vPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvA = aA; vB = aB; vC = aC; vPos = position;')
      // Deux murs au même endroit (parties d'un même immeuble) : le plus haut passe devant, sans clignoter.
      .replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position.z -= (min(aB.x, 80.0) + fract(aC.w * .618034) * 7.0) * 1.0e-7 * gl_Position.w;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_BODY}`)
      // Normales déjà orientées vers l'extérieur : on ne les retourne pas selon la face vue.
      .replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0') + `
  // Relief des briques, des pierres et de l'enduit (repère du mur : horizontale, verticale, normale).
  if (facadeNK > 0.0 && abs(normal.y) < 0.5) {
    vec3 B = vec3(0.0, 1.0, 0.0);
    vec3 T = normalize(cross(B, normal));
    normal = normalize(mix(normal, normalize(T * facadeN.x + B * facadeN.y + normal * facadeN.z), facadeNK * 0.85));
  }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += winGlow;');
  };
  return m;
}
