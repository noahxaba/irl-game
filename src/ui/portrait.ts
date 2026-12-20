import type { Appearance } from '../characters/appearance';

/**
 * Portrait illustré du personnage (SVG dessiné en code, d'après son apparence).
 * Provisoire : sera remplacé par un rendu du modèle 3D.
 */
export function portraitSvg(a: Appearance): string {
  const hair: Record<string, string> = {
    rase: 'M34 40 C34 28 42 22 50 22 C58 22 66 28 66 40 C62 33 56 30 50 30 C44 30 38 33 34 40 Z',
    court: 'M33 42 C31 24 43 18 51 19 C63 20 70 28 67 42 C63 34 56 31 48 32 C42 33 37 37 33 42 Z',
    boucles: 'M31 42 C26 30 34 16 46 17 C50 12 60 14 63 19 C71 21 72 33 69 42 C64 34 56 30 49 31 C42 32 36 36 31 42 Z',
    afro: 'M26 48 C18 26 34 8 50 10 C66 8 82 26 74 48 C70 36 62 30 50 30 C38 30 30 36 26 48 Z',
    queue: 'M33 42 C31 24 43 18 51 19 C63 20 70 28 67 42 C63 34 56 31 48 32 C42 33 37 37 33 42 Z M64 30 C76 34 78 50 72 62 C70 50 67 42 64 38 Z',
    degrade: 'M34 40 C33 26 42 20 50 20 C58 20 67 26 66 40 C62 31 56 28 50 28 C44 28 38 31 34 40 Z',
    tresses: 'M32 44 C29 24 43 17 51 18 C63 19 71 28 68 44 L70 74 L64 72 L63 40 C58 33 44 32 38 40 L37 72 L31 74 Z',
    chignon: 'M33 42 C31 24 43 18 51 19 C63 20 70 28 67 42 C63 34 56 31 48 32 C42 33 37 37 33 42 Z M42 16 C42 6 58 6 58 16 C56 20 44 20 42 16 Z',
    long: 'M32 44 C29 24 43 17 51 18 C63 19 71 28 68 44 L70 70 L62 66 L63 40 C58 33 44 32 38 40 L38 66 L30 70 Z',
  };
  const beard =
    a.beard === 'aucune'
      ? ''
      : `<path d="M34 46 C35 60 42 66 50 66 C58 66 65 60 66 46 C62 56 56 58 50 58 C44 58 38 56 34 46 Z" fill="${a.hairColor}" opacity="${a.beard === 'pleine' ? 1 : 0.5}"/>`;
  const outfit = a.jacket ? a.jacketColor : a.topColor;
  return `
<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <defs><linearGradient id="pbg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#a77ad6"/><stop offset="0.6" stop-color="#f58fb0"/><stop offset="1" stop-color="#ffb38a"/>
  </linearGradient></defs>
  <rect width="100" height="100" fill="url(#pbg)"/>
  <circle cx="50" cy="58" r="40" fill="#ffd27a" opacity="0.35"/>
  <path d="M18 100 C20 80 34 72 50 72 C66 72 80 80 82 100 Z" fill="${outfit}" stroke="#2a1640" stroke-width="2.5"/>
  <path d="M40 72 L50 86 L60 72 Z" fill="${a.topColor}" stroke="#2a1640" stroke-width="2"/>
  <rect x="43" y="58" width="14" height="14" fill="${a.skin}" stroke="#2a1640" stroke-width="2.5"/>
  <ellipse cx="50" cy="44" rx="17" ry="20" fill="${a.skin}" stroke="#2a1640" stroke-width="2.5"/>
  ${beard}
  <path d="${hair[a.hairStyle]}" fill="${a.hairColor}" stroke="#2a1640" stroke-width="2"/>
  <ellipse cx="43" cy="45" rx="2.2" ry="2.6" fill="#2a1640"/><ellipse cx="57" cy="45" rx="2.2" ry="2.6" fill="#2a1640"/>
  <path d="M38 39 L47 38 M53 38 L62 39" stroke="#2a1640" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M45 56 Q50 58 55 56" stroke="#2a1640" stroke-width="2" fill="none" stroke-linecap="round"/>
</svg>`;
}
