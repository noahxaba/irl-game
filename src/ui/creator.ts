import {
  BEARDS, BOTTOMS, SHOE_STYLES, CLOTH_COLORS, EXPRESSIONS, EYE_COLORS, HAIR_COLORS, HAIR_STYLES, OUTFITS, SKIN_TONES, randomAppearance,
  type Appearance,
} from '../characters/appearance';
import { Studio, type Framing } from './studio';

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
    // Gestes à essayer sur le personnage.
    const gestures = el('div', 'studio-emotes');
    for (const [kind, label] of [['salut', '👋 Salut'], ['danse', '🕺 Danse'], ['victoire', '🏆 Victoire']] as const) {
      const b = el('button', 'studio-emote', label);
      b.addEventListener('click', () => studio.emote(kind));
      gestures.append(b);
    }
    overlay.append(studio.element, turn, gestures, panel);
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
    const slider = (key: 'build' | 'traits' | 'shoulders' | 'hips' | 'height' | 'hero' | 'face' | 'jaw' | 'nose' | 'smile', min: number, max: number, step: number) => {
      const s = el('input', 'slider') as HTMLInputElement;
      s.type = 'range';
      s.min = String(min);
      s.max = String(max);
      s.step = String(step);
      s.value = String(a[key]);
      s.addEventListener('input', () => set(key, Number(s.value)));
      return s;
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
        return [row('Nom', name), row('Peau', swatches(SKIN_TONES, 'skin')), row('Inspiration', rnd)];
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
        row('Visage (rond ↔ carré)', slider('face', 0, 1, 0.01)),
        row('Mâchoire', slider('jaw', 0, 1, 0.01)),
        row('Nez', slider('nose', 0, 1, 0.01)),
        row('Sourire', slider('smile', 0, 1, 0.01)),
      ],
      Tenue: () => [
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

    const framing: Record<string, Framing> = { Identité: 'buste', Cheveux: 'visage', Visage: 'visage', Corps: 'corps', Tenue: 'corps' };
    const tabButtons: Record<string, HTMLButtonElement> = {};
    const show = (name: string) => {
      body.replaceChildren(...pages[name]());
      studio.setFraming(framing[name] ?? 'buste');
      Object.entries(tabButtons).forEach(([n, b]) => b.classList.toggle('on', n === name));
    };
    for (const name of Object.keys(pages)) {
      const b = el('button', 'tab', name);
      b.addEventListener('click', () => show(name));
      tabButtons[name] = b;
      tabs.append(b);
    }
    show('Identité');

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
