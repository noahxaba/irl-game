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
  roadMinor: '#8f6c9e',
  roadMajor: '#7d5c93',
  roadEdge: '#c46aa0',
  buildingLow: '#f2a7c3',
  buildingMid: '#d892d6',
  buildingHigh: '#9b7fd4',
  sidewalk: '#f9dcd9',
  marking: '#fffaf2',
  path: '#f6e4dc',
  roofLow: '#c77fb4',
  roofMid: '#a873c4',
  roofHigh: '#7d62b8',
  label: '#6b3f8c',
  skyTop: '#a77ad6',
  horizon: '#ffb38a',
  fog: '#f7a6c0',
};

/** Largeur réelle des voies, en mètres, selon la classe OSM (chaussée seule). */
const ROAD_METERS: unknown[] = [
  'match', ['get', 'class'],
  ['motorway', 'trunk'], 18,
  'primary', 14,
  'secondary', 12,
  'tertiary', 10,
  'minor', 7,
  'service', 4.5,
  3,
];

/**
 * Largeur de ligne exprimée en mètres réels (et non en pixels) : la rue garde sa vraie taille à tous les zooms.
 * Approximation à la latitude ~48° (Europe de l'Ouest) ; l'écart reste faible ailleurs pour un rendu stylisé.
 */
function meters(m: number | unknown[], extra = 0): unknown[] {
  const mpp = (z: number) => (78271.5 * 0.67) / 2 ** z; // mètres par pixel (tuiles 512 px)
  const w = typeof m === 'number' ? m + extra : ['+', m, extra];
  return ['interpolate', ['exponential', 2], ['zoom'], 12, ['/', w, mpp(12)], 22, ['/', w, mpp(22)]];
}

const ROADS = ['minor', 'service', 'primary', 'secondary', 'tertiary', 'trunk', 'motorway'];
const MAJOR = ['primary', 'secondary', 'tertiary', 'trunk', 'motorway'];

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
      // Trottoirs : bande claire de chaque côté de la chaussée.
      id: 'sidewalks',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ROADS]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': palette.sidewalk, 'line-width': meters(ROAD_METERS, 5) as never },
    },
    {
      // Bordure de trottoir.
      id: 'roads-edge',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ROADS]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': palette.roadEdge, 'line-width': meters(ROAD_METERS, 0.8) as never },
    },
    {
      id: 'roads',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ROADS]],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['match', ['get', 'class'], ['minor', 'service'], palette.roadMinor, palette.roadMajor] as never,
        'line-width': meters(ROAD_METERS) as never,
      },
    },
    {
      // Lignes de rive (bords de chaussée) sur les grands axes : deux traits fins décalés.
      id: 'road-edge-lines',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      minzoom: 17,
      filter: ['in', ['get', 'class'], ['literal', MAJOR]],
      paint: {
        'line-color': palette.marking,
        'line-opacity': 0.7,
        'line-width': meters(0.18) as never,
        'line-gap-width': meters(ROAD_METERS, -1.4) as never,
      },
    },
    {
      // Places et rues piétonnes (surfaces) : dallage clair.
      id: 'pedestrian-areas',
      type: 'fill',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['==', ['geometry-type'], 'Polygon'],
      paint: { 'fill-color': palette.path },
    },
    {
      id: 'paths',
      type: 'line',
      source: 'osm',
      'source-layer': 'transportation',
      filter: ['all', ['in', ['get', 'class'], ['literal', ['path', 'track']]], ['!=', ['get', 'brunnel'], 'tunnel'], ['!=', ['geometry-type'], 'Polygon']],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': palette.path,
        // Rue piétonne : largeur d'une vraie rue ; sentier : 2,2 m.
        'line-width': meters(['match', ['get', 'subclass'], 'pedestrian', 9, 'cycleway', 3, 2.2]) as never,
      },
    },
    {
      // Emprise au sol des immeubles (vue de loin). Les immeubles en 3D proches sont dessinés par le jeu (buildings.ts).
      id: 'buildings-footprint',
      type: 'fill',
      source: 'osm',
      'source-layer': 'building',
      minzoom: 13,
      paint: { 'fill-color': palette.roofMid, 'fill-opacity': 0.85 },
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
