// Lance le jeu construit avec des tuiles synthétiques, fait courir le joueur et mesure.
const { chromium } = require('playwright');
const { tile } = require('./tiles.cjs');
const PAGE = process.argv[2] || 'https://localhost:4173/';
const SECONDS = Number(process.argv[3] || 30);
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  let tiles = 0;
  await ctx.route('https://tiles.openfreemap.org/**', async (route) => {
    const u = new globalThis.URL(route.request().url());
    if (u.pathname === '/planet') return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ tilejson: '3.0.0', tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'], minzoom: 0, maxzoom: 14, vector_layers: ['building','transportation','transportation_name','landuse','park','water','poi'].map(id => ({ id, fields: {} })) }) });
    const m = u.pathname.match(/\/(\d+)\/(\d+)\/(\d+)\.pbf$/);
    if (m) { tiles++; (global.reqs ??= []).push(m.slice(1).join('/')); await new Promise(r => setTimeout(r, 120)); return route.fulfill({ contentType: 'application/x-protobuf', headers: { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=86400' }, body: tile(+m[1], +m[2], +m[3]) }); }
    return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' });
  });
  await ctx.addInitScript(() => {
    localStorage.setItem('irl.appearance.v1', JSON.stringify({ name: 'Test' }));
    window.__long = []; window.__frames = [];
    new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' || m.text().includes('[perf]')) console.log('console:', m.text().slice(0, 200)); });
  await page.goto(PAGE + '?hero=simple');
  await page.waitForSelector('.irl-primary', { timeout: 60000 });
  await page.waitForTimeout(4000);
  await page.click('.irl-primary');
  await page.waitForTimeout(3000);
  const prof = process.env.PROF ? require('./prof.cjs')(page, SECONDS*1000) : null;
  const result = await page.evaluate(async (seconds) => {
    const irl = window.__irl;
    const timings = {};
    const wrap = (obj, name, label) => { const f = obj[name].bind(obj); obj[name] = (...a) => { const t = performance.now(); const r = f(...a); (timings[label] ??= []).push(Math.round(performance.now() - t)); return r; }; };
    if (irl.decor.rebuild) wrap(irl.decor, 'rebuild', 'decor');
    if (irl.decor.step) wrap(irl.decor, 'step', 'decorStep');
    wrap(irl.roads, 'rebuild', 'roads');
    const p = irl.player;
    p.update = function (dt) { const v = 11; this.position = { lng: this.position.lng + v * dt / (111320 * Math.cos(this.position.lat * Math.PI / 180)), lat: this.position.lat + 0.3 * v * dt / 111320 }; this.velocity.east = v; this.velocity.north = .3 * v; this.heading = 73; this.speed = v; };
    window.__long.length = 0;
    const margins = []; const decor = irl.decor;
    const sampler = setInterval(() => { const o = decor.origin; if (!o) return; const pl = irl.player.position; const k = 111320 * Math.cos(pl.lat * Math.PI / 180); const east = (pl.lng - o.lng) * k, north = (pl.lat - o.lat) * 111320; const dir = [Math.sin(73 * Math.PI / 180), Math.cos(73 * Math.PI / 180)]; margins.push(Math.round(252 - (east * dir[0] + north * dir[1]))); }, 250);
    const frames = []; let last = performance.now();
    await new Promise(res => { const t0 = performance.now(); const f = (now) => { frames.push(now - last); last = now; if (now - t0 < seconds * 1000) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
    frames.sort((a, b) => a - b);
    const q = k => Math.round(frames[Math.floor(frames.length * k)]);
    const st = timings.decorStep || []; timings.decorStep = { n: st.length, max: Math.max(...st), over8: st.filter(x => x > 8).length, total: st.reduce((a, b) => a + b, 0) }; clearInterval(sampler); return { margin: { min: Math.min(...margins), avg: Math.round(margins.reduce((a, b) => a + b, 0) / margins.length) }, timings, longTasks: window.__long, frames: frames.length, p50: q(.5), p95: q(.95), max: q(.999) };
  }, SECONDS);
  await prof;
  console.log('verts', await page.evaluate(() => window.__irl.decor.buildingMesh.geometry.attributes.position.count));
  console.log(JSON.stringify(result));
  console.log('tile requests:', tiles, 'unique:', new Set(global.reqs).size, [...new Set(global.reqs)].filter(k=>k.startsWith('14')).join(' '));
  await page.screenshot({ path: require('path').join(__dirname, 'course.jpg'), quality: 70 });
  await browser.close();
})();
