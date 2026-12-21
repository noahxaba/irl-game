// Profil CPU du fil principal pendant la course (top des fonctions).
const fs = require('fs');
module.exports = async function profile(page, ms) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Profiler.start');
  await page.waitForTimeout(ms);
  const { profile } = await cdp.send('Profiler.stop');
  const self = new Map(), byId = new Map(profile.nodes.map(n => [n.id, n]));
  const dt = {}; profile.samples.forEach((id, i) => dt[id] = (dt[id] || 0) + (profile.timeDeltas[i] || 0));
  let total = 0;
  for (const n of profile.nodes) { const t = (dt[n.id] || 0) / 1000; total += t; const cf = n.callFrame; const k = `${cf.functionName || '(anon)'} ${cf.url.split('/').pop()}:${cf.lineNumber}`; self.set(k, (self.get(k) || 0) + t); }
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${v.toFixed(0).padStart(6)}ms ${k}`);
  console.log('total sampled', total.toFixed(0), 'ms\n' + top.join('\n'));
  fs.writeFileSync(require('path').join(__dirname, 'last.cpuprofile'), JSON.stringify(profile));
};
