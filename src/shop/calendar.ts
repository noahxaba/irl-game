import { ITEMS, type Item } from './catalog';

/** Dates de la boutique : événement de Noël et rotation quotidienne, à l'heure du téléphone. */

const forced = new URLSearchParams(location.search).get('noel');

/** Noël en ville : du 1er décembre au 6 janvier inclus (?noel=1 ou ?noel=0 pour forcer). */
export function noelOpen(now = new Date()): boolean {
  if (forced === '1' || forced === '0') return forced === '1';
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);
}
export function noelEnd(now = new Date()): Date {
  return new Date(now.getFullYear() + (now.getMonth() === 0 && now.getDate() <= 6 ? 0 : 1), 0, 7);
}
export function dayEnd(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

/** Temps restant : « 14 j 9 h », puis heures, minutes et secondes le dernier jour. */
export function countdown(end: Date, now = new Date()): string {
  const s = Math.max(0, Math.floor((end.getTime() - now.getTime()) / 1000));
  const d = Math.floor(s / 86400), two = (n: number) => String(n).padStart(2, '0');
  if (d >= 1) return `${d} j ${Math.floor((s % 86400) / 3600)} h`;
  return `${two(Math.floor(s / 3600))}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}`;
}

/** Ordre des cartes de l'événement : les accessoires vont par deux, empilés entre les grandes cartes. */
const NOEL = ['pere-noel', 'hotte', 'bonnet-noel', 'casse-noisette', 'lutin', 'renne', 'sucre', 'bonhomme', 'pull-moche'];
export function noelItems(): Item[] {
  return NOEL.map((id) => ITEMS.find((i) => i.id === id)!);
}

/** Quatre articles du jour, qui changent à minuit et font le tour du catalogue. */
export function dailyItems(now = new Date()): Item[] {
  const pool = ITEMS.filter((i) => !i.event);
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return Array.from({ length: Math.min(4, pool.length) }, (_, k) => pool[(day * 2 + k) % pool.length]);
}
