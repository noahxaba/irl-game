// Logo IRL dessiné à la main (aucune police) : trois lettres capitales massives,
// penchées, extrudées à l'encre, avec les bandes du coucher de soleil dans la face.
// La version de Noël ajoute neige, houx et un ruban.

const INK = '#17122c';
// Lettres dans une boîte 0..320 × 0..150, avant inclinaison.
const LETTERS = [
  'M0 0H58V150H0Z',
  'M70 0H152Q200 0 200 46Q200 77 174 88L204 150H143L129 98V150H70ZM129 32H147Q162 32 162 47Q162 62 147 62H129Z',
  'M216 0H274V100H320V150H216Z',
].join('');

// Bonnets de neige posés sur le haut de chaque lettre, avec quelques gouttes.
const SNOW = [
  'M-5 4Q-6-12 10-11Q20-19 32-11Q46-17 56-8Q66-4 62 8Q58 16 50 12Q46 22 38 14Q30 18 22 12Q12 20 6 12Q-6 14-5 4Z',
  'M66 4Q64-12 82-12Q94-20 108-11Q124-19 140-11Q158-14 170-4Q186 4 178 14Q170 20 160 13Q150 22 140 14Q128 26 120 14Q108 20 98 13Q88 22 80 13Q68 16 66 4Z',
  'M212 4Q210-12 228-12Q242-20 256-11Q272-15 278-4Q284 8 274 13Q266 20 258 13Q250 26 240 14Q230 20 222 13Q212 15 212 4Z',
  'M272 96Q276 86 290 88Q304 82 316 88Q328 92 324 102Q318 110 308 105Q298 112 288 105Q276 108 272 96Z',
].join('');

function holly(x: number, y: number, s: number, r: number) {
  const leaf = 'M0 0Q8-6 14-2Q16-9 24-7Q24-14 32-14Q34-8 40-6Q36 0 40 6Q34 8 32 14Q24 14 24 7Q16 9 14 2Q8 6 0 0Z';
  return `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" stroke="${INK}" stroke-width="2.4" stroke-linejoin="round">
    <path d="${leaf}" fill="#1f7a55" transform="rotate(-28)"/><path d="${leaf}" fill="#2a9466" transform="rotate(205)"/>
    <path d="${leaf}" fill="#196a4a" transform="rotate(95) scale(.85)"/>
    <path d="M9-9Q20-6 30-18" stroke="#8fe0a8" stroke-width="1.6" fill="none"/>
    <circle cx="-3" cy="-4" r="7" fill="#e3263b"/><circle cx="8" cy="3" r="7" fill="#f2394b"/><circle cx="-4" cy="9" r="6.5" fill="#c81d33"/>
    <circle cx="-5" cy="-6" r="2" fill="#fff" stroke="none"/><circle cx="6" cy="1" r="2" fill="#fff" stroke="none"/>
  </g>`;
}

export function logo(noel: boolean) {
  const ribbon = noel
    ? `<g transform="translate(166 204) rotate(-6)">
        <path d="M-150 -4L-128 -24L-136 4L-128 28ZM150 -4L128 -24L136 4L128 28Z" fill="#8f1530" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
        <path d="M-134-24H134L140 2L134 28H-134L-140 2Z" fill="#d42c41" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
        <path d="M-128-17H128M-128 21H128" stroke="#ffd36e" stroke-width="2.5" stroke-dasharray="1 6" stroke-linecap="round"/>
        <text y="13" text-anchor="middle" font-family="'Pirata One',Georgia,serif" font-size="37" fill="#fff4dc" stroke="${INK}" stroke-width="5" paint-order="stroke" letter-spacing="1">Édition de Noël</text>
      </g>`
    : `<g transform="translate(166 214) rotate(-6)">
        <path d="M-118-18H118L110 18H-126Z" fill="#ffcf74" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/>
        <text x="2" y="8" text-anchor="middle" font-family="Outfit,system-ui" font-weight="700" font-size="22" letter-spacing="8" fill="${INK}">IN REAL LIFE</text>
      </g>`;
  return `<svg class="irl-logo-art" viewBox="-30 -46 400 ${noel ? 296 : 296}" role="img" aria-label="IRL${noel ? ', édition de Noël' : ''}">
    <defs>
      <linearGradient id="irl-face" x2="0" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset=".55" stop-color="#ffe9c7"/><stop offset=".56" stop-color="#ffbd73"/><stop offset=".66" stop-color="#ffbd73"/><stop offset=".67" stop-color="#ff8a6b"/><stop offset=".78" stop-color="#ff8a6b"/><stop offset=".79" stop-color="#e2557c"/><stop offset=".9" stop-color="#e2557c"/><stop offset=".91" stop-color="#8f3f86"/></linearGradient>
      <linearGradient id="irl-snow" x2="0" y2="1"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#d7e2ff"/></linearGradient>
    </defs>
    <g transform="translate(14 14) skewX(-11) rotate(-6 160 75)">
      <path d="${LETTERS}" fill="${INK}" fill-rule="evenodd" transform="translate(9 12)" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="${LETTERS}" fill="${INK}" fill-rule="evenodd" stroke="${INK}" stroke-width="16" stroke-linejoin="round"/>
      <path d="${LETTERS}" fill="url(#irl-face)" fill-rule="evenodd"/>
      <path d="M4 6H24V144H4ZM74 6H94V144H74ZM220 6H240V144H220Z" fill="#fff" opacity=".55"/>
      ${noel ? `<path d="${SNOW}" fill="url(#irl-snow)" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
        <path d="M2-4Q14-10 24-6M76-4Q92-12 108-5M220-4Q236-11 250-5" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/>` : ''}
    </g>
    ${noel ? holly(318, -14, 1.15, 8) + holly(-12, 150, .9, 160) : ''}
    ${ribbon}
  </svg>`;
}
