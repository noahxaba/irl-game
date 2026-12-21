/**
 * Dessin de l'atlas du sol (rues, trottoirs, places, ombres), à partir d'un plan préparé par le décor.
 * Le même code sert dans un fil séparé (OffscreenCanvas) et, à défaut, sur la page.
 * Le plan ne contient que des nombres et des couleurs : il traverse les fils sans copie coûteuse.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Suite de polylignes à plat : [n, x0, z0, x1, z1, …, n, …]. */
export type Lines = number[];

export type GroundPlan = {
  size: number;
  /** Transformation monde local (m) → pixels de l'atlas. */
  transform: [number, number, number, number, number, number];
  /** Surfaces dans l'ordre de dessin : couleur + anneaux (remplissage pair-impair). */
  terrains: Array<{ color: string; rings: Lines }>;
  /** Chemins piétons par largeur (m). */
  paths: Array<{ width: number; lines: Lines }>;
  /** Chaussées par demi-largeur (m). */
  ways: Array<{ half: number; lines: Lines }>;
  plazas: Lines;
  /** Pieds de murs : segments [x, z, u, v]. */
  feet: number[];
  /** Ombres portées des murs : quadrilatères [x0, z0, … x3, z3]. */
  shadows: number[];
  /** Ombres des lampadaires : triangles ouverts [x0, z0, x1, z1, x2, z2]. */
  poles: number[];
  /** Ombres des arbres et bancs : [x, z, rayon]. */
  shades: number[];
  /** Rectangles où les données sont chargées [x, z, largeur, hauteur], ou null pour tout garder. */
  coverage: number[] | null;
};

function trace(path: Path2D, lines: Lines, close: boolean): void {
  for (let i = 0; i < lines.length; ) {
    const n = lines[i++];
    if (n < 2) { i += 2 * n; continue; }
    path.moveTo(lines[i], lines[i + 1]);
    for (let k = 1; k < n; k++) path.lineTo(lines[i + 2 * k], lines[i + 2 * k + 1]);
    if (close) path.closePath();
    i += 2 * n;
  }
}

export function paintGround(c: Ctx, plan: GroundPlan): void {
  const S = plan.size;
  c.resetTransform();
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = '#e1d1b6';
  c.fillRect(0, 0, S, S);
  c.setTransform(...plan.transform);
  for (const t of plan.terrains) {
    const path = new Path2D();
    trace(path, t.rings, true);
    c.fillStyle = t.color;
    c.fill(path, 'evenodd');
  }
  c.lineJoin = c.lineCap = 'round';
  c.fillStyle = c.strokeStyle = '#dbc6a9';
  const plazas = new Path2D();
  trace(plazas, plan.plazas, true);
  c.fill(plazas);
  for (const { width, lines } of plan.paths) {
    const path = new Path2D();
    trace(path, lines, false);
    c.lineWidth = width;
    c.stroke(path);
  }
  // Une passe par matériau pour unir les carrefours avant de peindre le bitume.
  const roads = plan.ways.map(({ half, lines }) => {
    const path = new Path2D();
    trace(path, lines, false);
    return [half, path] as const;
  }).sort(([a], [b]) => a - b);
  for (const [color, extra] of [['#d7c9b3', 5], ['#f5e2c2', 1.05], ['#756e65', .56], ['#545f6a', 0]] as const) {
    for (const [half, path] of roads) {
      c.strokeStyle = extra === 0 && half >= 5 ? '#465564' : color;
      c.lineWidth = 2 * half + extra;
      c.stroke(path);
    }
  }
  c.save();
  const feet = new Path2D();
  for (let i = 0; i < plan.feet.length; i += 4) {
    feet.moveTo(plan.feet[i], plan.feet[i + 1]);
    feet.lineTo(plan.feet[i + 2], plan.feet[i + 3]);
  }
  const poles = new Path2D();
  for (let i = 0; i < plan.poles.length; i += 6) {
    poles.moveTo(plan.poles[i], plan.poles[i + 1]);
    poles.lineTo(plan.poles[i + 2], plan.poles[i + 3]);
    poles.lineTo(plan.poles[i + 4], plan.poles[i + 5]);
  }
  const shadows = new Path2D();
  for (let i = 0; i < plan.shadows.length; i += 8) {
    const s = plan.shadows;
    shadows.moveTo(s[i], s[i + 1]);
    shadows.lineTo(s[i + 2], s[i + 3]);
    shadows.lineTo(s[i + 4], s[i + 5]);
    shadows.lineTo(s[i + 6], s[i + 7]);
    shadows.closePath();
  }
  c.strokeStyle = '#1b273817'; c.lineWidth = 1.6; c.stroke(feet);
  c.strokeStyle = '#16263849'; c.lineWidth = .48; c.stroke(feet);
  c.strokeStyle = '#18273c74'; c.lineWidth = .21; c.stroke(poles);
  c.fillStyle = '#142d505c';
  c.fill(shadows);
  for (let i = 0; i < plan.shades.length; i += 3) {
    const x = plan.shades[i], z = plan.shades[i + 1], r = plan.shades[i + 2];
    const a = x + r * .86, b = z - r * .645;
    const gradient = c.createRadialGradient(a, b, 0, a, b, r);
    gradient.addColorStop(0, '#11243e75');
    gradient.addColorStop(.58, '#14294550');
    gradient.addColorStop(1, '#19243900');
    c.fillStyle = gradient;
    c.fillRect(a - r, b - r, 2 * r, 2 * r);
    c.fillStyle = '#16233865';
    c.beginPath(); c.arc(x, z, .49, 0, Math.PI * 2); c.fill();
  }
  c.restore();
  // Laisser apparaître la carte de fond jusqu'à réception des voies du secteur voisin.
  if (plan.coverage) {
    const keep = new Path2D();
    for (let i = 0; i < plan.coverage.length; i += 4) keep.rect(plan.coverage[i], plan.coverage[i + 1], plan.coverage[i + 2], plan.coverage[i + 3]);
    c.save();
    c.globalCompositeOperation = 'destination-in';
    c.fillStyle = '#fff';
    c.fill(keep);
    c.restore();
  }
}
