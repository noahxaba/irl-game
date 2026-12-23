/**
 * Description d'une tenue de la boutique, en données pures : le constructeur (build.ts) en fait de vrais
 * vêtements 3D ajustés au corps de n'importe quel personnage. Couleurs en hexadécimal CSS, longueurs en mètres.
 */
export type Fabric = 'velours' | 'toile' | 'maille' | 'satin' | 'cuir' | 'matelasse' | 'jean';
export type Pattern =
  | { type: 'rayures'; colors: [string, string]; count: number }
  | { type: 'jacquard'; colors: string[] };
export type Cloth = { color: string; fabric: Fabric; pattern?: Pattern };

export type HeadGear =
  | { type: 'noel'; color: string; trim: string; pompon: string }
  | { type: 'lutin'; color: string; trim: string; bell: string; ears?: boolean }
  | { type: 'pompon'; color: string; stripe: string; pompon: string }
  | { type: 'hautdeforme'; color: string; band: string; holly?: boolean }
  | { type: 'shako'; color: string; braid: string; plume: string }
  | { type: 'renne'; antlers: string; nose?: string };

export type BackGear =
  | { type: 'hotte'; color: string }
  | { type: 'sucre'; colors: [string, string]; bow: string };

export type Costume = {
  top: Cloth & {
    /** Bas du vêtement, en mètres au-dessus de l'entrejambe (négatif = manteau long). */
    hem: number;
    /** Aisance ajoutée autour du corps, et évasement en bas. */
    ease: number;
    flare?: number;
    /** Ventre rembourré. */
    belly?: number;
    /** Ourlet et col en dents, façon lutin. */
    jagged?: string;
    sleeves?: string;
    /** Bords côtes (poignets, taille) d'une autre couleur. */
    rib?: string;
    /** Col montant (couleur). */
    collar?: string;
    zip?: string;
  };
  fur?: { color: string; cuffs?: boolean; hem?: boolean; front?: boolean; collar?: boolean };
  belt?: { color: string; buckle: string; width: number };
  buttons?: { color: string; count: number; double?: boolean; size?: number };
  /** Galons dorés sur la poitrine et épaulettes d'uniforme de parade. */
  braid?: string;
  legs: Cloth & { loose?: number };
  shoes: { type: 'bottes' | 'baskets' | 'lutin'; color: string; sole: string; height?: number; fur?: string; bell?: string };
  gloves?: string;
  scarf?: [string, string];
  beard?: string;
  head?: HeadGear;
};

export type Wear = { costume?: Costume; head?: HeadGear; back?: BackGear };
