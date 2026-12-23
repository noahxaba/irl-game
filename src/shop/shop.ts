import { stamp } from '../map/ink';
import type { Appearance } from '../characters/appearance';
import type { DistrictUI } from '../map/district';
import { Studio } from '../ui/studio';
import { RARITIES, SLOTS, itemById, resolve, type Gear, type Item, type Slot } from './catalog';
import { countdown, dailyItems, dayEnd, noelEnd, noelItems, noelOpen } from './calendar';
import { playNoelIntro } from './noelIntro';
import './shop.css';

/**
 * Boutique et casier, en plein écran : rayons à faire défiler (événement, articles du jour), fiche d'un article
 * essayé en 3D sur le personnage du joueur, et casier pour s'équiper. L'argent est celui gagné en jouant.
 * Les cartes sont de simples images : la 3D ne tourne que sur la fiche et dans le casier.
 */
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const btn = (text: string, fn: () => void, cls = '') => {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
};
const money = (n: number) => (n ? '$' + n.toLocaleString('fr-FR') : 'Offert');
const image = (id: string) => `./ui/boutique/${id}.webp`;

export type ShopHost = {
  root: HTMLElement;
  district: DistrictUI;
  appearance: () => Appearance;
  /** Enregistre et applique ce que porte le joueur. */
  wear: (change: Partial<Appearance>) => void;
  opened: () => void;
  closed: () => void;
};

let introSeen = false;

export class Shop {
  private readonly page = el('div', 'overlay shop');
  private readonly main = el('div', 'sh-main');
  private readonly wallet = el('div', 'sh-wallet');
  private readonly tabs = new Map<string, HTMLButtonElement>();
  private readonly timers: { node: HTMLElement; end: () => Date }[] = [];
  private studio: Studio | null = null;
  private clock = 0;
  private scroll = 0;
  private day = '';

  constructor(private readonly host: ShopHost) {
    this.page.setAttribute('role', 'dialog');
    this.page.setAttribute('aria-label', 'Boutique');
    const bar = el('div', 'sh-bar'), nav = el('div', 'sh-nav');
    const back = btn('', () => this.back(), 'sh-back');
    back.setAttribute('aria-label', 'Retour');
    back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 4 7 12l8 8" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    for (const name of ['Boutique', 'Casier']) {
      const b = btn(name, () => (name === 'Casier' ? this.locker() : this.shelves()));
      this.tabs.set(name, b);
      nav.append(b);
    }
    bar.append(back, nav, this.wallet);
    this.page.append(bar, this.main);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.page.isConnected) this.back(); });
  }

  open(): void {
    if (this.page.isConnected) return;
    this.host.root.append(this.page);
    this.host.opened();
    this.scroll = 0;
    this.shelves();
    this.clock = window.setInterval(() => this.tick(), 1000);
    if (noelOpen() && !introSeen) this.intro();
  }

  private close(): void {
    window.clearInterval(this.clock);
    this.dropStudio();
    this.main.replaceChildren();
    this.page.remove();
    this.host.closed();
  }

  private back(): void {
    if (this.page.dataset.view === 'fiche') this.shelves();
    else this.close();
  }

  private intro(): void {
    introSeen = true;
    this.page.classList.add('waiting');
    void playNoelIntro(this.page).then(() => {
      this.page.classList.remove('waiting');
      this.main.classList.remove('enter');
      void this.main.offsetWidth; // relance l'arrivée des cartes
      this.main.classList.add('enter');
    });
  }

  private owns = (i: Item) => this.host.district.state.items.includes(i.id);
  private gear = (): Gear => this.host.appearance().gear ?? {};

  private view(name: 'rayons' | 'fiche' | 'casier', tab: string): void {
    if (this.page.dataset.view === 'rayons') this.scroll = this.main.scrollTop;
    this.page.dataset.view = name;
    this.timers.length = 0;
    this.main.replaceChildren();
    this.main.classList.remove('enter');
    this.tabs.forEach((b, n) => { b.classList.toggle('on', n === tab); b.setAttribute('aria-pressed', String(n === tab)); });
    this.wallet.replaceChildren(stamp('cash'), el('span', '', '$' + this.host.district.state.cash.toLocaleString('fr-FR')));
  }

  private tick(): void {
    // À minuit, le rayon du jour change tout seul.
    if (this.page.dataset.view === 'rayons' && this.day !== new Date().toDateString()) return this.shelves();
    for (const t of this.timers) {
      const text = countdown(t.end());
      if (t.node.textContent !== text) t.node.textContent = text;
    }
  }

  private timer(end: () => Date): HTMLElement {
    const box = el('span', 'sh-timer'), text = el('span', '', countdown(end()));
    box.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="14" r="8" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 14V9.500M9.500 2.500h5M12 3v3" stroke="currentColor" stroke-width="2.600" stroke-linecap="round"/></svg>';
    box.append(text);
    this.timers.push({ node: text, end });
    return box;
  }

  // --- Rayons -----------------------------------------------------------------------------------

  private shelves(): void {
    this.dropStudio();
    this.view('rayons', 'Boutique');
    this.day = new Date().toDateString();
    this.page.classList.toggle('noel', noelOpen());
    if (noelOpen()) {
      const snow = el('div', 'sh-snowfall');
      snow.setAttribute('aria-hidden', 'true');
      const s = this.shelf('Noël en ville', noelItems(), () => noelEnd(), 'fete');
      const replay = btn('Revoir l’ouverture', () => this.intro(), 'sh-replay');
      s.querySelector('.sh-shelf-head')!.append(replay);
      this.main.append(snow, s);
    }
    const daily = this.shelf('Du jour', dailyItems(), () => dayEnd(), '');
    this.main.append(daily, el('p', 'sh-note', 'Tout s’achète avec l’argent gagné en jouant : livraisons, défis et balades.'));
    this.main.classList.add('enter');
    this.main.scrollTop = this.scroll;
  }

  private shelf(title: string, items: Item[], end: () => Date, cls: string): HTMLElement {
    const s = el('section', 'sh-shelf ' + cls), head = el('div', 'sh-shelf-head'), row = el('div', 'sh-row');
    head.append(el('h2', '', title), this.timer(end));
    items.forEach((item, i) => {
      const c = this.card(item);
      c.style.setProperty('--i', String(Math.min(i, 6)));
      row.append(c);
    });
    // Barre de défilement sous le rayon, comme un curseur.
    const bar = el('div', 'sh-progress'), thumb = el('i');
    bar.append(thumb);
    const sync = () => {
      const w = row.clientWidth / Math.max(1, row.scrollWidth);
      bar.style.visibility = w > 0.99 ? 'hidden' : '';
      thumb.style.transform = `translateX(${(row.scrollLeft / Math.max(1, row.scrollWidth)) * 100}%) scaleX(${w})`;
    };
    row.addEventListener('scroll', sync, { passive: true });
    requestAnimationFrame(sync);
    s.append(head, row, bar);
    return s;
  }

  private card(item: Item): HTMLElement {
    const big = item.slot === 'tenue', owned = this.owns(item);
    const c = btn('', () => this.detail(item), `sh-card ${big ? 'big' : 'small'} ${item.event ?? ''} ${item.id}`);
    c.style.setProperty('--tone', RARITIES[item.rarity].color);
    c.style.setProperty('--look', item.styles[0].swatch);
    const art = el('img');
    art.src = image(item.id);
    art.alt = '';
    art.decoding = 'async';
    art.draggable = false;
    const plate = el('div', 'sh-plate'), price = el('div', 'sh-price' + (owned ? ' owned' : ''));
    if (owned) price.textContent = 'Dans ton casier';
    else { if (item.price) price.append(stamp('cash')); price.append(money(item.price)); }
    plate.append(el('strong', '', item.name), price);
    c.append(art, plate);
    if (item.tag && !owned) c.append(el('span', 'sh-tag', item.tag));
    return c;
  }

  // --- Scène 3D ---------------------------------------------------------------------------------

  private stage(gear: Gear, slot: Slot, poster?: string): HTMLElement {
    const box = el('div', 'sh-stage');
    if (poster) {
      const p = el('img', 'sh-poster');
      p.src = image(poster);
      p.alt = '';
      box.append(p);
    }
    const s = new Studio({ ...this.host.appearance(), gear }, false, slot === 'tete' ? 'tete' : 'tenue');
    s.resetTurn(slot === 'dos' ? 2.6 : 0.25);
    s.onReady = () => box.classList.add('ready');
    this.studio = s;
    box.append(el('div', 'sh-podium'), s.element, el('span', 'sh-hint', 'Glisse pour tourner'));
    return box;
  }

  private dropStudio(): void {
    this.studio?.dispose();
    this.studio = null;
  }

  // --- Fiche ------------------------------------------------------------------------------------

  private detail(item: Item): void {
    this.dropStudio();
    this.view('fiche', 'Boutique');
    let style = 0;
    const worn = resolve(this.gear()[item.slot]);
    if (worn?.item === item) style = worn.style;
    const tried = (): Gear => ({ ...this.gear(), [item.slot]: `${item.id}:${style}` });
    const wrap = el('div', 'sh-detail');
    wrap.style.setProperty('--tone', RARITIES[item.rarity].color);
    const panel = el('div', 'sh-panel'), action = el('div', 'sh-action'), looks = el('div', 'sh-styles');
    const kicker = el('div', 'sh-kicker');
    kicker.append(el('b', '', RARITIES[item.rarity].label), ` · ${SLOTS[item.slot]}${item.event ? ' · Noël en ville' : ''}`);
    if (item.styles.length > 1) item.styles.forEach((s, i) => {
      const b = btn(s.name, () => {
        style = i;
        this.studio?.setAppearance({ ...this.host.appearance(), gear: tried() });
        refresh();
      });
      const dot = el('i');
      dot.style.background = s.swatch;
      b.prepend(dot);
      looks.append(b);
    });
    const refresh = (message = '') => {
      [...looks.children].forEach((b, i) => b.classList.toggle('on', i === style));
      const cash = this.host.district.state.cash, id = `${item.id}:${style}`;
      const b = btn('', () => {}, 'sh-buy');
      if (this.owns(item)) {
        const on = this.gear()[item.slot] === id;
        b.textContent = on ? 'Équipé' : 'Équiper';
        b.classList.add(on ? 'done' : 'equip');
        b.disabled = on;
        b.addEventListener('click', () => { this.host.wear({ gear: tried() }); refresh(); });
      } else if (cash < item.price) {
        b.textContent = `Il te manque ${money(item.price - cash)}`;
        b.disabled = true;
      } else {
        b.append(item.price ? 'Acheter' : 'Recevoir le cadeau');
        if (item.price) b.append(el('span', '', money(item.price)));
        b.addEventListener('click', () => {
          try {
            this.host.district.buy(item.id);
          } catch (e) {
            return refresh((e as Error).message);
          }
          this.wallet.lastElementChild!.textContent = '$' + this.host.district.state.cash.toLocaleString('fr-FR');
          this.celebrate(wrap);
          refresh();
        });
      }
      action.replaceChildren(b);
      const poor = !this.owns(item) && cash < item.price;
      if (message || poor) action.append(el('p', '', message || 'Une livraison depuis Le Relais rapporte $150.'));
    };
    panel.append(kicker, el('h2', '', item.name), el('p', 'sh-text', item.text), looks, action);
    if (item.styles.length < 2) looks.remove();
    wrap.append(this.stage(tried(), item.slot, item.id), panel);
    this.main.append(wrap);
    this.main.scrollTop = 0;
    refresh();
  }

  private celebrate(wrap: HTMLElement): void {
    const box = el('div', 'sh-won');
    box.append(el('strong', '', 'C’est à toi !'));
    for (let i = 0; i < 22; i++) {
      const p = el('i'), a = (i / 22) * Math.PI * 2, d = 26 + Math.random() * 26;
      p.style.cssText = `--x:${(Math.cos(a) * d).toFixed(0)}vmin;--y:${(Math.sin(a) * d).toFixed(0)}vmin;--c:${['#ffd36e', '#ff5f8d', '#fff6e0', '#7be0a8', '#7fc8ff'][i % 5]}`;
      box.append(p);
    }
    wrap.append(box);
    window.setTimeout(() => box.remove(), 1700);
  }

  // --- Casier -----------------------------------------------------------------------------------

  private slot: Slot = 'tenue';
  private locker(): void {
    this.dropStudio();
    this.view('casier', 'Casier');
    const wrap = el('div', 'sh-detail sh-locker'), panel = el('div', 'sh-panel'), slots = el('div', 'sh-slots'), looks = el('div', 'sh-styles'), grid = el('div', 'sh-grid');
    const equip = (value: string | undefined) => {
      const change: Partial<Appearance> = { gear: { ...this.gear(), [this.slot]: value } };
      // Avant la nouvelle boutique, les tenues recoloraient les vêtements : « D'origine » les rend.
      if (this.slot === 'tenue' && !value) try { Object.assign(change, this.host.district.takeOriginal() ?? {}); } catch { /* la tenue change quand même */ }
      this.host.wear(change);
      this.studio?.setAppearance(this.host.appearance());
      draw();
    };
    const draw = () => {
      const worn = resolve(this.gear()[this.slot]);
      slots.replaceChildren(...(Object.keys(SLOTS) as Slot[]).map((s) => {
        const b = btn(SLOTS[s], () => {
          this.slot = s;
          this.studio?.setFraming(s === 'tete' ? 'tete' : 'tenue');
          this.studio?.resetTurn(s === 'dos' ? 2.6 : 0.25);
          draw();
        });
        b.classList.toggle('on', s === this.slot);
        return b;
      }));
      looks.replaceChildren();
      if (worn && worn.item.styles.length > 1) worn.item.styles.forEach((s, i) => {
        const b = btn(s.name, () => equip(`${worn.item.id}:${i}`)), dot = el('i');
        dot.style.background = s.swatch;
        b.prepend(dot);
        b.classList.toggle('on', i === worn.style);
        looks.append(b);
      });
      const none = btn('', () => equip(undefined), 'sh-mini none');
      none.append(el('strong', '', this.slot === 'tenue' ? 'D’origine' : 'Rien'));
      none.classList.toggle('on', !worn);
      grid.replaceChildren(none);
      const mine = this.host.district.state.items.map(itemById).filter((i): i is Item => i?.slot === this.slot);
      for (const item of mine) {
        const b = btn('', () => { if (worn?.item !== item) equip(`${item.id}:0`); }, 'sh-mini');
        b.style.setProperty('--tone', RARITIES[item.rarity].color);
        b.style.setProperty('--look', item.styles[0].swatch);
        const i = el('img');
        i.src = image(item.id);
        i.alt = '';
        b.append(i, el('strong', '', item.name));
        b.classList.toggle('on', worn?.item === item);
        grid.append(b);
      }
      if (mine.length < 2) grid.append(btn('Voir la boutique', () => this.shelves(), 'sh-mini more'));
    };
    draw();
    panel.append(slots, looks, grid);
    wrap.append(this.stage(this.gear(), this.slot), panel);
    this.main.append(wrap);
    this.main.scrollTop = 0;
  }
}

