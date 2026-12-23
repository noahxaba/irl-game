import { RARITIES } from './catalog';

/**
 * Ouverture de l'événement « Noël en ville » : nuit sur les toits, traîneau devant la lune, un cadeau tombe,
 * s'ouvre, et les personnages de la fête en sortent. Uniquement des transformations et des opacités CSS
 * (calculées par la puce graphique) : fluide même sur un petit téléphone.
 */
const INK = '#120e26';
const img = (id: string) => `./ui/boutique/${id}.webp`;

function rng(seed: number) {
  return () => ((seed = Math.imul(seed, 48271) >>> 0) / 4294967296);
}

/** Rangée de toits parisiens enneigés, fenêtres allumées. */
function roofs(base: number, color: string, snow: string, seed: number, k: number): string {
  const r = rng(seed);
  let out = '';
  for (let x = -20; x < 420;) {
    const w = (46 + r() * 40) * k, h = (46 + r() * 60) * k, t = base - h, m = 18 * k;
    out += `<path fill="${color}" d="M${x} ${base + 200}V${t}l${7 * k}-${m}h${w - 14 * k}l${7 * k} ${m}V${base + 200}Z"/>`;
    out += `<path fill="${snow}" d="M${x - 2} ${t}l${7 * k}-${m + 2}h${w - 10 * k}l${7 * k} ${m + 2}q-6 4-11 0q-7 5-13 0q-8 4-14-1Z"/>`;
    const c = x + 8 + r() * (w - 24);
    out += `<path fill="${color}" d="M${c} ${t - m}v-${12 * k}h${9 * k}v${12 * k}Z"/><path fill="${snow}" d="M${c - 1} ${t - m - 11 * k}q${5 * k}-${7 * k} ${11 * k} 0Z"/>`;
    for (let a = x + 8 * k; a < x + w - 10 * k; a += 13 * k) for (let b = t + 9 * k; b < base + 60; b += 17 * k)
      if (r() < 0.4) out += `<rect x="${a.toFixed(1)}" y="${b.toFixed(1)}" width="${5 * k}" height="${9 * k}" rx="1" fill="#ffcf80" opacity="${(0.35 + r() * 0.6).toFixed(2)}"/>`;
    x += w - 1;
  }
  return out;
}

const REINDEER = '<path d="M3 19q5-6 14-5l8-1 4-7 5-1 5 3-1 3-5 1-3 6-2 5 5 6-2 1-7-5-9-1-7 6 1 5-2 0-2-6 4-7-5 3-2 5-2-1 2-6Z"/><path d="M33 5q-4-3-3-8m2 5q-4 0-6-3m9 6q0-5 4-7m-3 4q3 0 5-2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>';
function sleigh(): string {
  const deer = [0, 1, 2].map((i) => `<g class="sh-deer" style="animation-delay:${-i * 0.13}s"><g transform="translate(${92 + i * 44} ${16 - i * 5}) rotate(-6)">${REINDEER}</g></g>`).join('');
  return `<svg class="sh-sleigh" viewBox="0 0 240 60" fill="currentColor" aria-hidden="true">
    <path d="M58 34Q120 24 222 14" fill="none" stroke="currentColor" stroke-width="1.2"/>
    <path d="M6 20q-1 14 6 20h38q12-2 12-18q0-4 4-4q-1-4-6-3q-6 2-7 10q-2 6-10 5q-12-1-14-10Z"/>
    <path d="M2 46q3 4 10 3h46q9 0 12-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M16 45v-6m30 6v-6" stroke="currentColor" stroke-width="2.4"/>
    <path d="M7 22Q4 6 17 6q11 1 9 16Z"/><path d="M36 26q-3-12 4-15q-2-7 4-9l8 2 3 5-5-1q0 3 0 4q7 3 5 14Z"/><circle cx="56" cy="9" r="2"/>
    ${deer}</svg>`;
}

function gift(): string {
  const o = `stroke="${INK}" stroke-width="5" stroke-linejoin="round"`;
  return `<div class="sh-gift"><svg viewBox="0 0 220 230" aria-hidden="true">
    <defs><linearGradient id="sh-box" x2="1"><stop stop-color="#e2364a"/><stop offset=".6" stop-color="#c81d36"/><stop offset="1" stop-color="#8f1530"/></linearGradient>
    <linearGradient id="sh-rib" x2="0" y2="1"><stop stop-color="#ffe9a8"/><stop offset="1" stop-color="#f0a93a"/></linearGradient></defs>
    <path d="M24 98H196L188 222H32Z" fill="url(#sh-box)" ${o}/>
    <path d="M50 120l8 8m0-8l-8 8M150 150l8 8m0-8l-8 8M62 184l8 8m0-8l-8 8M160 192l8 8m0-8l-8 8M148 112l6 6m0-6l-6 6" stroke="#ffd9d2" stroke-width="4" stroke-linecap="round" opacity=".75"/>
    <path d="M92 98h36v124H92Z" fill="url(#sh-rib)" ${o}/>
    <g class="sh-lid"><path d="M12 64H208V104H12Z" fill="url(#sh-box)" ${o}/><path d="M90 64h40v40H90Z" fill="url(#sh-rib)" ${o}/>
      <path d="M110 62Q58 58 48 30Q52 4 82 16Q104 28 110 62Q116 28 138 16Q168 4 172 30Q162 58 110 62Z" fill="url(#sh-rib)" ${o}/>
      <path d="M106 56Q80 48 70 32Q82 24 106 56M114 56Q140 48 150 32Q138 24 114 56Z" fill="#c9782a"/>
      <circle cx="110" cy="58" r="12" fill="#ffd36e" ${o}/></g>
  </svg></div>`;
}

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Joue l'ouverture par-dessus la boutique ; un toucher la passe. La promesse se termine quand la place est libre. */
export function playNoelIntro(root: HTMLElement): Promise<void> {
  // On attend que les trois images soient décodées : aucune saccade au moment où elles surgissent.
  const cast = ['pere-noel', 'casse-noisette', 'lutin'].map((id) => { const i = new Image(); i.src = img(id); i.alt = ''; i.className = 'sh-hero sh-' + id; return i; });
  return Promise.race([Promise.all(cast.map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 1500))]).then(() => new Promise<void>((resolve) => {
    const el = document.createElement('div');
    el.className = 'sh-intro' + (reduced() ? ' still' : '');
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', 'Noël en ville : la boutique de fête est ouverte');
    const r = rng(5);
    const sparks = Array.from({ length: 26 }, (_, i) => {
      const a = (i / 26) * Math.PI * 2 + r(), d = 34 + r() * 46, c = ['#ffd36e', '#fff6e0', '#ff5f6d', RARITIES.rare.color, '#7be0a8'][i % 5];
      return `<i style="--x:${(Math.cos(a) * d).toFixed(0)}vmin;--y:${(Math.sin(a) * d - 12).toFixed(0)}vmin;--r:${(r() * 720).toFixed(0)}deg;--c:${c};--s:${(0.6 + r() * 0.9).toFixed(2)}"></i>`;
    }).join('');
    let k = 0;
    const title = ['NOËL', 'EN VILLE'].map((line) => `<b>${[...line].map((c) => (c === ' ' ? ' ' : `<em style="--i:${k++}">${c}</em>`)).join('')}</b>`).join('');
    el.innerHTML = `
      <div class="sh-sky"><b class="sh-moon"></b>${sleigh()}</div>
      <svg class="sh-roofs far" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${roofs(170, '#4a3a78', '#a99bd8', 11, 0.9)}</svg>
      <svg class="sh-roofs near" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">${roofs(235, '#261d4a', '#e6e2ff', 31, 1.25)}</svg>
      <div class="sh-snowfall"></div><div class="sh-snowfall near"></div>
      <div class="sh-rays"></div><div class="sh-flash"></div>
      <div class="sh-cast"></div>
      ${gift()}<div class="sh-sparks">${sparks}</div>
      <div class="sh-title"><span>L’événement</span><h2>${title}</h2><p>Jusqu’au 6 janvier</p></div>
      <div class="sh-wipe"></div><button class="sh-skip">Passer</button>`;
    el.querySelector('.sh-cast')!.append(cast[1], cast[2], cast[0]);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      el.classList.add('out');
      resolve();
      window.setTimeout(() => el.remove(), 650);
    };
    const timer = window.setTimeout(end, reduced() ? 1600 : 5600);
    el.addEventListener('click', end);
    root.append(el);
  }));
}
