import {
  BEARDS, BOTTOMS, SHOE_STYLES, CLOTH_COLORS, EXPRESSIONS, EYE_COLORS, HAIR_COLORS, HAIR_STYLES, OUTFITS, SKIN_TONES, randomAppearance,
  type Appearance,
} from '../characters/appearance';
import { Studio, type Framing } from './studio';
import { DEFAULT_PERSON, PEOPLE, hairsFor, mixable } from '../characters/people';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/**
 * Écran de création du personnage, en page à part : le personnage est cadré de près,
 * immobile, dans une boutique floue (Studio) ; le panneau de réglages est en bas.
 * onChange est appelé à chaque modification (le personnage du jeu suit aussi).
 */
export function openCreator(
  root: HTMLElement,
  initial: Appearance,
  onChange: (a: Appearance) => void,
  firstTime: boolean,
): Promise<Appearance> {
  return new Promise((resolve) => {
    let a: Appearance = { ...initial };
    const overlay = el('div', 'creator creator-page');
    const studio = new Studio(a);
    const panel = el('div', 'creator-panel');
    const turn = el('button', 'studio-turn', '↺');
    turn.setAttribute('aria-label', 'Remettre de face');
    turn.addEventListener('click', () => studio.resetTurn());
    overlay.append(studio.element, turn, panel);
    root.append(overlay);

    const tabs = el('div', 'creator-tabs');
    const body = el('div', 'creator-body');
    const footer = el('div', 'creator-footer');
    panel.append(el('div', 'creator-title', firstTime ? 'Crée ton personnage' : 'Mon personnage'), tabs, body, footer);

    const set = <K extends keyof Appearance>(k: K, v: Appearance[K]) => {
      a = { ...a, [k]: v };
      changed();
    };
    const changed = () => {
      studio.setAppearance(a);
      onChange(a);
    };

    const row = (label: string, ...content: HTMLElement[]) => {
      const r = el('div', 'creator-row');
      r.append(el('div', 'creator-label', label), ...content);
      return r;
    };
    const swatches = (colors: string[], key: 'skin' | 'hairColor' | 'eyeColor' | 'jacketColor' | 'topColor' | 'pantsColor' | 'shoesColor') => {
      const wrap = el('div', 'swatches');
      for (const c of colors) {
        const b = el('button', 'swatch');
        b.style.background = c;
        b.setAttribute('aria-label', c);
        if (a[key] === c) b.classList.add('on');
        b.addEventListener('click', () => {
          set(key, c);
          wrap.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
        });
        wrap.append(b);
      }
      return wrap;
    };
    const chips = <T extends string>(options: { id: T; label: string }[], get: () => T, put: (v: T) => void) => {
      const wrap = el('div', 'chips');
      for (const o of options) {
        const b = el('button', 'chip', o.label);
        if (get() === o.id) b.classList.add('on');
        b.addEventListener('click', () => {
          put(o.id);
          wrap.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
        });
        wrap.append(b);
      }
      return wrap;
    };
    const slider = (key: 'build' | 'traits' | 'shoulders' | 'hips' | 'height' | 'hero' | 'face' | 'jaw' | 'nose' | 'smile' | 'faceLength' | 'noseTip' | 'eyeSize', min: number, max: number, step: number) => {
      const s = el('input', 'slider') as HTMLInputElement;
      s.type = 'range';
      s.min = String(min);
      s.max = String(max);
      s.step = String(step);
      s.value = String(a[key]);
      s.addEventListener('input', () => set(key, Number(s.value)));
      return s;
    };

    /** Réaliste (une vraie personne choisie dans la galerie) ou dessin animé (réglable trait par trait). */
    const STYLES = [{ id: 'reel', label: 'Réaliste' }, { id: 'cartoon', label: 'Dessin animé' }] as const;
    let lastPerson = a.person ?? DEFAULT_PERSON;
    const styleRow = () =>
      row('Style', chips([...STYLES], () => (a.person ? 'reel' : 'cartoon'), (v) => {
        if (a.person) lastPerson = a.person;
        set('person', v === 'reel' ? lastPerson : undefined);
        buildTabs();
      }));
    let sexFilter: 'f' | 'm' | null = null;
    /**
     * Galerie de personnes (vignettes tirées de public/ui/people.webp, dans l'ordre de PEOPLE).
     * `ids` limite les choix (visages séparables, coiffures qui tiennent sur le crâne) ; `get`/`put` disent quelle pièce on choisit.
     */
    const gallery = (label: string, get: () => string, put: (id: string) => void, ids?: () => string[], filterSex = true) => {
      const wrap = el('div', 'people');
      const draw = () => {
        wrap.replaceChildren();
        const allowed = ids?.();
        PEOPLE.forEach((p, i) => {
          if (filterSex && sexFilter && p.sex !== sexFilter) return;
          if (allowed && !allowed.includes(p.id)) return;
          const b = el('button', 'person');
          b.style.backgroundImage = 'url(./ui/people.webp)';
          b.style.backgroundPosition = `${((i % 10) / 9) * 100}% ${(Math.floor(i / 10) / 3) * 100}%`;
          b.setAttribute('aria-label', p.name);
          b.append(el('span', 'person-name', p.name));
          if (get() === p.id) b.classList.add('on');
          b.addEventListener('click', () => {
            put(p.id);
            wrap.querySelectorAll('.person').forEach((x) => x.classList.remove('on'));
            b.classList.add('on');
          });
          wrap.append(b);
        });
      };
      draw();
      if (!filterSex) return [row(label), wrap];
      const filter = chips([{ id: 'tous', label: 'Tous' }, { id: 'f', label: 'Femmes' }, { id: 'm', label: 'Hommes' }], () => sexFilter ?? 'tous', (v) => {
        sexFilter = v === 'tous' ? null : (v as 'f' | 'm');
        draw();
      });
      return [row(label, filter), wrap];
    };
    /** Couleurs facultatives : la première pastille garde la couleur d'origine du modèle. */
    /** Une tenue de la boutique recouvre les vêtements : on propose de la retirer pour les régler. */
    const shopOutfit = () => row('Tenue de la boutique portée', (() => {
      const off = el('button', 'btn small', 'La retirer pour régler mes vêtements');
      off.addEventListener('click', () => { set('gear', { ...a.gear, tenue: undefined }); show('Tenue'); });
      return off;
    })());
    const tints = (colors: string[], key: 'realHairTint' | 'realEyes' | 'realTop' | 'realBottom') => {
      const wrap = el('div', 'swatches');
      const pick = (b: HTMLElement, c: string | undefined) => {
        b.addEventListener('click', () => {
          set(key, c);
          wrap.querySelectorAll('.swatch').forEach((x) => x.classList.remove('on'));
          b.classList.add('on');
        });
        wrap.append(b);
      };
      const orig = el('button', 'swatch swatch-orig');
      orig.setAttribute('aria-label', 'Couleur d’origine');
      orig.title = 'Couleur d’origine';
      if (!a[key]) orig.classList.add('on');
      pick(orig, undefined);
      for (const c of colors) {
        const b = el('button', 'swatch');
        b.style.background = c;
        b.setAttribute('aria-label', c);
        if (a[key] === c) b.classList.add('on');
        pick(b, c);
      }
      return wrap;
    };
    const skinSlider = () => {
      const s = el('input', 'slider') as HTMLInputElement;
      s.type = 'range';
      s.min = '-1';
      s.max = '1';
      s.step = '0.01';
      s.value = String(a.realSkin ?? 0);
      s.addEventListener('input', () => set('realSkin', Number(s.value) || undefined));
      return s;
    };
    const faceOf = () => a.realHead ?? a.person ?? DEFAULT_PERSON;
    const hairOf = () => (a.realHair && hairsFor(faceOf()).includes(a.realHair) ? a.realHair : faceOf());

    /**
     * Style réaliste : on part d'une vraie personne, puis on prend le visage, la coiffure et la tenue
     * de qui on veut parmi les autres, et on change les couleurs.
     */
    const realPages: Record<string, () => HTMLElement[]> = {
      Identité: () => {
        const name = el('input', 'name-input') as HTMLInputElement;
        name.placeholder = 'Ton nom de joueur';
        name.maxLength = 16;
        name.value = a.name;
        name.addEventListener('input', () => set('name', name.value.trim()));
        const start = gallery('Point de départ', () => (a.realHead || a.realHair ? '' : (a.person ?? '')), (id) => {
          lastPerson = id;
          a = { ...a, person: id, realHead: undefined, realHair: undefined };
          changed();
        });
        return [styleRow(), ...start, row('Nom', name)];
      },
      Visage: () => [
        ...gallery('Visage de', faceOf, (id) => {
          a = { ...a, realHead: id === a.person ? undefined : id };
          changed();
        }, () => PEOPLE.filter((p) => mixable(p.id)).map((p) => p.id)),
        row('Teint (plus foncé ↔ plus clair)', skinSlider()),
        row('Yeux', tints(EYE_COLORS, 'realEyes')),
      ],
      Coiffure: () => [
        ...gallery('Coiffure de', hairOf, (id) => set('realHair', id === faceOf() ? undefined : id), () => hairsFor(faceOf()), false),
        ...(hairsFor(faceOf()).length < 2 ? [el('div', 'creator-note', 'Cette coiffure fait partie de ce visage : choisis un autre visage pour en changer.')] : []),
        row('Couleur', tints(HAIR_COLORS, 'realHairTint')),
      ],
      Tenue: () => [
        ...gallery('Corps et tenue de', () => a.person ?? DEFAULT_PERSON, (id) => {
          lastPerson = id;
          set('person', id);
        }),
        ...(a.gear?.tenue ? [shopOutfit()] : [
          row('Couleur du haut', tints(CLOTH_COLORS, 'realTop')),
          row('Couleur du bas', tints(CLOTH_COLORS, 'realBottom')),
        ]),
        row('Taille', slider('height', 1.55, 1.98, 0.01)),
      ],
    };

    const pages: Record<string, () => HTMLElement[]> = {
      Identité: () => {
        const name = el('input', 'name-input') as HTMLInputElement;
        name.placeholder = 'Ton nom de joueur';
        name.maxLength = 16;
        name.value = a.name;
        name.addEventListener('input', () => set('name', name.value.trim()));
        const rnd = el('button', 'btn small', '🎲 Aléatoire');
        rnd.addEventListener('click', () => {
          a = randomAppearance(a.name);
          changed();
          show('Identité');
        });
        return [row('Nom', name), styleRow(), row('Peau', swatches(SKIN_TONES, 'skin')), row('Inspiration', rnd)];
      },
      Cheveux: () => [
        row('Coiffure', chips(HAIR_STYLES, () => a.hairStyle, (v) => set('hairStyle', v))),
        row('Couleur', swatches(HAIR_COLORS, 'hairColor')),
        row('Barbe', chips(BEARDS, () => a.beard, (v) => set('beard', v))),
      ],
      Corps: () => [
        row('Taille', slider('height', 1.55, 1.98, 0.01)),
        row('Proportions (naturelles ↔ héroïques)', slider('hero', 0, 1, 0.01)),
        row('Traits (féminins ↔ masculins)', slider('traits', 0, 1, 0.01)),
        row('Corpulence', slider('build', 0, 1, 0.01)),
        row('Épaules', slider('shoulders', -1, 1, 0.01)),
        row('Hanches', slider('hips', -1, 1, 0.01)),
      ],
      Visage: () => [
        row('Expression', chips(EXPRESSIONS, () => a.expression, (v) => set('expression', v))),
        row('Yeux', swatches(EYE_COLORS, 'eyeColor')),
        row('Taille des yeux', slider('eyeSize', 0, 1, 0.01)),
        row('Visage (rond ↔ carré)', slider('face', 0, 1, 0.01)),
        row('Visage (court ↔ allongé)', slider('faceLength', 0, 1, 0.01)),
        row('Mâchoire', slider('jaw', 0, 1, 0.01)),
        row('Nez (fin ↔ large)', slider('nose', 0, 1, 0.01)),
        row('Nez (droit ↔ retroussé)', slider('noseTip', 0, 1, 0.01)),
        row('Sourire', slider('smile', 0, 1, 0.01)),
      ],
      Tenue: () => a.gear?.tenue ? [
        shopOutfit(),
      ] : [
        row('Haut', chips(OUTFITS, () => (a.outfit === 'chemise' ? 'tshirt' : a.outfit), (v) => {
          set('outfit', v);
          show('Tenue');
        })),
        row('Bas', chips(BOTTOMS, () => a.bottom, (v) => set('bottom', v))),
        row('Couleur du haut', swatches(CLOTH_COLORS, 'topColor')),
        ...(a.outfit === 'veste' ? [row('Couleur de la veste', swatches(CLOTH_COLORS, 'jacketColor'))] : []),
        row('Pantalon', swatches(CLOTH_COLORS, 'pantsColor')),
        row('Chaussures', chips(SHOE_STYLES, () => a.shoeStyle, (v) => set('shoeStyle', v))),
        row('Couleur des chaussures', swatches(CLOTH_COLORS, 'shoesColor')),
      ],
    };

    const framing: Record<string, Framing> = { Identité: 'buste', Cheveux: 'visage', Coiffure: 'visage', Visage: 'visage', Corps: 'corps', Tenue: 'corps' };
    let tabButtons: Record<string, HTMLButtonElement> = {};
    const current = () => (a.person ? realPages : pages);
    const show = (name: string) => {
      body.replaceChildren(...current()[name]());
      studio.setFraming(framing[name] ?? 'buste');
      Object.entries(tabButtons).forEach(([n, b]) => b.classList.toggle('on', n === name));
    };
    /** Onglets selon le style : la personne réaliste se choisit dans la galerie, le dessin animé se règle. */
    const buildTabs = () => {
      tabs.replaceChildren();
      tabButtons = {};
      for (const name of Object.keys(current())) {
        const b = el('button', 'tab', name);
        b.addEventListener('click', () => show(name));
        tabButtons[name] = b;
        tabs.append(b);
      }
      show('Identité');
    };
    buildTabs();

    const done = el('button', 'btn primary', firstTime ? 'C’est moi, on y va' : 'Valider');
    done.addEventListener('click', () => {
      if (!a.name) a = { ...a, name: 'Inconnu' };
      studio.dispose();
      overlay.remove();
      resolve(a);
    });
    footer.append(done);
  });
}
