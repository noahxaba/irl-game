// Tuiles vectorielles synthétiques à densité « Paris » (pour mesurer sans accès à OpenFreeMap).
const geojsonvt = require('geojson-vt');
const vtpbf = require('vt-pbf');
const lon = (x, z) => x / 2 ** z * 360 - 180;
const lat = (y, z) => { const n = Math.PI - 2 * Math.PI * y / 2 ** z; return 180 / Math.PI * Math.atan(Math.sinh(n)); };
function rnd(s) { const v = Math.sin(s * 127.1) * 43758.5453; return v - Math.floor(v); }
const cache = new Map();
function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  const w = lon(x, z), e = lon(x + 1, z), n = lat(y, z), s = lat(y + 1, z);
  const mLng = 111320 * Math.cos(n * Math.PI / 180), mLat = 111320;
  const L = { building: [], transportation: [], landuse: [], park: [], water: [], poi: [] };
  const block = z >= 14 ? 110 : 110 * 2 ** (14 - z);
  const nx = Math.round((e - w) * mLng / block), ny = Math.round((n - s) * mLat / block);
  const dl = (e - w) / nx, dt = (n - s) / ny;
  let id = x * 1e6 + y * 1e3;
  for (let i = 0; i <= nx; i++) L.transportation.push({ type: 'Feature', properties: { class: i % 4 ? 'minor' : 'primary' }, geometry: { type: 'LineString', coordinates: [[w + i * dl, s], [w + i * dl, n]] } });
  for (let j = 0; j <= ny; j++) L.transportation.push({ type: 'Feature', properties: { class: j % 4 ? 'minor' : 'secondary' }, geometry: { type: 'LineString', coordinates: [[w, s + j * dt], [e, s + j * dt]] } });
  L.landuse.push({ type: 'Feature', properties: { class: 'residential' }, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } });
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const bx = w + i * dl, by = s + j * dt, r = rnd(x * 977 + y * 131 + i * 31 + j * 7);
    const m = 14 / mLng, mm = 14 / mLat; // retrait de 14 m (rue + trottoir)
    const x0 = bx + m, x1 = bx + dl - m, y0 = by + mm, y1 = by + dt - mm;
    if (r < 0.08) { L.park.push({ type: 'Feature', properties: { class: 'park' }, geometry: { type: 'Polygon', coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]] } }); continue; }
    // Îlot haussmannien : immeubles mitoyens en périmètre, ~12 m de profondeur.
    const d = 13 / mLng, dd = 13 / mLat, k = 5;
    const sx = (x1 - x0) / k, sy = (y1 - y0) / k;
    const push = (a, b, c, e2) => L.building.push({ type: 'Feature', id: ++id, properties: { render_height: 15 + Math.floor(rnd(id) * 4) * 3, render_min_height: 0 }, geometry: { type: 'Polygon', coordinates: [[[a, b], [c, b], [c, e2], [a, e2], [a, b]]] } });
    for (let t = 0; t < k; t++) { push(x0 + t * sx, y0, x0 + (t + 1) * sx, y0 + dd); push(x0 + t * sx, y1 - dd, x0 + (t + 1) * sx, y1); }
    for (let t = 1; t < k - 1; t++) { push(x0, y0 + t * sy, x0 + d, y0 + (t + 1) * sy); push(x1 - d, y0 + t * sy, x1, y0 + (t + 1) * sy); }
    if (r > 0.6) L.poi.push({ type: 'Feature', properties: { class: 'cafe', name: 'Café ' + id }, geometry: { type: 'Point', coordinates: [x0 + 2 / mLng, y0 + sy / 2] } });
  }
  const layers = {};
  for (const [name, feats] of Object.entries(L)) {
    const idx = geojsonvt({ type: 'FeatureCollection', features: feats }, { maxZoom: z, indexMaxZoom: z, extent: 4096, buffer: 64, tolerance: 0 });
    layers[name] = idx.getTile(z, x, y) || { features: [] };
  }
  const buf = Buffer.from(vtpbf.fromGeojsonVt(layers, { version: 2 }));
  cache.set(key, buf);
  return buf;
}
module.exports = { tile };
