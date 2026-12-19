import type { StyleSpecification } from 'maplibre-gl';

/**
 * Palette "coucher de soleil" : la direction artistique du jeu.
 * Centralisée ici pour pouvoir l'ajuster ou la faire varier selon l'heure plus tard.
 */
export const palette = {
  ground: '#f3c6d3',
  landuse: '#ecb6cc',
  park: '#c9a7e0',
  water: '#7b8ee8',
  roadMinor: '#fff6ee',
  roadMajor: '#ffe0b8',
  roadEdge: '#c46aa0',
  buildingLow: '#f2a7c3',
  buildingMid: '#d892d6',
  buildingHigh: '#9b7fd4',
  label: '#6b3f8c',
  skyTop: '#a77ad6',
  horizon: '#ffb38a',
  fog: '#f7a6c0',
};

/**
 * Style de carte maison, ambiance "ville au coucher du soleil".
 * Données : OpenStreetMap via OpenFreeMap (gratuit, sans clé, schéma OpenMapTiles).
 * Garder l'attribution OSM visible : c'est une obligation de la licence.
 */
export const sunsetCityStyle: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sky: {
    'sky-color': palette.skyTop,
    'horizon-color': palette.horizon,
    'fog-color': palette.fog,
    'sky-horizon-blend': 0.6,
    'horizon-fog-blend': 0.7,
    'fog-ground-blend': 0.4,
  },
  light: { anchor: 'map', color: '#ffd9c2', intensity: 0.45, position: [1.3, 250, 35] },
  sources: {
    osm: {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a> · <a href="https://openfreemap.org" target="_blank">OpenFreeMap</a>',
    },
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': palette.ground } },
    { id: 'landuse', type: 'fill', source: 'osm', 'source-layer': 'landuse', paint: { 'fill-color': palette.landuse } },
    { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', paint: { 'fill-color': palette.park } },
    { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': palette.water } },
    {
      id: 'roads-edge',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service', 'primary', 'secondary', 'tertiary', 'trunk', 'motorway']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadEdge,
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 13, 2.5, 20, 34],
      },
    },
    {
      id: 'roads-minor',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'service']]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.roadMinor,
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 13, 1.2, 20, 24],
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
        'line-color': palette.roadMajor,
        'line-width': ['interpolate', ['exponential', 2], ['zoom'], 13, 1.8, 20, 30],
      },
    },
    {
      id: 'paths',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]],
      paint: { 'line-color': '#fff7f0', 'line-opacity': 0.5, 'line-dasharray': [2, 1.5], 'line-width': 1.5 },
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
          0, palette.buildingLow,
          25, palette.buildingMid,
          70, palette.buildingHigh,
        ],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.8,
        'fill-extrusion-vertical-gradient': true,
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
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-letter-spacing': 0.05,
      },
      paint: { 'text-color': palette.label, 'text-halo-color': '#fff1e6', 'text-halo-width': 1.5 },
    },
  ],
};
