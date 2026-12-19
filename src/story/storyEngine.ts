import { distanceMeters, offsetMeters, type LngLat } from '../core/geo';
import { loadSave, writeSave, type SaveData } from '../core/save';
import { chapters, type Chapter, type Step } from './chapters';

export type StoryEvent =
  | { type: 'objective'; step: Step; target: LngLat }
  | { type: 'reached'; step: Step }
  | { type: 'chapterComplete'; chapter: Chapter }
  | { type: 'allComplete' };

/** Suit la progression du mode histoire et détecte l'arrivée sur les objectifs. */
export class StoryEngine {
  private save: SaveData = loadSave();
  private busy = false;

  constructor(private readonly emit: (e: StoryEvent) => void) {}

  get chapter(): Chapter | undefined {
    return chapters.find((c) => c.id === this.save.chapterId);
  }

  get started(): boolean {
    return this.save.anchor !== null;
  }

  start(anchor: LngLat): void {
    this.save.anchor = anchor;
    this.save.stepIndex = 0;
    writeSave(this.save);
    this.announce();
  }

  /** Déplace le chapitre en cours autour d'un nouveau point (après une téléportation). */
  reanchor(anchor: LngLat): void {
    if (!this.started) return;
    this.save.anchor = anchor;
    writeSave(this.save);
    this.announce();
  }

  /** Réaffiche l'objectif en cours (après un rechargement de page). */
  resume(): void {
    if (this.started) this.announce();
  }

  currentTarget(): LngLat | null {
    const step = this.chapter?.steps[this.save.stepIndex];
    if (!step || !this.save.anchor) return null;
    return offsetMeters(this.save.anchor, step.offset.east, step.offset.north);
  }

  /** À appeler quand le joueur bouge. */
  check(player: LngLat): void {
    if (this.busy) return;
    const step = this.chapter?.steps[this.save.stepIndex];
    const target = this.currentTarget();
    if (!step || !target) return;
    if (distanceMeters(player, target) <= step.radius) {
      this.busy = true;
      this.emit({ type: 'reached', step });
    }
  }

  /** À appeler quand le joueur a fini de lire le dialogue. */
  advance(): void {
    const chapter = this.chapter;
    if (!chapter) return;
    this.busy = false;
    this.save.stepIndex += 1;
    if (this.save.stepIndex >= chapter.steps.length) {
      this.save.completed.push(chapter.id);
      const next = chapters[chapters.indexOf(chapter) + 1];
      this.save.anchor = null;
      this.save.stepIndex = 0;
      if (next) this.save.chapterId = next.id;
      writeSave(this.save);
      this.emit(next ? { type: 'chapterComplete', chapter } : { type: 'allComplete' });
      return;
    }
    writeSave(this.save);
    this.announce();
  }

  private announce(): void {
    const step = this.chapter?.steps[this.save.stepIndex];
    const target = this.currentTarget();
    if (step && target) this.emit({ type: 'objective', step, target });
  }
}
