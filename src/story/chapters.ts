/**
 * Mode histoire, décrit en données.
 * Les objectifs sont placés en mètres autour d'un point d'ancrage
 * (la position du joueur quand il lance le chapitre), donc le chapitre
 * fonctionne dans n'importe quelle ville. Le joueur se déplace librement,
 * les distances peuvent donc être grandes (centaines de mètres).
 *
 * Plus tard : ancrer les objectifs sur de vrais lieux publics OSM
 * (places, parcs, gares), jamais sur écoles, hôpitaux ou propriétés privées.
 */
export type Step = {
  id: string;
  title: string;
  /** Texte affiché à l'arrivée sur l'objectif. */
  dialogue: { speaker: string; text: string }[];
  /** Position relative à l'ancrage, en mètres. */
  offset: { east: number; north: number };
  /** Distance à laquelle l'objectif est atteint (m). Laisser de la marge au GPS. */
  radius: number;
};

export type Chapter = { id: string; title: string; intro: string; steps: Step[] };

export const chapters: Chapter[] = [
  {
    id: 'ch1',
    title: 'Chapitre 1 · Nouveau dans le quartier',
    intro:
      "Tu viens d'arriver en ville. Un contact anonyme t'a laissé un message : « Si tu veux te faire un nom ici, viens me voir. »",
    steps: [
      {
        id: 'meet-contact',
        title: 'Retrouver le contact',
        offset: { east: 150, north: 220 },
        radius: 20,
        dialogue: [
          { speaker: 'Vex', text: "Te voilà, {joueur}. Ray m'a dit que tu savais te faire discret." },
          { speaker: 'Vex', text: "Un colis attend au point de dépôt. Récupère-le sans attirer l'attention." },
        ],
      },
      {
        id: 'pickup',
        title: 'Récupérer le colis',
        offset: { east: -260, north: 420 },
        radius: 20,
        dialogue: [{ speaker: '{joueur}', text: "C'est bon, je l'ai. Maintenant, on dégage." }],
      },
      {
        id: 'deliver',
        title: 'Livrer le colis à Vex',
        offset: { east: 60, north: 80 },
        radius: 20,
        dialogue: [
          { speaker: 'Vex', text: 'Propre. Tu viens de gagner ma confiance.' },
          { speaker: 'Vex', text: 'Reviens demain, il y aura plus gros.' },
        ],
      },
    ],
  },
];
