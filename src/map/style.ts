import type { StyleSpecification } from 'maplibre-gl';

/**
 * Style de carte maison, ambiance "ville de nuit".
 * Données : OpenStreetMap via OpenFreeMap (gratuit, sans clé, schéma OpenMapTiles).
 * Garder l'attribution OSM visible : c'est une obligation de la licence.
 */
export const nightCityStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    osm: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> · <a href="https://openfreemap.org" target="_blank">OpenFreeMap</a>',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#0b0f17' } },
    {
      id: 'landuse',
      type: 'fill',
      source: 'osm',
      'source-layer': 'landuse',
      paint: { 'fill-color': '#111827' },
    },
    {
      id: 'park',
      type: 'fill',
      source: 'osm',
      'source-layer': 'park',
      paint: { 'fill-color': '#0f2a1f', 'fill-opacity': 0.9 },
    },
    {
      id: 'water',
      type: 'fill',
      source: 'osm',
      'source-layer': 'water',
      paint: { 'fill-color': '#0a2540' },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'path', 'track']]],
      paint: {
        'line-color': '#1f2937',
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 14, 1, 20, 18],
      },
    },
    {
      id: 'roads-major',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': '#374151',
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 2, 20, 40],
      },
    },
    {
      id: 'road-glow',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'secondary', 'trunk', 'motorway']]],
      paint: {
        'line-color': '#f59e0b',
        'line-opacity': 0.35,
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 12, 0.5, 20, 3],
      },
    },
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-extrusion-color': [
          'interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 10],
          0, '#1e293b',
          30, '#273449',
          80, '#3b4a66',
        ],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.92,
      },
    },
    {
      id: 'street-names',
      type: 'symbol',
      source: 'osm',
      'source-layer': 'transportation_name',
      minzoom: 15,
      layout: {
        'symbol-placement': 'line',
        'text-field': ['coalesce', ['get', 'name:fr'], ['get', 'name']],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
      },
      paint: { 'text-color': '#9ca3af', 'text-halo-color': '#0b0f17', 'text-halo-width': 1.5 },
    },
  ],
};
