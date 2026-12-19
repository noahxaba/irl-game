// Sauvegarde locale du mode histoire (dans le navigateur du téléphone).
const KEY = 'irl.save.v1';

export type SaveData = {
  chapterId: string;
  stepIndex: number;
  /** Point d'ancrage du chapitre : les objectifs sont placés autour. */
  anchor: { lng: number; lat: number } | null;
  completed: string[];
};

const DEFAULT: SaveData = { chapterId: 'ch1', stepIndex: 0, anchor: null, completed: [] };

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT, ...JSON.parse(raw) } : { ...DEFAULT };
  } catch {
    return { ...DEFAULT };
  }
}

export function writeSave(data: SaveData): void {
  localStorage.setItem(KEY, JSON.stringify(data));
}

export function resetSave(): void {
  localStorage.removeItem(KEY);
}
