// Écran titre de Noël : Paris sous la neige à la tombée du jour, un grand sapin
// sur la place et deux personnages du jeu en tenue de fête, en peinture cel-shading.
// Tout est dessiné ici (SVG), dans le même repère portrait 480 × 1000 que l'affiche
// habituelle ; le décor déborde à gauche et à droite pour les écrans plus larges.

const INK = '#1b1433';

/** Période de Noël (1er décembre au 6 janvier), forçable avec ?noel=1 ou ?noel=0. */
export function noelSeason(date = new Date()) {
  const forced = new URLSearchParams(location.search).get('noel');
  if (forced === '1' || forced === '0') return forced === '1';
  const m = date.getMonth(), d = date.getDate();
  return m === 11 || (m === 0 && d <= 6);
}

function rng(seed: number) {
  return () => ((seed = Math.imul(seed, 48271) >>> 0) / 4294967296);
}

/** Toits parisiens enneigés : immeubles à mansarde, lucarnes, cheminées, fenêtres allumées. */
function rooftops(base: number, color: string, snow: string, lit: number, seed: number, scale: number) {
  const rand = rng(seed);
  let out = '';
  for (let x = -640; x < 1120;) {
    const w = Math.round((70 + rand() * 70) * scale), h = Math.round((70 + rand() * 90) * scale);
    const top = base - h, roof = Math.round(26 * scale);
    out += `<path fill="${color}" d="M${x} ${base}V${top}h${w}V${base}Z"/>`;
    out += `<path fill="${color}" d="M${x - 3} ${top}l${Math.round(10 * scale)} -${roof}h${w - Math.round(14 * scale)}l${Math.round(10 * scale)} ${roof}Z"/>`;
    out += `<path fill="${snow}" d="M${x - 4} ${top + 1}l${Math.round(10 * scale)} -${roof + 3}h${w - Math.round(12 * scale)}l${Math.round(10 * scale)} ${roof + 3}q-6 5 -12 0q-8 6 -14 0q-9 5 -16 0q-7 4 -12 1Z"/>`;
    // Cheminées.
    for (let c = 0; c < 2; c++) if (rand() < .7) {
      const cx = x + 8 + rand() * (w - 22);
      out += `<rect x="${cx.toFixed(0)}" y="${top - roof - 14 * scale}" width="${10 * scale}" height="${14 * scale}" fill="${color}"/><rect x="${(cx - 2).toFixed(0)}" y="${top - roof - 17 * scale}" width="${14 * scale}" height="${5 * scale}" fill="${snow}"/>`;
    }
    // Lucarnes et fenêtres.
    for (let j = x + 8 * scale; j < x + w - 12 * scale; j += 17 * scale) {
      if (rand() < .5) out += `<rect x="${j.toFixed(0)}" y="${(top - roof * .62).toFixed(0)}" width="${6 * scale}" height="${9 * scale}" fill="#ffc97e" opacity="${lit}"/>`;
      for (let k = top + 10 * scale; k < base - 12 * scale; k += 22 * scale)
        if (rand() < .42) out += `<rect x="${j.toFixed(0)}" y="${k.toFixed(0)}" width="${7 * scale}" height="${12 * scale}" fill="#ffc97e" opacity="${(lit * (.55 + .45 * rand())).toFixed(2)}"/>`;
    }
    x += w + Math.round(rand() * 6);
  }
  return out;
}

/** Sapin de la place : étages festonnés, neige sur les branches, guirlandes et boules. */
function tree() {
  let out = '<rect x="228" y="700" width="24" height="70" fill="#3b2230"/>';
  const tiers = [[392, 58, 465], [440, 84, 530], [500, 112, 600], [566, 140, 672], [640, 168, 752]];
  tiers.forEach(([top, half, bottom], i) => {
    const l = 240 - half, r = 240 + half;
    let edge = '';
    for (let k = 0; k <= 6; k++) {
      const x = r - (k * (r - l)) / 6;
      edge += `L${x.toFixed(0)} ${bottom + (k % 2 ? -10 : 0)}`;
    }
    out += `<path d="M240 ${top - 48}${edge.replace('L', 'L')}Z" fill="${i % 2 ? '#14534a' : '#16604f'}" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;
    out += `<path d="M240 ${top - 48}L${l + 8} ${bottom - 8}L${240 - half * .2} ${bottom - 14}Z" fill="#0d3c3c" opacity=".55"/>`;
    // Neige sur le bord de l'étage.
    let snow = `M${l + 4} ${bottom - 6}`;
    for (let k = 1; k <= 8; k++) {
      const x = l + 4 + (k * (r - l - 8)) / 8;
      snow += `Q${(x - (r - l) / 16).toFixed(0)} ${bottom + 6} ${x.toFixed(0)} ${bottom - 4}`;
    }
    out += `<path d="${snow}L${r - 10} ${bottom - 16}Q240 ${bottom - 30} ${l + 10} ${bottom - 16}Z" fill="#e7eeff" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round"/>`;
  });
  // Guirlandes lumineuses en arc et boules.
  const colors = ['#ffd36e', '#ff5f6d', '#fff3c4', '#7fd8ff', '#ff9e4a'];
  const rand = rng(19);
  for (let s = 0; s < 5; s++) {
    const y = 420 + s * 70, half = 40 + s * 28;
    out += `<path d="M${240 - half} ${y - 10}Q240 ${y + 26} ${240 + half} ${y - 26}" fill="none" stroke="#2c1d28" stroke-width="1.6" opacity=".8"/>`;
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, x = (1 - t) * (1 - t) * (240 - half) + 2 * t * (1 - t) * 240 + t * t * (240 + half);
      const yy = (1 - t) * (1 - t) * (y - 10) + 2 * t * (1 - t) * (y + 26) + t * t * (y - 26);
      const c = colors[(k + s) % 5];
      out += `<circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="7" fill="${c}" opacity=".35"/><circle cx="${x.toFixed(1)}" cy="${yy.toFixed(1)}" r="2.8" fill="${c}"/>`;
    }
  }
  for (let k = 0; k < 16; k++) {
    const t = rand(), y = 380 + t * 350, half = 30 + t * 150;
    const x = 240 + (rand() * 2 - 1) * half * .75;
    out += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(6 + rand() * 4).toFixed(1)}" fill="${['#d9263c', '#f0b43a', '#c3d3ff'][k % 3]}" stroke="${INK}" stroke-width="2"/>`;
  }
  // Étoile au sommet.
  let star = '';
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5, rad = i % 2 ? 11 : 26;
    star += (i ? 'L' : 'M') + (240 + Math.sin(a) * rad).toFixed(1) + ' ' + (338 - Math.cos(a) * rad).toFixed(1);
  }
  out += `<circle cx="240" cy="338" r="70" fill="url(#noel-glow)"/><path d="${star}Z" fill="#ffd86b" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`;
  return out;
}

/** Billets du jeu (monnaie inventée) qui s'envolent du sac. */
function bill(x: number, y: number, r: number, s = 1) {
  return `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><rect x="-17" y="-9" width="34" height="18" rx="2" fill="#bfe8b4" stroke="${INK}" stroke-width="2"/><rect x="-12" y="-5" width="24" height="10" rx="5" fill="none" stroke="#4e9a6a" stroke-width="1.6"/><circle r="3.4" fill="#4e9a6a"/></g>`;
}

/** Bras en deux segments : contour à l'encre, manche, ombre. */
function arm(d: string, color: string, shade: string, width = 30) {
  return `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${width + 7}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="${d}" fill="none" stroke="${shade}" stroke-width="${width * .3}" stroke-linecap="round" stroke-linejoin="round" transform="translate(${width * .28} ${width * .12})" opacity=".8"/>`;
}

/** À gauche : la coursière en doudoune rouge, bonnet à pompon, lanceur à cannes de sucre. */
function courier() {
  const s = `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`;
  return `<g>
    <path d="M78 438Q52 500 66 572L160 572Q176 500 152 438Z" fill="#ff7b67" ${s}/>
    <path d="M40 600Q34 548 74 528L160 526Q196 540 192 598L206 1010H24Z" fill="#d8323f" ${s}/>
    <path d="M118 532Q170 546 188 600L204 1010H140Q150 760 118 532Z" fill="#a51f3b"/>
    <path d="M38 640Q116 664 196 636M32 700Q116 726 200 694M28 762Q116 790 204 754M26 826Q116 856 206 818" fill="none" stroke="#8d1b37" stroke-width="3"/>
    <path d="M114 534V1010" stroke="${INK}" stroke-width="3"/>
    <path d="M66 532Q114 562 168 528Q176 504 160 494Q116 520 74 496Q56 508 66 532Z" fill="#fff2e4" ${s}/>
    <path d="M86 514Q114 532 148 512" fill="none" stroke="#c9c1e8" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="116" cy="468" rx="33" ry="39" fill="#f5c09d" ${s}/>
    <path d="M128 432Q150 450 147 482Q140 500 122 506Q144 480 128 432Z" fill="#de9682"/>
    <path d="M100 461q6-4 12 0M126 459q6-4 11 1" fill="none" stroke="${INK}" stroke-width="3" stroke-linecap="round"/>
    <ellipse cx="107" cy="468" rx="3" ry="4" fill="${INK}"/><ellipse cx="132" cy="467" rx="3" ry="4" fill="${INK}"/>
    <path d="M120 470q2 9-3 12" fill="none" stroke="#b46b5f" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M110 490q9 3 17-1" fill="none" stroke="#8c3b45" stroke-width="3" stroke-linecap="round"/>
    <circle cx="100" cy="480" r="5" fill="#ff8f8f" opacity=".45"/><circle cx="136" cy="479" r="5" fill="#ff8f8f" opacity=".45"/>
    <path d="M82 452Q80 404 118 402Q156 404 152 452Z" fill="#1f7a5c" ${s}/>
    <path d="M118 404Q148 410 150 448L132 448Q134 420 118 404Z" fill="#14563f"/>
    <path d="M78 446Q116 432 156 446L156 464Q116 450 78 464Z" fill="#fff2e4" ${s}/>
    <path d="M86 448V460M96 444V456M106 442V454M116 441V453M126 442V454M136 444V456M146 446V458" stroke="#d9cfe9" stroke-width="2"/>
    <circle cx="120" cy="398" r="15" fill="#fff6ea" ${s}/><circle cx="126" cy="403" r="6" fill="#d8d3ef"/>
    <path d="M80 462Q70 490 78 512Q84 486 92 470Z" fill="#ff7b67" ${s}/>
    ${arm('M60 560Q36 620 66 640L88 584', '#d8323f', '#a51f3b')}
    <g transform="translate(108 600) rotate(-38)">
      <rect x="-150" y="-8" width="118" height="15" rx="4" fill="#2b2445" stroke="${INK}" stroke-width="3"/>
      <rect x="-152" y="-11" width="12" height="21" rx="3" fill="#f2c14e" stroke="${INK}" stroke-width="3"/>
      <rect x="-106" y="2" width="48" height="16" rx="5" fill="#f2c14e" stroke="${INK}" stroke-width="3"/>
      <path d="M-40-16H34L40 10H-40Z" fill="#3c3460" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M-34-11H26" stroke="#7f78b3" stroke-width="3"/>
      <path d="M34-12L118-4L124 26L36 12Z" fill="url(#noel-cane)" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M2 10L16 38H30L22 10Z" fill="#2b2445" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M38-14q-10-14 -20-4q8 8 20 4q4 16 16 10q-4-12-16-10Z" fill="#2fa36b" stroke="${INK}" stroke-width="2.5"/>
    </g>
    ${arm('M172 566Q200 640 150 652L118 632', '#d8323f', '#a51f3b')}
    <circle cx="86" cy="580" r="13" fill="#2b2445" stroke="${INK}" stroke-width="3"/>
    <circle cx="116" cy="630" r="13" fill="#2b2445" stroke="${INK}" stroke-width="3"/>
  </g>`;
}

/** À droite : le masqué au pull de Noël, bonnet rouge et sac de billets sur l'épaule. */
function masked() {
  const s = `stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"`;
  let zigzag = 'M282 648';
  for (let x = 282; x < 450; x += 16) zigzag += 'l8-12l8 12';
  return `<g>
    <path d="M378 478Q372 396 444 386Q520 384 520 470Q516 552 446 566Q392 566 378 478Z" fill="#d6a565" ${s}/>
    <path d="M452 392Q516 396 514 470Q508 540 452 560Q490 500 452 392Z" fill="#a8774a"/>
    <path d="M420 470Q470 450 500 480M410 510Q460 494 504 516" fill="none" stroke="#b9844f" stroke-width="3"/>
    <path d="M400 420Q420 404 446 404" fill="none" stroke="#f2cf96" stroke-width="6" stroke-linecap="round"/>
    ${bill(408, 372, -22)}${bill(450, 350, 16, .9)}${bill(372, 340, -40, .8)}${bill(480, 330, 32, .75)}${bill(430, 312, -8, .7)}
    <path d="M286 604Q284 546 330 530L404 528Q444 542 446 600L458 1010H266Z" fill="#1d6a52" ${s}/>
    <path d="M372 530Q436 540 446 602L458 1010H396Q402 760 372 530Z" fill="#134a3e"/>
    <path d="${zigzag}V676H284Z" fill="#f6efe3" stroke="${INK}" stroke-width="2.5" stroke-linejoin="round"/>
    <path d="M284 664H452" stroke="#d8343f" stroke-width="5" stroke-dasharray="8 8"/>
    <g fill="#f6efe3"><circle cx="310" cy="720" r="4"/><circle cx="350" cy="742" r="4"/><circle cx="400" cy="716" r="4"/><circle cx="430" cy="760" r="4"/><circle cx="330" cy="790" r="4"/><circle cx="380" cy="800" r="4"/></g>
    <path d="M322 534Q360 554 404 532Q406 516 394 512Q362 530 332 512Q318 518 322 534Z" fill="#d8343f" ${s}/>
    <ellipse cx="360" cy="474" rx="34" ry="40" fill="#e8a982" ${s}/>
    <path d="M334 440Q326 470 340 500Q330 474 342 446Z" fill="#c98068"/>
    <path d="M328 476Q360 468 394 476L392 494Q378 530 356 528Q334 520 326 494Z" fill="#26305a" ${s}/>
    <path d="M330 486Q360 478 392 486" fill="none" stroke="#3d4b85" stroke-width="4"/>
    <g fill="#f6efe3"><circle cx="342" cy="500" r="2.6"/><circle cx="360" cy="512" r="2.6"/><circle cx="376" cy="498" r="2.6"/><circle cx="352" cy="492" r="2"/><circle cx="384" cy="490" r="2"/></g>
    <path d="M336 452l16 4M372 456l16-5" stroke="${INK}" stroke-width="4" stroke-linecap="round"/>
    <ellipse cx="346" cy="464" rx="3.2" ry="4" fill="${INK}"/><ellipse cx="376" cy="463" rx="3.2" ry="4" fill="${INK}"/>
    <g transform="translate(0 -14)">
    <path d="M322 450Q322 400 370 396Q414 398 424 430Q446 416 460 452L446 460Q432 440 422 446Q404 438 396 448Z" fill="#d8343f" ${s}/>
    <path d="M396 404Q420 412 424 430L410 446Q404 420 386 404Z" fill="#a51f3b"/>
    <path d="M318 444Q360 432 402 444L402 462Q360 450 318 462Z" fill="#fff2e4" ${s}/>
    <path d="M326 446V458M338 442V455M350 440V453M362 439V452M374 440V453M386 442V455M396 444V457" stroke="#d9cfe9" stroke-width="2"/>
    <circle cx="456" cy="460" r="14" fill="#fff6ea" ${s}/>
    </g>
    ${arm('M430 566Q446 520 410 478', '#1d6a52', '#134a3e')}
    <path d="M392 462Q404 448 420 456L414 470Q400 476 392 462Z" fill="#d42c41" stroke="${INK}" stroke-width="3"/>
    <circle cx="404" cy="472" r="14" fill="#2b2445" stroke="${INK}" stroke-width="3"/>
    ${arm('M300 566Q270 640 300 688', '#1d6a52', '#134a3e')}
    <g transform="translate(300 694) rotate(112)">
      <path d="M-6-9H46V3H18L14 22H-2L2 3H-6Z" fill="#2b2445" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
      <path d="M0-6H42" stroke="#8f88c4" stroke-width="2.5"/>
    </g>
    <circle cx="302" cy="690" r="14" fill="#2b2445" stroke="${INK}" stroke-width="3"/>
  </g>`;
}

export function noelArt() {
  const rand = rng(77);
  let flakes = '';
  for (let i = 0; i < 160; i++) {
    const x = rand() * 1700 - 610, y = rand() * 1000, r = .8 + rand() * rand() * 3.6;
    flakes += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" opacity="${(.4 + rand() * .55).toFixed(2)}"/>`;
  }
  let lamps = '';
  for (const [x, y, k] of [[24, 640, 1], [-120, 650, .9], [456, 640, 1], [620, 652, .9]] as const)
    lamps += `<g transform="translate(${x} ${y}) scale(${k})"><circle cy="-150" r="44" fill="url(#noel-glow)" opacity=".6"/><path d="M-4 0l2-140h4L4 0M-9-150l9-14 9 14Z" fill="#2a2348"/><path d="M-7-150h14l-3 14h-8Z" fill="#ffdf9a"/><path d="M-10-152l10-15 10 15q-10-4-20 0Z" fill="#f2f5ff"/></g>`;
  return `<svg class="irl-art irl-art-noel" aria-hidden="true" viewBox="0 0 480 1000" preserveAspectRatio="xMidYMid meet">
    <defs>
      <linearGradient id="noel-sky" x2="0" y2="1"><stop stop-color="#231f52"/><stop offset=".22" stop-color="#4d3a7e"/><stop offset=".4" stop-color="#a35d97"/><stop offset=".53" stop-color="#f08f9f"/><stop offset=".62" stop-color="#ffc59b"/></linearGradient>
      <linearGradient id="noel-ground" x2="0" y2="1"><stop stop-color="#e9dcf3"/><stop offset=".35" stop-color="#b9a9dc"/><stop offset="1" stop-color="#4d4683"/></linearGradient>
      <radialGradient id="noel-glow"><stop stop-color="#fff1b8"/><stop offset=".4" stop-color="#ffc874" stop-opacity=".5"/><stop offset="1" stop-color="#ff9a5c" stop-opacity="0"/></radialGradient>
      <radialGradient id="noel-sun"><stop stop-color="#ffe7b0"/><stop offset=".5" stop-color="#ffb487" stop-opacity=".55"/><stop offset="1" stop-color="#ff8f9a" stop-opacity="0"/></radialGradient>
      <pattern id="noel-cane" width="18" height="18" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="18" height="18" fill="#fff4ea"/><rect width="8" height="18" fill="#e0283f"/></pattern>
    </defs>
    <rect x="-700" y="-10" width="1880" height="1020" fill="url(#noel-sky)"/>
    <circle cx="300" cy="560" r="300" fill="url(#noel-sun)"/>
    <g fill="#c9a6d6" opacity=".5"><path d="M-200 220q120-30 260-6q80-20 180 4q-160 26-440 2Z"/><path d="M260 300q110-24 230-2q90-12 200 8q-200 18-430-6Z"/></g>
    <g transform="translate(86 590)" fill="#b98bbb" opacity=".75">
      <path d="M-4-330h8l3 40h-14ZM-11-290h22l14 120h-50ZM-25-170h50l40 170h-28q-20-70-37-70t-37 70h-28Z"/>
      <path d="M-30-172h60M-16-290h32" stroke="#efd6ee" stroke-width="4"/>
    </g>
    ${rooftops(600, '#8c5e98', '#f1dcef', .55, 11, .8)}
    ${rooftops(660, '#5d3f7c', '#e6daf6', .85, 5, 1.05)}
    <path d="M-700 650H1180V1010H-700Z" fill="url(#noel-ground)"/>
    <path d="M-700 650Q240 690 1180 650" fill="none" stroke="#fbf2ff" stroke-width="5" opacity=".8"/>
    <ellipse cx="240" cy="770" rx="230" ry="34" fill="#6f5fa4" opacity=".45"/>
    ${lamps}
    ${tree()}
    <g fill="#fff">${flakes}</g>
    <g transform="translate(0 36)">${courier()}${masked()}</g>
  </svg>`;
}

/** Cadre de guirlande de sapin, houx et lumières autour de l'écran. */
export function garland() {
  const inner = `<rect width='60' height='34' fill='#0f3b33'/>
      <g stroke-linecap='round' stroke-width='3'>
        <path d='M0 10l12 8M8 4l10 12M18 22l10-14M26 6l8 14M30 26l12-14M40 6l6 14M44 26l12-12M52 6l8 10M2 26l12-10' stroke='#1f6b4f'/>
        <path d='M4 18l10-6M14 28l8-12M22 14l10 4M34 30l4-14M40 18l10-4M50 24l8 4M2 4l8 6' stroke='#2e8a62'/>
        <path d='M10 12l5 2M28 16l5-3M46 12l4 4' stroke='#e5f1ee' stroke-width='3.5'/>
      </g>
      <circle cx='20' cy='17' r='4' fill='#e3263b' stroke='#1b1433' stroke-width='1.5'/>
      <circle cx='47' cy='22' r='3.4' fill='#ffd36e' stroke='#1b1433' stroke-width='1.5'/>`;
  // La bande verticale est la même tuile transposée (x ↔ y).
  const tile = (vertical: boolean) => `url('data:image/svg+xml,${encodeURIComponent(vertical
    ? `<svg xmlns='http://www.w3.org/2000/svg' width='34' height='60'><g transform='matrix(0 1 1 0 0 0)'>${inner}</g></svg>`
    : `<svg xmlns='http://www.w3.org/2000/svg' width='60' height='34'>${inner}</svg>`).replace(/'/g, '%27')}')`;
  const sprig = `<svg viewBox="-60 -60 120 120" aria-hidden="true">
      <g stroke="${INK}" stroke-width="3" stroke-linejoin="round">
        <path d="M0 0Q14-12 24-4Q28-16 40-12Q40-26 54-26Q56-14 66-10Q60 0 66 10Q56 14 54 26Q40 26 40 12Q28 16 24 4Q14 12 0 0Z" fill="#1f7a55" transform="rotate(-150)"/>
        <path d="M0 0Q14-12 24-4Q28-16 40-12Q40-26 54-26Q56-14 66-10Q60 0 66 10Q56 14 54 26Q40 26 40 12Q28 16 24 4Q14 12 0 0Z" fill="#2a9466" transform="rotate(-30) scale(.9)"/>
        <path d="M0 0Q14-12 24-4Q28-16 40-12Q40-26 54-26Q56-14 66-10Q60 0 66 10Q56 14 54 26Q40 26 40 12Q28 16 24 4Q14 12 0 0Z" fill="#196a4a" transform="rotate(80) scale(.8)"/>
        <circle cx="-6" cy="-6" r="10" fill="#e3263b"/><circle cx="10" cy="2" r="10" fill="#f2394b"/><circle cx="-4" cy="12" r="9" fill="#c81d33"/>
      </g>
      <circle cx="-9" cy="-9" r="3" fill="#fff"/><circle cx="7" cy="-1" r="3" fill="#fff"/>
    </svg>`;
  return `<div class="irl-garland" aria-hidden="true" style="--g-h:${tile(false)};--g-v:${tile(true)}">
    <i class="g-top"></i><i class="g-bottom"></i><i class="g-left"></i><i class="g-right"></i>
    <b class="g-holly g-tl">${sprig}</b><b class="g-holly g-tr">${sprig}</b>
  </div><div class="irl-snow" aria-hidden="true"></div>`;
}
