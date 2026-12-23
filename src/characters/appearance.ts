import type { Gear } from '../shop/catalog';

/**
 * Apparence du personnage du joueur.
 * Ces réglages pilotent aujourd'hui le personnage provisoire, et demain
 * le corps de base détaillé (réglages de visage / corps du modèle GLB).
 */
export type HairStyle = 'rase' | 'degrade' | 'court' | 'boucles' | 'afro' | 'tresses' | 'chignon' | 'queue' | 'long';
export type Beard = 'aucune' | 'legere' | 'pleine';
export type Expression = 'neutre' | 'souriant' | 'determine' | 'surpris';
/** Haut : débardeur, t-shirt, sweat à manches longues (« chemise » = ancien nom du t-shirt). */
export type Outfit = 'debardeur' | 'tshirt' | 'sweat' | 'capuche' | 'veste' | 'chemise';
export type Bottom = 'pantalon' | 'jean' | 'jogging' | 'short';
export type ShoeStyle = 'basket' | 'montante' | 'running';

export type Appearance = {
  name: string;
  /**
   * Personne réaliste choisie (identifiant de src/characters/people.ts) : visage, corps et tenue photo.
   * Vide = ancien personnage stylisé réglable trait par trait.
   */
  person?: string;
  /**
   * Éditeur universel réaliste (pièces tirées d'autres personnes) : visage, coiffure, et couleurs.
   * Vide = la pièce ou la couleur d'origine de la personne choisie.
   */
  realHead?: string;
  realHair?: string;
  realHairTint?: string;
  realEyes?: string;
  realTop?: string;
  realBottom?: string;
  /** Teinte de peau : -1 plus foncée … 1 plus claire. */
  realSkin?: number;
  skin: string;
  hairStyle: HairStyle;
  hairColor: string;
  beard: Beard;
  /** 0 = fin, 1 = costaud */
  build: number;
  /** Traits du visage et du corps : 0 = féminins, 1 = masculins */
  traits: number;
  /** Largeur d'épaules et de hanches, -1..1 */
  shoulders: number;
  hips: number;
  /** Taille en mètres */
  height: number;
  /** Proportions cartoon : 0 = naturelles, 1 = tête et mains plus grandes, silhouette de héros. */
  hero: number;
  outfit: Outfit;
  bottom: Bottom;
  /** Forme du visage, 0..1 chacun (rond ↔ carré, mâchoire fine ↔ large, nez fin ↔ large, sourire). */
  face: number;
  jaw: number;
  nose: number;
  smile: number;
  /** Visage allongé, nez retroussé, taille des yeux : 0..1. */
  faceLength: number;
  noseTip: number;
  eyeSize: number;
  /** Couleur des yeux et expression habituelle du visage. */
  eyeColor: string;
  expression: Expression;
  jacket: boolean;
  jacketColor: string;
  topColor: string;
  pantsColor: string;
  shoesColor: string;
  shoeStyle: ShoeStyle;
  /** Articles de la boutique portés (tenue, tête, dos). */
  gear?: Gear;
};

export const SKIN_TONES = ['#f3d2bf', '#e8b896', '#d99a6c', '#c98558', '#a5673f', '#7d4a2c', '#5a3420'];
export const HAIR_COLORS = ['#141014', '#2b1b2e', '#5a3a22', '#8a5a2b', '#d6a85b', '#e9e0d0', '#ff6fa3', '#7a4fc2'];
export const CLOTH_COLORS = ['#1fb5a8', '#fff4ea', '#2d2a5a', '#ff8a3d', '#f58fb0', '#7a4fc2', '#1b1b22', '#e6463c', '#ffd27a', '#6b8f4e'];

export const HAIR_STYLES: { id: HairStyle; label: string }[] = [
  { id: 'rase', label: 'Rasé' },
  { id: 'degrade', label: 'Dégradé' },
  { id: 'court', label: 'Court' },
  { id: 'boucles', label: 'Bouclé' },
  { id: 'afro', label: 'Afro' },
  { id: 'tresses', label: 'Tresses' },
  { id: 'chignon', label: 'Chignon' },
  { id: 'queue', label: 'Queue' },
  { id: 'long', label: 'Long' },
];
export const OUTFITS: { id: Outfit; label: string }[] = [
  { id: 'debardeur', label: 'Débardeur' },
  { id: 'tshirt', label: 'T-shirt' },
  { id: 'sweat', label: 'Sweat' },
  { id: 'capuche', label: 'Sweat à capuche' },
  { id: 'veste', label: 'Veste ouverte' },
];
export const BOTTOMS: { id: Bottom; label: string }[] = [
  { id: 'pantalon', label: 'Pantalon' },
  { id: 'jean', label: 'Jean' },
  { id: 'jogging', label: 'Jogging' },
  { id: 'short', label: 'Short' },
];
export const SHOE_STYLES: { id: ShoeStyle; label: string }[] = [
  { id: 'basket', label: 'Basses' },
  { id: 'montante', label: 'Montantes' },
  { id: 'running', label: 'Running' },
];
export const EYE_COLORS = ['#5a3b22', '#8a5a2b', '#3d7a4a', '#3a78b8', '#6fb6d9', '#7a4fc2', '#2b2b2b'];
export const EXPRESSIONS: { id: Expression; label: string }[] = [
  { id: 'souriant', label: 'Souriant' },
  { id: 'neutre', label: 'Calme' },
  { id: 'determine', label: 'Déterminé' },
  { id: 'surpris', label: 'Surpris' },
];
export const BEARDS: { id: Beard; label: string }[] = [
  { id: 'aucune', label: 'Aucune' },
  { id: 'legere', label: 'Légère' },
  { id: 'pleine', label: 'Pleine' },
];

export const DEFAULT_APPEARANCE: Appearance = {
  name: '',
  person: 'm04',
  skin: '#c98558',
  hairStyle: 'boucles',
  hairColor: '#141014',
  beard: 'legere',
  build: 0.45,
  traits: 0.5,
  shoulders: 0.2,
  hips: 0,
  height: 1.78,
  outfit: 'tshirt',
  bottom: 'pantalon',
  face: 0.5,
  jaw: 0.5,
  nose: 0.3,
  smile: 0.2,
  faceLength: 0.3,
  noseTip: 0.2,
  eyeSize: 0.5,
  hero: 0.6,
  eyeColor: '#5a3b22',
  expression: 'souriant',
  jacket: true,
  jacketColor: '#1fb5a8',
  topColor: '#fff4ea',
  pantsColor: '#2d2a5a',
  shoesColor: '#ff8a3d',
  shoeStyle: 'basket',
};

const KEY = 'irl.appearance.v1';

export function loadAppearance(): Appearance | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_APPEARANCE, ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}

export function saveAppearance(a: Appearance): void {
  localStorage.setItem(KEY, JSON.stringify(a));
}

/** Tire une apparence au hasard (bouton « Aléatoire »). */
export function randomAppearance(name = ''): Appearance {
  const pick = <T>(arr: readonly T[]) => arr[Math.floor(Math.random() * arr.length)];
  const traits = Math.random();
  return {
    name,
    skin: pick(SKIN_TONES),
    hairStyle: pick(HAIR_STYLES).id,
    hairColor: pick(HAIR_COLORS.slice(0, 6)),
    // Barbe surtout chez les silhouettes masculines (traits ≥ 0,5).
    beard: traits < 0.5 ? 'aucune' : pick(BEARDS).id,
    build: Math.random(),
    traits,
    shoulders: Math.random() * 2 - 1,
    hips: Math.random() * 2 - 1,
    height: 1.6 + Math.random() * 0.32,
    outfit: pick(OUTFITS).id,
    bottom: pick(BOTTOMS).id,
    face: Math.random(),
    jaw: Math.random(),
    nose: Math.random(),
    smile: Math.random() * 0.6,
    faceLength: Math.random() * 0.7,
    noseTip: Math.random() * 0.6,
    eyeSize: 0.3 + Math.random() * 0.5,
    hero: 0.3 + Math.random() * 0.6,
    eyeColor: pick(EYE_COLORS),
    expression: pick(EXPRESSIONS).id,
    jacket: Math.random() > 0.3,
    jacketColor: pick(CLOTH_COLORS),
    topColor: pick(CLOTH_COLORS),
    pantsColor: pick(CLOTH_COLORS),
    shoesColor: pick(CLOTH_COLORS),
    shoeStyle: pick(SHOE_STYLES).id,
  };
}
