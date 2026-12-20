import type { Appearance } from '../characters/appearance';
import { portraitSvg } from './portrait';

type DialogueLine = { speaker: string; text: string };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};

/** Interface par-dessus la carte : objectif, boutons, dialogues, messages. */
export class Hud {
  readonly root: HTMLElement;
  /** Heure et date du jeu : celles du téléphone. */
  private readonly clock = el('div', 'clock');
  private readonly objective = el('div', 'objective');
  private readonly objectiveTitle = el('div', 'objective-title');
  private readonly objectiveDist = el('div', 'objective-dist');
  private readonly compass = el('div', 'compass', '▲');
  readonly menuBtn = el('button', 'btn round', '☰');
  readonly actionBtn = el('button', 'action-btn');
  private readonly toastBox = el('div', 'toast');
  private readonly portrait = el('div', 'portrait');
  private readonly playerName = el('div', 'player-name', 'Nouveau');
  private readonly level = el('div', 'level', 'Niv. 1');
  private readonly xpFill = el('div', 'xp-fill');
  /** Image 3D du personnage (haut du corps) ; en attendant, le dessin simple. */
  private portraitImage: string | null = null;
  readonly bottomBar = el('div', 'bottom-bar');
  /** Menu du personnage (portrait en bas à gauche) : ouvre le créateur. */
  readonly profileBtn = el('button', 'profile');
  private toastTimer = 0;

  constructor(root: HTMLElement) {
    this.root = root;
    const info = el('div', 'objective-info');
    info.append(this.objectiveTitle, this.objectiveDist);
    this.objective.append(this.compass, info);
    this.objective.style.display = 'none';

    // Barre du bas : portrait + niveau, bouton d'action, menu.
    const bottom = this.bottomBar;
    const profile = this.profileBtn;
    profile.setAttribute('aria-label', 'Mon personnage');
    const portrait = this.portrait;
    // Portrait, puis nom et niveau en dessous, avec la barre d'expérience.
    const who = el('div', 'profile-info');
    const levelRow = el('div', 'level-row');
    const xp = el('div', 'xp');
    xp.append(this.xpFill);
    levelRow.append(this.level, xp);
    who.append(this.playerName, levelRow);
    profile.append(portrait, who);
    this.actionBtn.setAttribute('aria-label', 'Missions');
    this.actionBtn.append(el('span', 'action-icon', '✦'));
    bottom.append(profile, this.actionBtn, this.menuBtn);

    root.append(this.clock, this.objective, bottom, this.toastBox);
    this.tickClock();
    window.setInterval(() => this.tickClock(), 1000);
  }

  private tickClock(): void {
    const now = new Date();
    const date = now.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
    const time = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const text = `${time} · ${date}`;
    if (this.clock.textContent !== text) this.clock.textContent = text;
  }

  /** Met à jour le portrait et le nom affichés en bas à gauche. */
  setProfile(a: Appearance): void {
    if (!this.portraitImage) this.portrait.innerHTML = portraitSvg(a);
    this.playerName.textContent = a.name || 'Nouveau';
  }

  /** Affiche le rendu 3D du personnage dans le portrait. */
  setPortraitImage(url: string): void {
    this.portraitImage = url;
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    this.portrait.replaceChildren(img);
  }

  /** Niveau et progression vers le suivant (0..1), sous le nom. */
  setLevel(level: number, progress: number): void {
    const text = `Niv. ${level}`;
    if (this.level.textContent !== text) this.level.textContent = text;
    this.xpFill.style.width = `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%`;
  }

  setObjective(title: string | null): void {
    this.objective.style.display = title ? 'flex' : 'none';
    if (title) this.objectiveTitle.textContent = title;
  }

  /** relativeBearing : direction de l'objectif par rapport au haut de l'écran. */
  updateObjective(distance: number, relativeBearing: number): void {
    this.objectiveDist.textContent = distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`;
    this.compass.style.transform = `rotate(${relativeBearing}deg)`;
  }

  toast(msg: string, ms = 3500): void {
    this.toastBox.textContent = msg;
    this.toastBox.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastBox.classList.remove('show'), ms);
  }

  /** Affiche une suite de répliques, une par appui. */
  dialogue(lines: DialogueLine[], title?: string): Promise<void> {
    return new Promise((resolve) => {
      const overlay = el('div', 'overlay dialogue');
      const card = el('div', 'card');
      const heading = el('div', 'card-kicker', title ?? '');
      const speaker = el('div', 'speaker');
      const text = el('p', 'line');
      const next = el('button', 'btn primary', 'Suivant');
      card.append(heading, speaker, text, next);
      overlay.append(card);
      this.root.append(overlay);
      let i = 0;
      const show = () => {
        speaker.textContent = lines[i].speaker;
        text.textContent = lines[i].text;
        next.textContent = i === lines.length - 1 ? 'Continuer' : 'Suivant';
      };
      next.addEventListener('click', () => {
        i += 1;
        if (i >= lines.length) {
          overlay.remove();
          resolve();
        } else show();
      });
      show();
    });
  }

  /** Écran simple avec un titre, un texte et des boutons. Renvoie l'index choisi. */
  screen(title: string, body: string[], actions: string[]): Promise<number> {
    return new Promise((resolve) => {
      const overlay = el('div', 'overlay');
      const card = el('div', 'card');
      card.append(el('h1', title === 'IRL' ? 'title logo' : 'title', title));
      for (const p of body) card.append(el('p', 'body', p));
      const row = el('div', 'actions');
      actions.forEach((label, idx) => {
        const b = el('button', idx === 0 ? 'btn primary' : 'btn', label);
        b.addEventListener('click', () => {
          overlay.remove();
          resolve(idx);
        });
        row.append(b);
      });
      card.append(row);
      overlay.append(card);
      this.root.append(overlay);
    });
  }
}
