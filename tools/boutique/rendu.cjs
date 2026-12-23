/**
 * Refait les images des cartes de la boutique (public/ui/boutique/<article>.webp).
 *   npx vite --port 5173      (dans un autre terminal)
 *   node tools/boutique/rendu.cjs [article…]
 * Demande Playwright (Chromium) et Python avec Pillow. Les images sont rendues en double taille puis réduites.
 */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), os = require('os');
const { execFileSync } = require('child_process');

const hips = { upperarm_l: [0.3, 0, 0.55], lowerarm_l: [-0.35, 0, -1.5], upperarm_r: [0.3, 0, -0.55], lowerarm_r: [-0.35, 0, 1.5] };
const stand = { thigh_l: [0, 0, -0.1], thigh_r: [0, 0, 0.1] };
const salute = { upperarm_r: [0, 0.1, -1.15], lowerarm_r: [-0.35, 0, -2.15] };
const wave = { upperarm_r: [0, 0.1, -1.2], lowerarm_r: [-0.2, 0, -1.35], upperarm_l: hips.upperarm_l, lowerarm_l: hips.lowerarm_l };
const crossed = { upperarm_l: [-0.5, 0, 0.1], lowerarm_l: [-0.9, 0, -1.25], upperarm_r: [-0.45, 0, -0.1], lowerarm_r: [-0.75, 0, 1.25] };
// Cadrage : distance, hauteur de caméra, point visé ; corps coupé aux genoux comme sur une affiche.
const three = { dist: 3.45, y: 1.36, look: 1.2 };
// Accessoires : cartes couchées.
const wide = { w: 960, h: 860 };
const bust = { dist: 1.75, y: 1.78, look: 1.69 };
const SHOTS = {
  'pere-noel': { person: 'm05', gear: { tenue: 'pere-noel:0' }, yaw: 0.22, ...three, dist: 3.65, look: 1.2, pose: { ...stand, ...hips } },
  'casse-noisette': { person: 'm06', gear: { tenue: 'casse-noisette:0' }, yaw: 0.2, ...three, dist: 4.0, look: 1.3, pose: { ...stand, ...salute } },
  lutin: { person: 'f13', gear: { tenue: 'lutin:0' }, yaw: -0.2, ...three, dist: 4.0, look: 1.27, height: 1.7, pose: { ...stand, ...wave } },
  bonhomme: { person: 'm02', gear: { tenue: 'bonhomme:0' }, yaw: 0.25, ...three, dist: 3.7, look: 1.25, pose: { ...stand, ...hips } },
  'pull-moche': { person: 'm04', gear: { tenue: 'pull-moche:0' }, yaw: 0.2, ...three, dist: 3.3, look: 1.28, pose: { ...stand, ...hips } },
  hotte: { person: 'm05', gear: { tenue: 'pere-noel:0', dos: 'hotte:0' }, yaw: 2.35, ...wide, dist: 2.35, y: 1.65, look: 1.45, x: -0.14 },
  sucre: { person: 'f02', gear: { tenue: 'bitume:0', dos: 'sucre:0' }, yaw: 2.75, ...wide, dist: 2.5, y: 1.5, look: 1.34 },
  renne: { person: 'f03', gear: { tete: 'renne:0' }, yaw: 0.25, ...bust, ...wide, dist: 1.5, look: 1.74 },
  'bonnet-noel': { person: 'm04', gear: { tete: 'bonnet-noel:0' }, yaw: -0.3, ...bust, ...wide, dist: 1.35, look: 1.72 },
  ultraviolet: { person: 'm12', gear: { tenue: 'ultraviolet:0' }, yaw: 0.2, ...three, pose: { ...stand, ...hips } },
  minuit: { person: 'm09', gear: { tenue: 'minuit:0' }, yaw: -0.25, ...three, pose: { ...stand, ...hips } },
  grenat: { person: 'f12', gear: { tenue: 'grenat:0' }, yaw: 0.25, ...three, pose: { ...stand, ...hips } },
  bitume: { person: 'm08', gear: { tenue: 'bitume:0' }, yaw: 0.25, ...three, pose: { ...stand, ...hips } },
  riviera: { person: 'f15', gear: { tenue: 'riviera:0' }, yaw: -0.2, ...three, pose: { ...stand, ...hips } },
  lagune: { person: 'f01', gear: { tenue: 'lagune:0' }, yaw: 0.2, ...three, pose: { ...stand, ...hips } },
};

(async () => {
  const only = process.argv.slice(2);
  const out = path.join(__dirname, '../../public/ui/boutique'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boutique-'));
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  page.on('pageerror', (e) => console.error(e.message));
  await page.goto('https://localhost:5173/tools/boutique/rendu.html');
  await page.waitForFunction(() => window.__shoot);
  for (const [id, shot] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(id)) continue;
    const url = await page.evaluate((s) => window.__shoot(s), { w: 960, h: 1240, ...shot });
    const png = path.join(tmp, id + '.png'), webp = path.join(out, id + '.webp');
    fs.writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
    execFileSync('python3', ['-I', '-c', 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGBa").resize((480,int(sys.argv[3])),Image.LANCZOS).convert("RGBA").save(sys.argv[2],quality=80,alpha_quality=85,method=6)', png, webp, String(Math.round((480 * (shot.h ?? 1240)) / 960))]);
    console.log(id, Math.round(fs.statSync(webp).size / 1024) + ' Ko');
  }
  await browser.close();
  fs.rmSync(tmp, { recursive: true });
})();
