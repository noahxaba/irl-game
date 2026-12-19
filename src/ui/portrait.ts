/**
 * Portrait illustré du héros (SVG original, dessiné en code).
 * Provisoire : sera remplacé par les vraies illustrations des personnages.
 */
export const heroPortraitSvg = `
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs>
    <linearGradient id="pbg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#a77ad6"/><stop offset="0.6" stop-color="#f58fb0"/><stop offset="1" stop-color="#ffb38a"/>
    </linearGradient>
  </defs>
  <rect width="100" height="100" fill="url(#pbg)"/>
  <circle cx="50" cy="58" r="40" fill="#ffd27a" opacity="0.35"/>
  <path d="M18 100 C20 80 34 72 50 72 C66 72 80 80 82 100 Z" fill="#1fb5a8" stroke="#2a1640" stroke-width="2.5"/>
  <path d="M40 72 L50 86 L60 72 Z" fill="#fff4ea" stroke="#2a1640" stroke-width="2"/>
  <rect x="43" y="58" width="14" height="14" fill="#c98558" stroke="#2a1640" stroke-width="2.5"/>
  <ellipse cx="50" cy="44" rx="17" ry="20" fill="#d99a6c" stroke="#2a1640" stroke-width="2.5"/>
  <path d="M34 42 C32 24 44 18 52 19 C64 20 70 28 67 42 C63 34 56 31 48 32 C42 33 37 37 34 42 Z" fill="#2b1b2e" stroke="#2a1640" stroke-width="2"/>
  <path d="M38 46 L48 46 L47 51 L39 51 Z M52 46 L62 46 L61 51 L53 51 Z" fill="#2a1640"/>
  <line x1="48" y1="47" x2="52" y2="47" stroke="#2a1640" stroke-width="2"/>
  <path d="M45 57 Q50 59 55 57" stroke="#2a1640" stroke-width="2" fill="none" stroke-linecap="round"/>
  <path d="M60 36 Q64 40 63 44" stroke="#f58fb0" stroke-width="2" fill="none" opacity="0.7"/>
</svg>`;
