import type { Costume, HeadGear, BackGear, Wear } from '../characters/costume/types';

/**
 * Catalogue de la boutique : tout est en données. Ajouter un article = ajouter une ligne ici, puis refaire
 * les images des cartes avec tools/boutique/rendu.cjs. Noms, tenues et textes originaux.
 */
export type Rarity = 'commun' | 'rare' | 'epique' | 'legendaire';
export type Slot = 'tenue' | 'tete' | 'dos';
export type Style = { name: string; swatch: string; costume?: Costume; head?: HeadGear; back?: BackGear };
export type Item = {
  id: string; name: string; slot: Slot; rarity: Rarity; price: number; text: string; styles: Style[];
  /** Article réservé à un événement. */
  event?: 'noel';
  tag?: string;
  /** Numéro de l'ancienne tenue achetée avant la nouvelle boutique (reste acquise). */
  legacy?: number;
};
/** Ce que porte le joueur : « identifiant:style » par emplacement. */
export type Gear = Partial<Record<Slot, string>>;

export const RARITIES: Record<Rarity, { label: string; color: string }> = {
  commun: { label: 'Commun', color: '#9cc3b4' },
  rare: { label: 'Rare', color: '#4fb7e8' },
  epique: { label: 'Épique', color: '#c274f0' },
  legendaire: { label: 'Légendaire', color: '#ffb23e' },
};
export const SLOTS: Record<Slot, string> = { tenue: 'Tenue', tete: 'Tête', dos: 'Dos' };

const GOLD = '#e9b949', SNOW = '#f7f3ec', INK = '#17151c';

const santa = (coat: string, trim: string, leather: string, metal: string): Costume => ({
  top: { color: coat, fabric: 'velours', hem: -0.17, ease: 0.02, flare: 0.055, belly: 0.05 },
  fur: { color: trim, cuffs: true, hem: true, front: true, collar: true },
  belt: { color: leather, buckle: metal, width: 0.033 },
  legs: { color: coat, fabric: 'velours', loose: 0.022 },
  shoes: { type: 'bottes', color: leather, sole: '#0c0b0f', height: 0.36, fur: trim },
  gloves: leather,
  beard: SNOW,
  head: { type: 'noel', color: coat, trim, pompon: trim },
});

const elf = (a: string, b: string, dark: string): Costume => ({
  top: { color: a, fabric: 'velours', hem: -0.03, ease: 0.012, flare: 0.05, jagged: b, sleeves: a },
  belt: { color: '#4a2a18', buckle: GOLD, width: 0.022 },
  buttons: { color: GOLD, count: 3, size: 0.01 },
  legs: { color: b, fabric: 'maille', pattern: { type: 'rayures', colors: [b, SNOW], count: 26 } },
  shoes: { type: 'lutin', color: dark, sole: '#3a2114', height: 0.17, bell: GOLD },
  head: { type: 'lutin', color: a, trim: b, bell: GOLD, ears: true },
});

const jumper = (base: string, a: string, b: string, nose: string, jean: string): Costume => ({
  top: { color: base, fabric: 'maille', hem: 0.03, ease: 0.013, rib: b, pattern: { type: 'jacquard', colors: [base, a, b, nose] } },
  legs: { color: jean, fabric: 'jean', loose: 0.014 },
  shoes: { type: 'baskets', color: '#efe9df', sole: '#ffffff' },
  head: { type: 'pompon', color: base, stripe: a, pompon: a },
});

const parade = (coat: string, legs: string, plume: string): Costume => ({
  top: { color: coat, fabric: 'toile', hem: -0.05, ease: 0.009, flare: 0.03, collar: coat },
  belt: { color: '#f4efe4', buckle: GOLD, width: 0.024 },
  braid: GOLD,
  buttons: { color: GOLD, count: 5, double: true, size: 0.012 },
  legs: { color: legs, fabric: 'toile', loose: 0.002 },
  shoes: { type: 'bottes', color: INK, sole: '#08080a', height: 0.42 },
  gloves: '#f4efe4',
  head: { type: 'shako', color: INK, braid: GOLD, plume },
});

const snowman = (body: string, a: string, b: string): Costume => ({
  top: { color: body, fabric: 'matelasse', hem: -0.04, ease: 0.02, belly: 0.035, flare: 0.01, rib: body },
  buttons: { color: '#22212a', count: 3, size: 0.019 },
  scarf: [a, b],
  legs: { color: body, fabric: 'toile', loose: 0.03 },
  shoes: { type: 'bottes', color: '#22212a', sole: '#101015', height: 0.22, fur: SNOW },
  gloves: a,
  head: { type: 'hautdeforme', color: '#1b1a22', band: a, holly: true },
});

const jacket = (top: string, legs: string, shoes: string, rib: string): Costume => ({
  top: { color: top, fabric: 'satin', hem: 0.05, ease: 0.017, rib, zip: '#d9dbe0' },
  legs: { color: legs, fabric: 'jean', loose: 0.012 },
  shoes: { type: 'baskets', color: shoes, sole: '#f6f2ea' },
});
const sweat = (top: string, legs: string, shoes: string): Costume => ({
  top: { color: top, fabric: 'toile', hem: 0.03, ease: 0.011, rib: top },
  legs: { color: legs, fabric: 'toile', loose: 0.018 },
  shoes: { type: 'baskets', color: shoes, sole: '#f6f2ea' },
});

export const ITEMS: Item[] = [
  {
    id: 'pere-noel', name: 'Père Noël', slot: 'tenue', rarity: 'legendaire', price: 450, event: 'noel', tag: '3 styles',
    text: 'Le vrai, le seul. Manteau de velours, barbe de neige et bottes cirées pour la grande tournée.',
    styles: [
      { name: 'Classique', swatch: '#c0141f', costume: santa('#b50f1c', SNOW, INK, GOLD) },
      { name: 'Minuit', swatch: '#20232f', costume: santa('#191b26', '#d9a441', '#3a2415', GOLD) },
      { name: 'Givre', swatch: '#5aa9d6', costume: santa('#2f7fb5', SNOW, '#e9edf2', '#cfd6dd') },
    ],
  },
  {
    id: 'casse-noisette', name: 'Casse-Noisette', slot: 'tenue', rarity: 'legendaire', price: 420, event: 'noel', tag: '2 styles',
    text: 'Soldat de parade sorti d’une vitrine des grands boulevards : galons dorés, shako et plumet.',
    styles: [
      { name: 'Garde rouge', swatch: '#b3182a', costume: parade('#a81526', '#f0ebe0', '#f7f3ec') },
      { name: 'Garde de nuit', swatch: '#27408f', costume: parade('#203a86', '#1c1d26', '#c9202f') },
    ],
  },
  {
    id: 'lutin', name: 'Lutin d’atelier', slot: 'tenue', rarity: 'epique', price: 320, event: 'noel', tag: '2 styles',
    text: 'Oreilles pointues, grelots et chaussons en crosse. Discret comme une fanfare.',
    styles: [
      { name: 'Sapin', swatch: '#1d7a45', costume: elf('#17713f', '#c2182a', '#8f1420') },
      { name: 'Baies', swatch: '#b01e4c', costume: elf('#a11c46', '#e2a33a', '#5c1230') },
    ],
  },
  {
    id: 'bonhomme', name: 'Bonhomme de neige', slot: 'tenue', rarity: 'epique', price: 300, event: 'noel',
    text: 'Doudoune blanche bien gonflée, écharpe rayée et haut-de-forme. Ne pas laisser près du radiateur.',
    styles: [{ name: 'Poudreuse', swatch: '#f2f5fa', costume: snowman('#f1f4f9', '#c8232f', '#f4e9d8') }, { name: 'Glacier', swatch: '#a9d8ef', costume: snowman('#b9def0', '#28549a', '#eef6fb') }],
  },
  {
    id: 'pull-moche', name: 'Pull de famille', slot: 'tenue', rarity: 'rare', price: 180, event: 'noel', tag: '2 styles',
    text: 'Tricoté par une tante très motivée : rennes, sapins et flocons, avec le bonnet assorti.',
    styles: [
      { name: 'Réveillon', swatch: '#b21f2d', costume: jumper('#a81a28', '#f7efe0', '#1d6b47', '#ffcf4a', '#2c3f63') },
      { name: 'Nuit d’hiver', swatch: '#22396e', costume: jumper('#1f3566', '#f3f0e8', '#8fc7e8', '#e8483f', '#23262f') },
    ],
  },
  {
    id: 'hotte', name: 'Hotte pleine', slot: 'dos', rarity: 'epique', price: 200, event: 'noel',
    text: 'Des cadeaux jusqu’en haut. Promis, il y en a un pour toi.', styles: [{ name: 'Toile brune', swatch: '#8a5a34', back: { type: 'hotte', color: '#8a5a34' } }],
  },
  {
    id: 'sucre', name: 'Sucre géant', slot: 'dos', rarity: 'rare', price: 140, event: 'noel', tag: '2 styles',
    text: 'Un sucre d’orge de la taille d’un lampadaire, ou presque. Ne se partage pas.',
    styles: [
      { name: 'Menthe rouge', swatch: '#d21f30', back: { type: 'sucre', colors: ['#d0142a', '#fffaf2'], bow: '#1d7a45' } },
      { name: 'Menthe verte', swatch: '#1f8a55', back: { type: 'sucre', colors: ['#17804a', '#fffaf2'], bow: '#c8202f' } },
    ],
  },
  {
    id: 'renne', name: 'Bois de renne', slot: 'tete', rarity: 'rare', price: 90, event: 'noel',
    text: 'Serre-tête à bois de velours et nez rouge qui brille. Prioritaire à droite.', styles: [{ name: 'Nez rouge', swatch: '#8a5b38', head: { type: 'renne', antlers: '#7a4d2c', nose: '#e3182b' } }],
  },
  {
    id: 'bonnet-noel', name: 'Bonnet de Noël', slot: 'tete', rarity: 'commun', price: 0, event: 'noel', tag: 'Cadeau',
    text: 'Offert pendant toute la fête. Se porte avec n’importe quelle tenue.', styles: [{ name: 'Rouge', swatch: '#c0141f', head: { type: 'noel', color: '#b8101d', trim: SNOW, pompon: SNOW } }],
  },
  { id: 'ultraviolet', legacy: 4, name: 'Ultraviolet', slot: 'tenue', rarity: 'epique', price: 420, text: 'Sweat violet électrique, pantalon nuit et baskets menthe.', styles: [{ name: 'Néon', swatch: '#8247e8', costume: sweat('#7a3fe0', '#242a58', '#5cffe2') }] },
  { id: 'minuit', legacy: 5, name: 'Minuit', slot: 'tenue', rarity: 'epique', price: 720, text: 'Blouson bleu nuit, jean noir et baskets dorées pour les longues soirées.', styles: [{ name: 'Nuit', swatch: '#101931', costume: jacket('#141f42', '#17171f', '#ffc857', '#0c1122') }] },
  { id: 'grenat', legacy: 3, name: 'Grenat', slot: 'tenue', rarity: 'rare', price: 260, text: 'Blouson satiné grenat, bords côtes sombres.', styles: [{ name: 'Grenat', swatch: '#a12749', costume: jacket('#981f41', '#231c35', '#ffdcbc', '#2a1330') }] },
  { id: 'bitume', legacy: 2, name: 'Bitume', slot: 'tenue', rarity: 'rare', price: 180, text: 'Gris anthracite de la tête aux pieds, avec des baskets fluo pour qu’on te voie courir.', styles: [{ name: 'Fluo', swatch: '#333943', costume: sweat('#333943', '#171b26', '#e8fa62') }] },
  { id: 'riviera', legacy: 1, name: 'Riviera', slot: 'tenue', rarity: 'commun', price: 145, text: 'Blouson crème et jean clair : l’été toute l’année.', styles: [{ name: 'Sable', swatch: '#ffe4b9', costume: jacket('#f2d3a4', '#3677aa', '#bc6738', '#c98a55') }] },
  { id: 'lagune', legacy: 0, name: 'Lagune', slot: 'tenue', rarity: 'commun', price: 90, text: 'Un sweat turquoise simple et confortable.', styles: [{ name: 'Turquoise', swatch: '#17bda5', costume: sweat('#14a893', '#1f354f', '#fff7db') }] },
];

const byId = new Map(ITEMS.map((i) => [i.id, i]));
export const itemById = (id: string): Item | undefined => byId.get(id);

/** Article et style d'un emplacement équipé. */
export function resolve(worn: string | undefined): { item: Item; style: number } | null {
  if (!worn) return null;
  const [id, n] = worn.split(':');
  const item = byId.get(id);
  return item ? { item, style: Math.min(item.styles.length - 1, Math.max(0, Number(n) || 0)) } : null;
}

/** Vêtements 3D à construire pour ce que porte le joueur ; null = sa tenue d'origine. */
export function wearOf(gear: Gear | undefined): Wear | null {
  const pick = (s: Slot) => { const r = resolve(gear?.[s]); return r && r.item.slot === s ? r.item.styles[r.style] : undefined; };
  const wear: Wear = { costume: pick('tenue')?.costume, head: pick('tete')?.head, back: pick('dos')?.back };
  return wear.costume || wear.head || wear.back ? wear : null;
}
export const gearKey = (g: Gear | undefined) => `${g?.tenue ?? ''}|${g?.tete ?? ''}|${g?.dos ?? ''}`;
