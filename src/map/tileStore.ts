import * as maplibregl from 'maplibre-gl';
import type { Map as MlMap } from 'maplibre-gl';
import type { LngLat } from '../core/geo';
import type { TileErrorMessage, TileLayerMessage } from './tileWorker';

/**
 * Données OSM du quartier, chargées en avance autour du joueur et devant lui.
 *
 * MapLibre ne charge que les tuiles visibles à l'écran, et les redécode à chaque changement de zoom :
 * le décor 3D (immeubles, arbres, sol) arrivait donc au dernier moment, surtout en courant ou en tournant.
 * Ici, les tuiles z14 (≈ 1,6 km de côté à Paris) sont téléchargées et décodées dans un fil séparé,
 * tout autour du joueur et sur sa trajectoire, avant qu'elles n'entrent dans le champ.
 */

export type MapFeature = {
  type: 'Feature';
  id?: number | string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  properties: Record<string, any>;
  geometry: GeoJSON.Geometry;
  /** Emprise [ouest, sud, est, nord] en degrés. */
  bbox?: [number, number, number, number];
  /** Tuile d'origine (z14). */
  tile?: { z: number; x: number; y: number };
};

const Z = 14;
/** Rayon chargé autour du joueur (m) : couvre le décor (immeubles à 750 m) et la mini-carte. */
const AROUND = 900;
/** Rayon chargé autour du point visé devant le joueur (m). */
const AHEAD = 400;
const MAX_TILES = 6;
const PARALLEL = 2;

type Tile = { z: number; x: number; y: number; layers: Map<string, MapFeature[]>; done: boolean };

export class TileStore {
  /** Augmente à chaque nouvelle tuile complète : les calques comparent pour savoir s'ils doivent se refaire. */
  version = 0;
  private readonly tiles = new Map<string, Tile>();
  private readonly pending = new Set<string>();
  private readonly failed = new Map<string, number>();
  private readonly listeners: Array<(tile: { z: number; x: number; y: number }) => void> = [];
  private template: string | null = null;
  private worker: Worker | null = null;
  private cache = new Map<string, MapFeature[]>();
  private cacheVersion = -1;
  private wanted: string[] = [];

  constructor(private readonly map: MlMap) {
    try {
      this.worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<TileLayerMessage | TileErrorMessage>) => this.receive(e.data);
    } catch (err) {
      console.warn('[IRL] Préchargement des tuiles indisponible, la carte seule fournit les données.', err);
    }
  }

  /** Vrai dès qu'au moins une tuile est prête : sinon on retombe sur les tuiles de MapLibre. */
  get active(): boolean {
    return this.version > 0;
  }

  onTile(fn: (tile: { z: number; x: number; y: number }) => void): void {
    this.listeners.push(fn);
  }

  /** Vrai si la tuile qui contient ce point est chargée (ou si le préchargement est indisponible). */
  covers(p: LngLat): boolean {
    if (!this.worker || !this.template) return true;
    const [x, y] = tileOf(p);
    return !!this.tiles.get(`${Z}/${x}/${y}`)?.done;
  }

  /** À appeler à chaque image : position du joueur et point où il sera dans quelques secondes. */
  update(center: LngLat, ahead: LngLat = center): void {
    if (!this.worker) return;
    if (!this.template) {
      const tiles = (this.map.getSource('osm') as { tiles?: string[] } | undefined)?.tiles;
      if (!tiles?.length) return;
      this.template = tiles[0];
    }
    const want: string[] = [];
    const add = (k: string) => { if (!want.includes(k)) want.push(k); };
    // Tuile du joueur d'abord, puis celles de la trajectoire, puis le reste du cercle.
    const [px, py] = tileOf(center);
    add(`${Z}/${px}/${py}`);
    for (const k of tilesAround(ahead, AHEAD)) add(k);
    for (const k of tilesAround(center, AROUND)) add(k);
    this.wanted = want;
    const now = performance.now();
    for (const key of want) {
      if (this.pending.size >= PARALLEL) break;
      if (this.tiles.has(key) || this.pending.has(key) || (this.failed.get(key) ?? 0) > now) continue;
      const [z, x, y] = key.split('/').map(Number);
      this.pending.add(key);
      const url = this.template.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));
      this.worker.postMessage({ key, url, z, x, y });
    }
    // Garder la mémoire raisonnable : on oublie les tuiles les plus loin.
    if (this.tiles.size > MAX_TILES) {
      const far = [...this.tiles.keys()].filter((k) => !want.includes(k));
      for (const k of far.slice(0, this.tiles.size - MAX_TILES)) this.tiles.delete(k);
      this.cacheVersion = -1;
    }
  }

  /** Toutes les entités d'une couche dans les tuiles chargées (ou, à défaut, dans celles de la carte). */
  features(layer: string): MapFeature[] {
    if (!this.active) return this.map.querySourceFeatures('osm', { sourceLayer: layer }) as unknown as MapFeature[];
    if (this.cacheVersion !== this.version) {
      this.cache.clear();
      this.cacheVersion = this.version;
    }
    let list = this.cache.get(layer);
    if (!list) {
      list = [];
      for (const t of this.tiles.values()) if (t.done) for (const f of t.layers.get(layer) ?? []) list.push(f);
      this.cache.set(layer, list);
    }
    return list;
  }

  private receive(msg: TileLayerMessage | TileErrorMessage): void {
    if ('error' in msg) {
      this.pending.delete(msg.key);
      this.failed.set(msg.key, performance.now() + 10_000);
      console.warn('[IRL] Tuile non chargée', msg.key, msg.error);
      return;
    }
    const [z, x, y] = msg.key.split('/').map(Number);
    let tile = this.tiles.get(msg.key);
    if (!tile) {
      tile = { z, x, y, layers: new Map(), done: false };
      this.tiles.set(msg.key, tile);
    }
    const id = { z, x, y };
    for (const f of msg.features) (f as MapFeature).tile = id;
    if (msg.layer) tile.layers.set(msg.layer, msg.features);
    if (!msg.last) return;
    tile.done = true;
    this.pending.delete(msg.key);
    this.version++;
    for (const fn of this.listeners) fn(id);
    // La tuile n'est peut-être plus utile (le joueur a filé) : elle reste jusqu'au prochain ménage.
    if (!this.wanted.includes(msg.key) && this.tiles.size > MAX_TILES) this.tiles.delete(msg.key);
  }
}

function tileOf(p: LngLat): [number, number] {
  const m = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
  const n = 2 ** Z;
  return [Math.floor(m.x * n), Math.floor(m.y * n)];
}

function tilesAround(p: LngLat, meters: number): string[] {
  const m = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
  const r = meters * m.meterInMercatorCoordinateUnits();
  const n = 2 ** Z;
  const out: string[] = [];
  for (let x = Math.floor((m.x - r) * n); x <= Math.floor((m.x + r) * n); x++)
    for (let y = Math.floor((m.y - r) * n); y <= Math.floor((m.y + r) * n); y++) {
      // Coin de tuile le plus proche dans le cercle ?
      const cx = Math.max(x / n, Math.min(m.x, (x + 1) / n)), cy = Math.max(y / n, Math.min(m.y, (y + 1) / n));
      if (Math.hypot(cx - m.x, cy - m.y) <= r) out.push(`${Z}/${x}/${y}`);
    }
  return out;
}

/** Magasin partagé par le décor, les rues, la mini-carte et les commerces. */
let shared: TileStore | null = null;
export function setTileStore(store: TileStore): void {
  shared = store;
}
export function tileStore(): TileStore | null {
  return shared;
}
/** Entités d'une couche OSM : préchargées si possible, sinon celles affichées par la carte. */
export function sourceFeatures(map: MlMap, layer: string): MapFeature[] {
  return shared ? shared.features(layer) : (map.querySourceFeatures('osm', { sourceLayer: layer }) as unknown as MapFeature[]);
}

/** Vrai si la tuile touche le cercle de `meters` autour du point. */
export function tileNear(t: { z: number; x: number; y: number }, p: LngLat, meters: number): boolean {
  const m = maplibregl.MercatorCoordinate.fromLngLat([p.lng, p.lat], 0);
  const r = meters * m.meterInMercatorCoordinateUnits();
  const n = 2 ** t.z;
  const cx = Math.max(t.x / n, Math.min(m.x, (t.x + 1) / n)), cy = Math.max(t.y / n, Math.min(m.y, (t.y + 1) / n));
  return Math.hypot(cx - m.x, cy - m.y) <= r;
}

/**
 * Tri rapide avant tout calcul : vrai si l'emprise de l'entité passe à moins de `meters` du point.
 * (Une tuile entière contient des milliers d'immeubles ; seuls ceux du quartier comptent.)
 */
export function featureNear(f: MapFeature, p: LngLat, meters: number): boolean {
  const b = f.bbox;
  if (!b) return true;
  const kx = 111320 * Math.cos((p.lat * Math.PI) / 180);
  const dx = (Math.max(b[0], Math.min(p.lng, b[2])) - p.lng) * kx;
  const dy = (Math.max(b[1], Math.min(p.lat, b[3])) - p.lat) * 111320;
  return dx * dx + dy * dy <= meters * meters;
}
