/**
 * P1.5 selection screens: game mode, map, level (Time Trial), challenge, confirmation.
 * DOM only. What is shown comes from src/game/modes.ts; which screen may follow is decided by ScreenFlow.
 */
import { button, el, setSelected } from './components';
import { ICONS } from './icons';
import {
  MODE_CATEGORIES, challengeSlots, getCategory, mapFacts, mapsForCategory, previewFor, timeTrialLevels, Selection,
  type ModeCategory, type ModeId,
} from '../game/modes';
import type { MapDefinition } from '../maps/types';

export interface SelectHandlers {
  onBack(): void;
  /** Open the screen that belongs to the chosen category. */
  onOpenMode(id: ModeId): void;
  onContinueMap(): void;
  /** Load the map and enter it. Rejects when loading fails. */
  onStartMap(mapId: string): Promise<void>;
  onNotice(text: string): void;
}

/** One short description per mode, written to differ from each other and to claim only what exists. */
const MODE_BLURB: Record<string, string> = {
  driving: 'Free driving through open city and highway locations.',
  drifting: 'Drift through urban stunt maps built around ramps, obstacles and drift areas.',
  explore: 'Explore four varied regions at your own pace. Driving and drifting are both allowed.',
  'time-trial': 'Beat the clock on a straight 1 km route.',
  challenges: 'Race objectives with rising difficulty.',
};

/** Mode-specific facts: counts and map names come from the real map list; planned modes say so plainly. */
function modeFacts(id: string): Array<[string, string]> {
  const names = mapsForCategory(id as ModeId).map((m) => m.name).join(', ');
  const n = String(mapsForCategory(id as ModeId).length);
  switch (id) {
    case 'driving': return [['Maps', n], ['Locations', names]];
    case 'drifting': return [['Maps', n], ['Locations', names]];
    case 'explore': return [['Regions', n], ['Locations', names], ['Allowed', 'Driving and drifting']];
    case 'time-trial': return [['Levels', 'About 100 planned'], ['Status', 'Not built yet. Not playable.']];
    case 'challenges': return [['Challenges', '50 to 100 planned'], ['Status', 'Not built yet. Not playable.']];
    default: return [];
  }
}

export class SelectScreens {
  readonly sel = new Selection();
  readonly modes: HTMLElement;
  readonly maps: HTMLElement;
  readonly levels: HTMLElement;
  readonly challenges: HTMLElement;
  readonly confirm: HTMLElement;

  private modeCards = new Map<string, HTMLButtonElement>();
  private modeInfo!: { title: HTMLElement; text: HTMLElement; status: HTMLElement; go: HTMLButtonElement };
  private mapTitle!: HTMLElement;
  private mapRow!: HTMLElement;
  private mapCards = new Map<string, HTMLButtonElement>();
  private mapInfo!: { title: HTMLElement; text: HTMLElement; facts: HTMLElement; go: HTMLButtonElement };
  private levelCards: HTMLButtonElement[] = [];
  private levelInfo!: { title: HTMLElement; rows: HTMLElement; go: HTMLButtonElement };
  private challengeCards: HTMLButtonElement[] = [];
  private challengeInfo!: { title: HTMLElement; rows: HTMLElement; go: HTMLButtonElement };
  private pickedLevel = 0;
  private pickedChallenge = 0;
  private confirmTitle!: HTMLElement;
  private confirmText!: HTMLElement;
  private confirmFacts!: HTMLElement;
  private confirmPreview!: HTMLElement;
  private confirmStatus!: HTMLElement;
  private startBtn!: HTMLButtonElement;
  private backBtns: HTMLButtonElement[] = [];

  constructor(private readonly h: SelectHandlers) {
    this.modes = this.buildModes();
    this.maps = this.buildMaps();
    this.levels = this.buildLevels();
    this.challenges = this.buildChallenges();
    this.confirm = this.buildConfirm();
  }

  // ---------- shared pieces ----------

  private shell(cls: string, label: string, title: string): { root: HTMLElement; main: HTMLElement; info: HTMLElement; back: HTMLButtonElement; titleEl: HTMLElement } {
    const root = el('section', `screen sel ${cls}`);
    root.setAttribute('aria-label', label);
    const head = el('div', 'screen-head');
    const back = button({ label: 'Back', kind: 'secondary', icon: 'back', onClick: () => this.h.onBack() });
    this.backBtns.push(back);
    const titleEl = el('h2', 'screen-head__title', title);
    head.append(back, titleEl);
    const body = el('div', 'sel__body');
    const main = el('div', 'sel__main');
    const info = el('aside', 'ui-panel sel__info');
    body.append(main, info);
    root.append(head, body);
    return { root, main, info, back, titleEl };
  }

  private infoBlock(info: HTMLElement): { title: HTMLElement; text: HTMLElement; extra: HTMLElement } {
    const title = el('h3', 'ui-title sel__info-title');
    const text = el('p', 'ui-text sel__info-text');
    const extra = el('div', 'sel__facts');
    info.append(title, text, extra);
    return { title, text, extra };
  }

  private rows(host: HTMLElement, rows: Array<[string, string]>): void {
    host.replaceChildren();
    for (const [k, v] of rows) {
      const r = el('div', 'sel__fact');
      r.append(el('span', 'sel__fact-k', k), el('span', 'sel__fact-v', v));
      host.append(r);
    }
  }

  private action(info: HTMLElement, label: string, onClick: () => void): HTMLButtonElement {
    const b = button({ label, kind: 'primary', onClick });
    b.classList.add('sel__go');
    info.append(b);
    return b;
  }

  private static enable(b: HTMLButtonElement, on: boolean): void {
    b.setAttribute('aria-disabled', on ? 'false' : 'true');
    b.classList.toggle('is-disabled', !on);
  }

  // ---------- game mode ----------

  private buildModes(): HTMLElement {
    const s = this.shell('sel--modes', 'Game mode', 'Game mode');
    const row = el('div', 'sel__row sel__row--modes');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Game modes');
    for (const c of MODE_CATEGORIES) {
      const b = el('button', `sel-card sel-card--mode ${c.kind === 'maps' ? 'is-available' : 'is-planned'}`);
      b.type = 'button';
      b.dataset.mode = c.id;
      const art = el('span', 'sel-card__art');
      const img = document.createElement('img');
      img.className = 'sel-card__img';
      img.alt = '';
      img.decoding = 'async';
      img.draggable = false;
      img.src = `/assets/modes/${c.id}.jpg`;
      img.addEventListener('error', () => img.remove());
      art.append(img);
      b.append(art, el('span', 'sel-card__name', c.title), el('span', `sel-card__state sel-card__state--${c.kind === 'maps' ? 'ready' : 'planned'}`, c.status));
      b.addEventListener('click', () => this.pickMode(c));
      this.modeCards.set(c.id, b);
      row.append(b);
    }
    s.main.append(row);
    const ib = this.infoBlock(s.info);
    const go = this.action(s.info, 'Next', () => {
      if (this.sel.mode) this.h.onOpenMode(this.sel.mode);
    });
    this.modeInfo = { title: ib.title, text: ib.text, status: ib.extra, go };
    this.refreshModes();
    return s.root;
  }

  private pickMode(c: ModeCategory): void {
    this.sel.pickMode(c.id);
    this.refreshModes();
  }

  refreshModes(): void {
    const cur = this.sel.mode ? getCategory(this.sel.mode) : undefined;
    setSelected(this.modeCards.values(), cur ? (this.modeCards.get(cur.id) ?? null) : null);
    this.modeInfo.title.textContent = cur ? cur.title : 'Choose a game mode';
    this.modeInfo.text.textContent = cur ? MODE_BLURB[cur.id] ?? cur.description : 'Select one of the five modes.';
    this.rows(this.modeInfo.status, cur ? modeFacts(cur.id) : []);
    SelectScreens.enable(this.modeInfo.go, !!cur);
    const label = cur?.kind === 'maps' ? 'Choose map' : cur?.kind === 'levels' ? 'Choose level' : cur?.kind === 'challenges' ? 'Choose challenge' : 'Next';
    const span = this.modeInfo.go.querySelector('span');
    if (span) span.textContent = label;
  }

  // ---------- maps ----------

  private buildMaps(): HTMLElement {
    const s = this.shell('sel--maps', 'Map selection', 'Choose a map');
    this.mapTitle = s.titleEl;
    this.mapRow = el('div', 'sel__row sel__row--maps');
    this.mapRow.setAttribute('role', 'group');
    s.main.append(this.mapRow);
    const ib = this.infoBlock(s.info);
    const go = this.action(s.info, 'Continue', () => {
      if (this.sel.mapId) this.h.onContinueMap();
    });
    this.mapInfo = { title: ib.title, text: ib.text, facts: ib.extra, go };
    return s.root;
  }

  private previewEl(d: MapDefinition, cls: string): HTMLElement {
    const p = previewFor(d);
    const e = el('span', `map-preview map-preview--${p.weather} ${cls}`);
    e.style.setProperty('--pv-sky', p.sky);
    e.style.setProperty('--pv-horizon', p.horizon);
    e.style.setProperty('--pv-ridge', p.ridge ?? 'transparent');
    e.style.setProperty('--pv-ground', p.ground);
    e.setAttribute('aria-hidden', 'true');
    e.append(el('span', 'map-preview__ridge'), el('span', 'map-preview__ground'), el('span', 'map-preview__wx'));
    // location thumbnail (public/assets/maps/<id>.jpg); the colour preview stays underneath if it fails to load
    const img = document.createElement('img');
    img.className = 'map-preview__img';
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = `/assets/maps/${d.id}.jpg`;
    img.addEventListener('error', () => img.remove());
    e.append(img);
    return e;
  }

  /** Fill the map screen for the current mode. Only that mode's maps are created. */
  showMaps(): void {
    const c = this.sel.mode ? getCategory(this.sel.mode) : undefined;
    if (!c || !this.sel.mode) return;
    const maps = mapsForCategory(this.sel.mode);
    this.mapTitle.textContent = c.title;
    this.mapRow.setAttribute('aria-label', `${c.title} maps`);
    this.mapRow.replaceChildren();
    this.mapRow.dataset.count = String(maps.length);
    this.mapCards.clear();
    for (const d of maps) {
      const b = el('button', 'sel-card sel-card--map');
      b.type = 'button';
      b.dataset.map = d.id;
      b.append(this.previewEl(d, 'sel-card__preview'), el('span', 'sel-card__name', d.name), el('span', 'sel-card__state sel-card__state--ready', 'Select'));
      b.addEventListener('click', () => {
        if (this.sel.pickMap(d.id)) this.refreshMaps();
      });
      this.mapCards.set(d.id, b);
      this.mapRow.append(b);
    }
    this.refreshMaps();
  }

  private refreshMaps(): void {
    const id = this.sel.mapId;
    const d = id ? maps(this.sel.mode, id) : undefined;
    setSelected(this.mapCards.values(), id ? (this.mapCards.get(id) ?? null) : null);
    for (const [k, b] of this.mapCards) {
      const st = b.querySelector('.sel-card__state');
      if (st) st.textContent = k === id ? 'Selected' : 'Select';
    }
    this.mapInfo.title.textContent = d ? d.name : 'Choose a map';
    this.mapInfo.text.textContent = d ? d.description : 'Select a map to see its details.';
    this.rows(this.mapInfo.facts, d ? mapFacts(d) : []);
    SelectScreens.enable(this.mapInfo.go, !!d);
  }

  // ---------- Time Trial ----------

  private buildLevels(): HTMLElement {
    const s = this.shell('sel--levels', 'Time Trial levels', 'Time Trial');
    const grid = el('div', 'sel__grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Time Trial levels');
    for (const lv of timeTrialLevels()) {
      const b = el('button', 'sel-slot');
      b.type = 'button';
      b.dataset.level = String(lv.number);
      b.append(el('span', 'sel-slot__num', String(lv.number)));
      if (lv.locked) {
        b.classList.add('is-locked');
        b.setAttribute('aria-disabled', 'true');
        b.insertAdjacentHTML('beforeend', ICONS.lock);
      }
      b.setAttribute('aria-label', `Level ${lv.number}${lv.locked ? ', locked' : ''}`);
      b.addEventListener('click', () => {
        if (lv.locked) return this.h.onNotice('Locked. Levels are not built yet.');
        this.pickedLevel = lv.number;
        this.refreshLevels();
      });
      this.levelCards.push(b);
      grid.append(b);
    }
    s.main.append(grid);
    const ib = this.infoBlock(s.info);
    const go = this.action(s.info, 'Start', () => this.h.onNotice('Time Trial is not playable yet. The 1 km route is not built.'));
    this.levelInfo = { title: ib.title, rows: ib.extra, go };
    s.info.insertBefore(el('p', 'menu__note', '100 levels planned. None are playable yet.'), ib.title);
    ib.text.textContent = 'A separate straight 1 km route. Level selection only for now.';
    this.refreshLevels();
    return s.root;
  }

  refreshLevels(): void {
    const n = this.pickedLevel;
    setSelected(this.levelCards, n ? (this.levelCards[n - 1] ?? null) : null);
    this.levelInfo.title.textContent = n ? `Level ${n}` : 'Choose a level';
    this.rows(this.levelInfo.rows, n ? [['Route', '1 km straight (not built)'], ['Best time', 'No record'], ['Status', 'Unlocked, not playable yet']] : []);
    SelectScreens.enable(this.levelInfo.go, !!n);
  }

  // ---------- Racing Challenges ----------

  private buildChallenges(): HTMLElement {
    const s = this.shell('sel--challenges', 'Racing Challenges', 'Racing Challenges');
    const grid = el('div', 'sel__grid sel__grid--wide');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', 'Racing Challenges');
    for (const c of challengeSlots()) {
      const b = el('button', 'sel-slot sel-slot--challenge');
      b.type = 'button';
      b.dataset.challenge = String(c.number);
      const bars = el('span', 'sel-slot__diff');
      for (let i = 0; i < 5; i++) bars.append(el('i'));
      b.append(el('span', 'sel-slot__num', String(c.number)), bars);
      if (c.locked) {
        b.classList.add('is-locked');
        b.setAttribute('aria-disabled', 'true');
      }
      b.setAttribute('aria-label', `Challenge ${c.number}${c.locked ? ', locked' : ''}, difficulty not set`);
      b.addEventListener('click', () => {
        if (c.locked) return this.h.onNotice('Locked. Challenges are not built yet.');
        this.pickedChallenge = c.number;
        this.refreshChallenges();
      });
      this.challengeCards.push(b);
      grid.append(b);
    }
    s.main.append(grid);
    const ib = this.infoBlock(s.info);
    const go = this.action(s.info, 'Start', () => this.h.onNotice('Racing Challenges are not playable yet. No challenge is designed.'));
    this.challengeInfo = { title: ib.title, rows: ib.extra, go };
    s.info.insertBefore(el('p', 'menu__note', '50 to 100 planned. None are designed yet.'), ib.title);
    ib.text.textContent = 'Challenge cards only. Objectives, difficulty and rewards are not defined yet.';
    this.refreshChallenges();
    return s.root;
  }

  refreshChallenges(): void {
    const n = this.pickedChallenge;
    setSelected(this.challengeCards, n ? (this.challengeCards[n - 1] ?? null) : null);
    this.challengeInfo.title.textContent = n ? `Challenge ${n}` : 'Choose a challenge';
    this.rows(this.challengeInfo.rows, n ? [['Objective', 'Not defined yet'], ['Difficulty', 'Not set'], ['Reward', 'None defined'], ['Status', 'Not playable yet']] : []);
    SelectScreens.enable(this.challengeInfo.go, !!n);
  }

  // ---------- confirmation ----------

  private buildConfirm(): HTMLElement {
    const s = this.shell('sel--confirm', 'Confirm selection', 'Confirm');
    this.confirmPreview = el('div', 'confirm__preview');
    s.main.append(this.confirmPreview);
    s.main.classList.add('sel__main--confirm');
    const ib = this.infoBlock(s.info);
    this.confirmTitle = ib.title;
    this.confirmText = ib.text;
    this.confirmFacts = ib.extra;
    this.confirmStatus = el('p', 'ui-text sel__status');
    this.confirmStatus.setAttribute('role', 'status');
    s.info.append(this.confirmStatus);
    this.startBtn = this.action(s.info, 'Start driving', () => void this.start());
    return s.root;
  }

  showConfirm(): void {
    const id = this.sel.mapId;
    const d = id ? maps(this.sel.mode, id) : undefined;
    const c = this.sel.mode ? getCategory(this.sel.mode) : undefined;
    if (!d || !c) return;
    this.confirmPreview.replaceChildren(this.previewEl(d, 'confirm__art'));
    this.confirmTitle.textContent = d.name;
    this.confirmText.textContent = `${c.title}. ${d.description}`;
    this.rows(this.confirmFacts, mapFacts(d));
    this.confirmStatus.textContent = 'Ready to start';
    this.confirmStatus.dataset.state = 'ready';
    this.setStartLabel('Start driving');
    SelectScreens.enable(this.startBtn, true);
    this.setBackDisabled(false);
  }

  private setStartLabel(t: string): void {
    const span = this.startBtn.querySelector('span');
    if (span) span.textContent = t;
  }

  private setBackDisabled(on: boolean): void {
    for (const b of this.backBtns) b.setAttribute('aria-disabled', on ? 'true' : 'false');
  }

  get loading(): boolean {
    return this.sel.busy;
  }

  private async start(): Promise<void> {
    if (this.sel.busy || this.startBtn.getAttribute('aria-disabled') === 'true') return;
    SelectScreens.enable(this.startBtn, false);
    this.setBackDisabled(true);
    this.confirmStatus.textContent = 'Loading map...';
    this.confirmStatus.dataset.state = 'busy';
    try {
      await this.sel.start((id) => this.h.onStartMap(id));
    } catch (e) {
      this.confirmStatus.dataset.state = 'error';
      this.confirmStatus.textContent = `Could not load the map: ${e instanceof Error ? e.message : String(e)}`;
      this.setStartLabel('Try again');
      SelectScreens.enable(this.startBtn, true);
    } finally {
      this.setBackDisabled(false); // success too: the Back buttons must work again when the player returns later
    }
  }
}

function maps(mode: ModeId | null, id: string): MapDefinition | undefined {
  return mode ? mapsForCategory(mode).find((m) => m.id === id) : undefined;
}
