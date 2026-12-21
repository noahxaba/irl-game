import type { Map as MlMap } from 'maplibre-gl';

/**
 * Résolution adaptative : si le téléphone n'arrive plus à tenir le rythme, on dessine avec un peu moins
 * de pixels (l'écran reste net, la différence se voit à peine) plutôt que de laisser l'image saccader.
 * Si tout va bien pendant longtemps, on remonte doucement.
 *
 * On regarde la médiane des durées d'image : un à-coup isolé (chargement d'un quartier) ne compte pas.
 * ?resolution=2 (par exemple) fixe la résolution pour comparer.
 */
const MAX_RATIO = 2;
const MIN_RATIO = 1.25;
const STEP = 0.25;
/** Au-dessus de ~40 images/s en médiane, on ne touche à rien. */
const SLOW_MS = 25;
/** Écran 60 Hz tenu sans peine (ou mieux) : on peut essayer de remonter. */
const FAST_MS = 18;

const forced = Number(new URLSearchParams(location.search).get('resolution')) || 0;

export class FrameBudget {
  private readonly samples: number[] = [];
  private last = 0;
  private lastChange = 0;
  private fastSince = 0;
  private raisedAt = -Infinity;
  /** Plafond appris : si remonter a refait ramer, on ne réessaie plus au-dessus. */
  private ceiling = Math.min(MAX_RATIO, window.devicePixelRatio || 1);

  static startRatio(): number {
    if (forced) return forced;
    return Math.min(MAX_RATIO, window.devicePixelRatio || 1);
  }

  /** Appelé une fois si le jeu rame encore à la résolution la plus basse (on coupe alors les ombres). */
  onStillSlow: (() => void) | null = null;

  constructor(private readonly map: MlMap) {}

  /** À appeler une fois par image. */
  frame(now: number): void {
    const dt = now - this.last;
    this.last = now;
    // Onglet en arrière-plan ou reprise après une pause : on ignore.
    if (forced || dt <= 0 || dt > 250 || document.visibilityState !== 'visible') return;
    this.samples.push(dt);
    if (this.samples.length < 90) return;
    const median = [...this.samples].sort((a, b) => a - b)[this.samples.length >> 1];
    this.samples.length = 0;
    const ratio = this.map.getPixelRatio();
    const top = this.ceiling;
    if (now - this.lastChange < 4000) return;
    if (median > SLOW_MS && ratio <= MIN_RATIO && this.onStillSlow) {
      this.onStillSlow();
      this.onStillSlow = null;
      this.lastChange = now;
    } else if (median > SLOW_MS && ratio > MIN_RATIO) {
      if (now - this.raisedAt < 20_000) this.ceiling = ratio - STEP;
      this.set(Math.max(MIN_RATIO, ratio - STEP), now);
      this.fastSince = 0;
    } else if (median < FAST_MS && ratio < top) {
      // Remonter seulement après 15 s d'aisance continue, pour ne pas faire le yo-yo.
      if (!this.fastSince) this.fastSince = now;
      else if (now - this.fastSince > 15_000) {
        this.raisedAt = now;
        this.set(Math.min(top, ratio + STEP), now);
        this.fastSince = 0;
      }
    } else this.fastSince = 0;
  }

  private set(ratio: number, now: number): void {
    this.lastChange = now;
    this.map.setPixelRatio(ratio);
    console.info('[IRL] Résolution ajustée :', ratio);
  }
}
