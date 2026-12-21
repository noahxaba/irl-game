/// <reference lib="webworker" />
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';

/**
 * Fil de travail : télécharge une tuile de données OSM (z14) et la décode en GeoJSON,
 * sans bloquer l'image du jeu. Les couches arrivent une par une pour étaler la réception.
 */

const LAYERS = ['transportation', 'building', 'landuse', 'park', 'water', 'poi'];
/** Seuls les attributs utilisés par le jeu sont gardés : moins de mémoire sur le téléphone. */
const KEEP = new Set(['class', 'subclass', 'brunnel', 'render_height', 'render_min_height', 'hide_3d', 'colour', 'name', 'name:fr']);

export type TileRequest = { key: string; url: string; z: number; x: number; y: number };
export type TileLayerMessage = {
  key: string;
  layer: string;
  features: Array<{ type: 'Feature'; id?: number | string; properties: Record<string, unknown>; geometry: GeoJSON.Geometry; bbox: [number, number, number, number] }>;
  last: boolean;
};
export type TileErrorMessage = { key: string; error: string };

function bboxOf(g: GeoJSON.Geometry): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: unknown): void => {
    const a = c as number[] | unknown[];
    if (typeof a[0] === 'number') {
      const [x, y] = a as number[];
      if (x < w) w = x;
      if (x > e) e = x;
      if (y < s) s = y;
      if (y > n) n = y;
    } else for (const b of a) walk(b);
  };
  if ('coordinates' in g) walk(g.coordinates);
  return [w, s, e, n];
}

self.onmessage = async (ev: MessageEvent<TileRequest>) => {
  const { key, url, z, x, y } = ev.data;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tile = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())));
    const present = LAYERS.filter((l) => tile.layers[l]);
    if (!present.length) self.postMessage({ key, layer: '', features: [], last: true } satisfies TileLayerMessage);
    present.forEach((name, i) => {
      const layer = tile.layers[name];
      const features: TileLayerMessage['features'] = [];
      for (let k = 0; k < layer.length; k++) {
        const f = layer.feature(k).toGeoJSON(x, y, z);
        const properties: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(f.properties ?? {})) if (KEEP.has(k)) properties[k] = v;
        features.push({ type: 'Feature', id: f.id, properties, geometry: f.geometry, bbox: bboxOf(f.geometry) });
      }
      self.postMessage({ key, layer: name, features, last: i === present.length - 1 } satisfies TileLayerMessage);
    });
  } catch (err) {
    self.postMessage({ key, error: String(err) } satisfies TileErrorMessage);
  }
};
