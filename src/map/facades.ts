import type { Map as MlMap } from 'maplibre-gl';

/**
 * Motifs de façades générés en code (aucune image à télécharger) :
 * mur teinté + rangées de fenêtres, certaines allumées (lumière chaude du soir), d'autres qui reflètent le ciel.
 */
const FACADES: Record<string, { wall: string; frame: string; cols: number; seed: number }> = {
  'facade-low': { wall: '#f2a7c3', frame: '#c97aa6', cols: 2, seed: 3 },
  'facade-mid': { wall: '#d892d6', frame: '#a76bb0', cols: 3, seed: 7 },
  'facade-high': { wall: '#9b7fd4', frame: '#7058a8', cols: 4, seed: 11 },
};

const LIT = ['#ffd98f', '#ffc37a', '#ffe7b3'];
const GLASS = ['#6f4fa8', '#8466c2', '#b07ccf'];

function rand(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function drawFacade(spec: (typeof FACADES)[string]): ImageData {
  const size = 128; // 2 étages par tuile
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = rand(spec.seed);
  g.fillStyle = spec.wall;
  g.fillRect(0, 0, size, size);
  const floors = 2;
  const fh = size / floors;
  const cw = size / spec.cols;
  for (let f = 0; f < floors; f++) {
    // Bandeau d'étage.
    g.fillStyle = spec.frame;
    g.fillRect(0, f * fh + fh - 5, size, 3);
    for (let i = 0; i < spec.cols; i++) {
      const w = cw * 0.56;
      const h = fh * 0.56;
      const x = i * cw + (cw - w) / 2;
      const y = f * fh + fh * 0.16;
      g.fillStyle = spec.frame;
      g.fillRect(x - 3, y - 3, w + 6, h + 6);
      const lit = r() < 0.35;
      const pal = lit ? LIT : GLASS;
      g.fillStyle = pal[Math.floor(r() * pal.length)];
      g.fillRect(x, y, w, h);
      if (!lit) {
        // Reflet rose en diagonale.
        g.fillStyle = 'rgba(255, 190, 220, 0.45)';
        g.beginPath();
        g.moveTo(x, y + h * 0.7);
        g.lineTo(x + w * 0.6, y);
        g.lineTo(x + w * 0.85, y);
        g.lineTo(x, y + h);
        g.closePath();
        g.fill();
      }
      // Croisillon.
      g.fillStyle = spec.frame;
      g.fillRect(x + w / 2 - 1.5, y, 3, h);
    }
  }
  return g.getImageData(0, 0, size, size);
}

/** À appeler avant (ou dès) le chargement du style : fournit les images demandées par le calque des immeubles. */
export function registerFacades(map: MlMap): void {
  const add = (id: string) => {
    const spec = FACADES[id];
    if (spec && !map.hasImage(id)) map.addImage(id, drawFacade(spec), { pixelRatio: 2 });
  };
  map.on('styleimagemissing', (e: { id: string }) => add(e.id));
  map.on('style.load', () => Object.keys(FACADES).forEach(add));
}
