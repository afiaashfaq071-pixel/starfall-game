import { button, chip, el, progressBar, setSelected, type ProgressBar } from './components';
import type { FeatureId, ScreenId } from './flow';
import { computeMenuLayout, computeShowroomLayout, type ShowroomLayout } from './menu-layout';
import type { StartupProgress } from '../app/startup';
import type { LoadingMeter } from '../app/loading-meter';
import { GARAGE_OPTIONS, MAX_LEVEL, UPGRADE_IDS, PAINTS, UPGRADE_LABEL, findPaint, isUpgrade, type Garage, type GarageOption } from '../game/garage';
import type { ControlLayout, FpsOption } from '../save/settings';
import { FPS_OPTIONS } from '../save/settings';
import { SelectScreens } from './select-screens';
import { mapsForCategory, type ModeId } from '../game/modes';
import { TIERS, TIER_NAMES, type TierName } from '../quality';

export const FADE_MS = 260;
/** Loading-screen artwork. The circular emblem (gripline-logo.jpg) is the application icon only and is never shown in the UI. */
export const BANNER_URL = '/assets/branding/gripline-banner.jpg';

export interface UiHandlers {
  onSplashSkip(): void;
  onPlay(): void;
  onFeature(f: FeatureId): void;
  /** Open a real screen (garage or settings) from the showroom. */
  onNavigate(to: 'garage' | 'settings' | 'modes'): void;
  /** Game mode chosen: open the screen for it. */
  onOpenMode(id: ModeId): void;
  onContinueMap(): void;
  /** Load the chosen map and enter it. Rejects when loading fails. */
  onStartMap(mapId: string): Promise<void>;
  onBack(): void;
  onTestDrive(): void;
  onRetry(): void;
  onFullscreen(): void;
  /** Change graphics quality. Resolves with the tier actually applied. */
  onQuality(name: TierName): Promise<TierName>;
  getQuality(): TierName;
  /** Pause menu actions. */
  onResume(): void;
  onRetryRun(): void;
  onExitToMenu(): void;
  onFps(fps: FpsOption): FpsOption;
  getFps(): FpsOption;
  /** Mobile control layout: apply and save. Returns what is now in force. */
  onControls(layout: ControlLayout): ControlLayout;
  getControls(): ControlLayout;
  /** Garage data: wallet, upgrades and paint (pending until DONE). */
  garage: Garage;
  /** Show this body colour on the car (preview while choosing, or the saved colour after leaving). */
  onPaint(hex: number): void;
  /** Manual turning of the main-menu car by pointer drag. */
  onMenuDrag(phase: 'start' | 'move' | 'end', dx: number, dy: number): void;
  /** Layout changed (first call and on resize): the caller decides the 3D view shift for the current screen. */
  onLayout(l: ShowroomLayout): void;
}

const FEATURES: Record<FeatureId, { title: string; text: string }> = {
  play: { title: 'Play', text: 'Game modes and map selection are not built yet. They arrive in a later update.' },
  garage: { title: 'Garage', text: 'The garage is not available here.' },
  modification: { title: 'Modification', text: 'Car modification is not built yet. It arrives in a later update.' },
  settings: { title: 'Settings', text: 'Settings are not available here.' },
  store: { title: 'Store', text: 'The store is not built yet. There is no real or in-game purchasing.' },
  challenges: { title: 'Challenges', text: 'Challenges are not built yet. They arrive in a later update.' },
  progress: { title: 'Progress', text: 'Progress tracking is not built yet. It arrives in a later update.' },
  premium: { title: 'Premium', text: 'Premium membership is not built yet. Nothing can be bought or joined.' },
  rewards: { title: 'Rewards', text: 'Daily rewards are not built yet. They arrive in a later update.' },
};

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

const TIER_LABEL: Record<TierName, string> = { low: 'Low', medium: 'Medium', high: 'High' };

/** Facts about a tier, read from the real tier data so the text cannot drift from what the tier does. */
export function describeTier(name: TierName): string {
  const t = TIERS[name];
  const shadows = t.shadowQuality === 'off' ? 'Shadows off' : t.shadowQuality === 'low' ? 'Soft shadows, low detail' : 'Shadows, high detail';
  return `${shadows}. View distance ${t.drawDistance} m. Pixel ratio up to ${t.maxPixelRatio}.`;
}

/**
 * The DOM side of the front end: splash, loading, error, showroom (main menu), garage, settings and "coming soon" screens.
 * It only shows and hides screens and reports button presses. Which screen may come next is decided by ScreenFlow.
 * Only one screen is ever visible: the current one fades out completely before the next fades in.
 */
const CONTROL_CHOICES = [['steering', 'Steering'], ['buttons', 'Buttons']] as const;

export class AppUI {
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private current: ScreenId = 'splash';
  private readonly listeners: Array<() => void> = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private layoutRaf = 0;
  private meterRaf = 0;

  private readonly splashImg: HTMLImageElement;
  private readonly splashFallback: HTMLElement;
  private logoOk = true;
  private readonly logos: HTMLImageElement[] = [];
  private introImg!: HTMLImageElement;
  private readonly wordmarks: HTMLElement[] = [];
  private progress!: ProgressBar;
  private statusText!: HTMLElement;
  private slowText!: HTMLElement;
  private errorText!: HTMLElement;
  private softTitle!: HTMLElement;
  private softText!: HTMLElement;
  private toast!: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private featGarage!: HTMLElement;
  private qualityButtons = new Map<TierName, HTMLButtonElement>();
  private qualityNote!: HTMLElement;
  private readonly garageOpts = new Map<GarageOption, HTMLButtonElement>();
  private garageOpt: GarageOption = 'speed';
  private garageBody!: HTMLElement;
  private garageMsg!: HTMLElement;
  private garageDone!: HTMLButtonElement;
  private garageCoins!: HTMLElement;
  private menuCoins!: HTMLElement;
  private layout: ShowroomLayout | null = null;
  private qualityBusy = false;
  private keyboardMode = false;
  readonly select: SelectScreens;
  private readonly controlButtons = new Map<ControlLayout, HTMLButtonElement>();
  private controlNote!: HTMLElement;
  private readonly pauseQuality = new Map<TierName, HTMLButtonElement>();
  private readonly pauseFps = new Map<FpsOption, HTMLButtonElement>();
  private readonly pauseControls = new Map<ControlLayout, HTMLButtonElement>();
  private pauseNote!: HTMLElement;
  private enterBtn!: HTMLButtonElement;
  private enterResolve: (() => void) | null = null;

  constructor(
    private readonly root: HTMLElement,
    private readonly h: UiHandlers,
  ) {
    root.style.setProperty('--fade-ms', `${FADE_MS}ms`);
    // The splash is plain HTML in index.html so it paints before any script runs.
    const splash = root.querySelector<HTMLElement>('#screen-splash');
    if (!splash) throw new Error('Splash markup missing');
    this.screens.set('splash', splash);
    this.splashImg = splash.querySelector<HTMLImageElement>('.splash__img') as HTMLImageElement;
    this.splashFallback = splash.querySelector<HTMLElement>('.splash__fallback') as HTMLElement;

    this.buildLoading();
    this.buildShowroom();
    this.buildGarage();
    this.buildSettings();
    this.buildPause();
    this.buildSoon();
    this.buildError();
    this.select = new SelectScreens({
      onBack: () => this.h.onBack(),
      onOpenMode: (id) => this.h.onOpenMode(id),
      onContinueMap: () => this.h.onContinueMap(),
      onStartMap: (id) => this.h.onStartMap(id),
      onNotice: (t) => this.showToast(t, this.current),
    });
    this.screens.set('modes', this.select.modes);
    this.screens.set('maps', this.select.maps);
    this.screens.set('levels', this.select.levels);
    this.screens.set('challenges', this.select.challenges);
    this.screens.set('confirm', this.select.confirm);
    for (const [id, s] of this.screens) {
      s.dataset.screen = id;
      if (s.parentElement !== root) root.append(s);
    }

    // Second start-up stage: the GRIPLINE banner on its own, between the splash and the loading screen.
    const intro = el('section', 'screen screen--opaque intro');
    intro.setAttribute('aria-label', 'GRIPLINE');
    this.introImg = this.logo('intro__banner');
    intro.append(this.introImg);
    this.screens.set('banner', intro);
    root.append(intro);
    intro.dataset.screen = 'banner';
    const skip = (): void => this.h.onSplashSkip();
    this.on(splash, 'pointerdown', skip);
    this.on(intro, 'pointerdown', skip);
    this.on(window, 'pointerdown', () => (this.keyboardMode = false));
    this.on(window, 'keydown', (e) => {
      this.keyboardMode = true;
      const ke = e as KeyboardEvent;
      if ((this.current === 'splash' || this.current === 'banner') && !ke.repeat) skip();
      if (this.current === 'loading' && ke.key === 'Enter' && !ke.repeat) this.activateEnter();
    });
    this.on(window, 'resize', () => this.scheduleLayout());
    this.on(window, 'orientationchange', () => this.scheduleLayout());
    this.applyLayout();
    this.refreshQuality();
  }

  private on(t: EventTarget, type: string, fn: (e: Event) => void): void {
    t.addEventListener(type, fn);
    this.listeners.push(() => t.removeEventListener(type, fn));
  }

  // ---------- building blocks ----------

  private logo(cls: string): HTMLImageElement {
    const img = el('img', cls);
    img.src = BANNER_URL;
    img.alt = 'GRIPLINE';
    img.decoding = 'async';
    img.width = 1672;
    img.height = 940; // the artwork is 16:9; the CSS box keeps that ratio, so it is never stretched
    img.draggable = false;
    this.logos.push(img);
    return img;
  }

  private wordmark(cls: string): HTMLElement {
    // Plain-text fallback used only when the logo file cannot be loaded. It is not a redrawn logo.
    const w = el('p', cls, 'GRIPLINE');
    w.hidden = true;
    this.wordmarks.push(w);
    return w;
  }

  private header(title: string, onBack: () => void): HTMLElement {
    const bar = el('div', 'screen-head');
    bar.append(button({ label: 'Back', kind: 'secondary', icon: 'back', onClick: onBack }), el('h2', 'screen-head__title', title));
    return bar;
  }

  // ---------- screens ----------

  private buildLoading(): void {
    const s = el('section', 'screen screen--opaque loading');
    s.setAttribute('aria-label', 'Loading');
    this.progress = progressBar();
    this.statusText = el('span');
    const status = el('div', 'loading__status');
    status.setAttribute('role', 'status');
    status.append(el('span', 'loading__tick'), this.statusText);
    this.slowText = el('p', 'loading__slow');
    this.enterBtn = document.createElement('button');
    this.enterBtn.type = 'button';
    this.enterBtn.className = 'enter-btn';
    this.enterBtn.textContent = 'ENTER THE GAME';
    this.enterBtn.hidden = true;
    this.enterBtn.addEventListener('click', () => this.activateEnter());
    s.append(this.logo('loading__banner'), this.wordmark('loading__wordmark'), this.progress.root, status, this.slowText, this.enterBtn);
    this.screens.set('loading', s);
  }

  /** Reveal the Enter control (loading finished) and resolve once the player activates it. Only the first activation counts. */
  awaitEnter(): Promise<void> {
    this.statusText.textContent = 'Ready';
    this.enterBtn.hidden = false;
    this.enterBtn.dataset.ready = '1';
    this.screens.get('loading')?.setAttribute('data-ready', '1');
    if (this.keyboardMode) this.enterBtn.focus({ preventScroll: true });
    return new Promise<void>((resolve) => {
      this.enterResolve = resolve;
    });
  }

  private activateEnter(): void {
    const r = this.enterResolve;
    if (!r) return; // double activation, or not ready yet
    this.enterResolve = null;
    this.enterBtn.disabled = true;
    r();
  }

  /** Back to the loading screen's first state (for Retry after an error). */
  resetEnter(): void {
    this.enterResolve = null;
    this.enterBtn.hidden = true;
    this.enterBtn.disabled = false;
    delete this.enterBtn.dataset.ready;
    this.screens.get('loading')?.removeAttribute('data-ready');
  }

  private buildPause(): void {
    const s = el('section', 'screen pause');
    s.setAttribute('aria-label', 'Paused');
    s.setAttribute('role', 'dialog');
    s.setAttribute('aria-modal', 'true');
    const panel = el('div', 'ui-panel pause__panel');
    panel.append(el('h2', 'pause__title', 'Paused'));
    const resume = button({ label: 'Resume', kind: 'primary', onClick: () => this.h.onResume() });
    resume.dataset.pause = 'resume';
    const retry = button({ label: 'Retry', kind: 'secondary', onClick: () => this.h.onRetryRun() });
    retry.dataset.pause = 'retry';
    const q = el('div', 'pause__group');
    q.append(this.pauseToggle('Graphics', 'graphics'));
    const qs = el('div', 'segmented');
    qs.hidden = true;
    qs.setAttribute('role', 'group');
    qs.setAttribute('aria-label', 'Graphics quality');
    for (const name of TIER_NAMES) {
      const b = button({ label: TIER_LABEL[name], kind: 'secondary', onClick: () => void this.choosePauseQuality(name) });
      b.dataset.tier = name;
      this.pauseQuality.set(name, b);
      qs.append(b);
    }
    q.append(qs);
    const f = el('div', 'pause__group');
    f.append(this.pauseToggle('FPS', 'fps'));
    const fs = el('div', 'segmented');
    fs.hidden = true;
    fs.setAttribute('role', 'group');
    fs.setAttribute('aria-label', 'FPS settings');
    for (const n of FPS_OPTIONS) {
      const b = button({ label: `${n} FPS`, kind: 'secondary', onClick: () => this.choosePauseFps(n) });
      b.dataset.fps = String(n);
      this.pauseFps.set(n, b);
      fs.append(b);
    }
    f.append(fs);
    // The same saved preference as Settings > Controls: one handler pair, one storage key.
    const k = el('div', 'pause__group');
    k.append(this.pauseToggle('Controls', 'controls'));
    const ks = el('div', 'segmented');
    ks.hidden = true;
    ks.setAttribute('role', 'group');
    ks.setAttribute('aria-label', 'Driving controls');
    for (const [id, label] of CONTROL_CHOICES) {
      const b = button({ label, kind: 'secondary', onClick: () => this.chooseControls(id) });
      b.dataset.controls = id;
      this.pauseControls.set(id, b);
      ks.append(b);
    }
    k.append(ks);
    const groups = el('div', 'pause__groups');
    groups.append(q, f, k);
    const quick = el('div', 'pause__quick');
    quick.append(resume, retry);
    this.pauseNote = el('p', 'ui-text pause__note');
    this.pauseNote.setAttribute('role', 'status');
    const exit = button({ label: 'Exit to menu', kind: 'secondary', onClick: () => this.h.onExitToMenu() });
    exit.dataset.pause = 'exit';
    // The heading stays put; everything below it scrolls when the screen is short.
    const scroll = el('div', 'pause__scroll');
    scroll.append(quick, groups, this.pauseNote, exit);
    panel.append(scroll);
    s.append(panel);
    this.screens.set('pause', s);
  }

  private readonly pauseGroups = new Map<string, { btn: HTMLButtonElement; row: () => HTMLElement | null; value: HTMLElement }>();

  /** The button that opens or closes one settings group in the pause menu. Only one group is open at a time. */
  private pauseToggle(label: string, key: string): HTMLButtonElement {
    const b = el('button', 'ui-btn ui-btn--secondary pause__toggle');
    b.type = 'button';
    b.dataset.pauseGroup = key;
    b.setAttribute('aria-expanded', 'false');
    const value = el('span', 'pause__value');
    b.append(el('span', 'pause__toggle-label', label), value);
    this.pauseGroups.set(key, { btn: b, row: () => b.parentElement?.querySelector<HTMLElement>('.segmented') ?? null, value });
    b.addEventListener('click', () => this.openPauseGroup(b.getAttribute('aria-expanded') === 'true' ? null : key));
    return b;
  }

  openPauseGroup(key: string | null): void {
    for (const [k, g] of this.pauseGroups) {
      const open = k === key;
      g.btn.setAttribute('aria-expanded', open ? 'true' : 'false');
      g.btn.classList.toggle('is-open', open);
      const row = g.row();
      if (row) row.hidden = !open;
    }
  }

  private async choosePauseQuality(name: TierName): Promise<void> {
    if (this.qualityBusy || name === this.h.getQuality()) return;
    this.qualityBusy = true;
    this.pauseNote.textContent = 'Applying graphics...';
    try {
      await this.h.onQuality(name);
      this.pauseNote.textContent = '';
    } catch (e) {
      this.pauseNote.textContent = `Could not change quality: ${e instanceof Error ? e.message : String(e)}`;
    } finally {
      this.qualityBusy = false;
    }
    this.refreshPause();
  }

  private choosePauseFps(n: FpsOption): void {
    if (n !== this.h.getFps()) this.h.onFps(n);
    this.refreshPause();
  }

  refreshPause(): void {
    const q = this.h.getQuality();
    for (const [name, b] of this.pauseQuality) {
      b.classList.toggle('is-selected', name === q);
      b.setAttribute('aria-pressed', name === q ? 'true' : 'false');
    }
    const f = this.h.getFps();
    for (const [n, b] of this.pauseFps) {
      b.classList.toggle('is-selected', n === f);
      b.setAttribute('aria-pressed', n === f ? 'true' : 'false');
    }
    const g = this.pauseGroups;
    const tier = this.h.getQuality();
    if (g.get('graphics')) g.get('graphics')!.value.textContent = TIER_LABEL[tier];
    if (g.get('fps')) g.get('fps')!.value.textContent = `${f} FPS`;
    const cl = this.h.getControls();
    const clLabel = CONTROL_CHOICES.find(([id]) => id === cl)?.[1] ?? '';
    if (g.get('controls')) g.get('controls')!.value.textContent = clLabel;
    this.refreshQuality();
    this.refreshControls();
  }

  private buildShowroom(): void {
    const s = el('section', 'screen menu');
    s.setAttribute('aria-label', 'Main showroom');

    // Top left: the GRIPLINE banner (never the round emblem). Top right: wallet, settings, fullscreen.
    const brand = el('div', 'menu__brand');
    brand.append(this.logo('menu__banner'), this.wordmark('menu__wordmark'));
    const top = el('div', 'menu__top');
    const coins = chip('coin', String(this.h.garage.coins));
    this.menuCoins = coins.value;
    coins.root.title = 'Your coins. Earning coins is not built yet.';
    coins.root.dataset.coins = '';
    const gear = button({ label: 'Settings', kind: 'secondary', iconOnly: true, icon: 'gear', onClick: () => this.h.onNavigate('settings') });
    gear.classList.add('menu__gear');
    const full = button({ label: 'Fullscreen', kind: 'secondary', iconOnly: true, icon: 'fullscreen', onClick: () => this.h.onFullscreen() });
    top.append(coins.root, gear, full);

    // Featured panel: the one real, available game mode. Opens the Game Mode screen; it never loads a map by itself.
    const feat = el('button', 'menu__feature');
    feat.type = 'button';
    feat.dataset.menu = 'featured';
    feat.setAttribute('aria-label', 'Featured: Open World Driving. Open game modes');
    const thumb = el('img', 'menu__feature-img');
    thumb.src = '/assets/modes/driving.jpg';
    thumb.alt = '';
    thumb.decoding = 'async';
    thumb.draggable = false;
    thumb.width = 640;
    thumb.height = 360;
    const info = el('span', 'menu__feature-info');
    this.featGarage = el('span', 'menu__feature-garage');
    info.append(
      el('span', 'menu__feature-kicker', 'Featured'),
      el('span', 'menu__feature-title', 'Open World Driving'),
      el('span', 'menu__feature-places', mapsForCategory('driving').map((m) => m.name).join(' · ')),
      el('span', 'menu__feature-text', 'Free driving on open city maps. Pick a location on the next screen.'),
      this.featGarage,
    );
    feat.append(thumb, info);
    feat.addEventListener('click', () => this.h.onPlay());

    // Bottom navigation: real destinations only.
    const nav = el('nav', 'menu__nav');
    nav.setAttribute('aria-label', 'Main menu');
    const navBtn = (label: string, key: string, go: () => void): HTMLButtonElement => {
      const b = el('button', 'menu__nav-btn', label);
      b.type = 'button';
      b.dataset.nav = key;
      b.addEventListener('click', go);
      return b;
    };
    nav.append(
      navBtn('Garage', 'garage', () => this.h.onNavigate('garage')),
      navBtn('Game modes', 'modes', () => this.h.onPlay()),
      navBtn('Settings', 'settings', () => this.h.onNavigate('settings')),
    );

    // Honest placeholder note, and the development-only test drive (not built into production).
    const mid = el('div', 'menu__mid');
    mid.append(el('span', 'menu__note', 'Car model: temporary placeholder'));
    if (import.meta.env.DEV) mid.append(button({ label: 'Test drive (dev)', kind: 'secondary', small: true, onClick: () => this.h.onTestDrive() }));

    const play = el('button', 'menu__play');
    play.type = 'button';
    play.append(el('span', 'menu__play-label', 'Play'));
    play.addEventListener('click', () => this.h.onPlay());

    this.toast = el('div', 'menu__toast');
    this.toast.setAttribute('role', 'status');
    s.append(brand, top, feat, mid, nav, play, this.toast);
    this.attachMenuDrag(s);
    this.screens.set('menu', s);
    this.refreshFeatured();
  }

  /** Real saved garage details for the featured panel. */
  private refreshFeatured(): void {
    const g = this.h.garage;
    const paint = findPaint(g.paint)?.name ?? 'Standard';
    const ups = UPGRADE_IDS.filter((id) => g.level(id) > 0).map((id) => `${UPGRADE_LABEL[id]} ${g.level(id)}`);
    this.featGarage.replaceChildren(
      el('span', 'menu__feature-gl', `Your car: ${paint} paint${ups.length ? ` · ${ups.join(', ')}` : ' · no upgrades yet'}`),
      el('span', 'menu__feature-gn', 'Saved, but not yet connected to driving physics.'),
    );
  }

  /** Drag on empty space turns the showroom car. Presses that start on a button, tile or chip are left alone. */
  private attachMenuDrag(s: HTMLElement): void {
    let id: number | null = null;
    let lx = 0;
    let ly = 0;
    s.addEventListener('pointerdown', (e) => {
      if (id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      if ((e.target as HTMLElement).closest('button, a, .ui-chip')) return;
      id = e.pointerId;
      lx = e.clientX;
      ly = e.clientY;
      try {
        s.setPointerCapture(id);
      } catch {
        /* capture is optional */
      }
      this.h.onMenuDrag('start', 0, 0);
      e.preventDefault();
    });
    s.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.h.onMenuDrag('move', e.clientX - lx, e.clientY - ly);
      lx = e.clientX;
      ly = e.clientY;
    });
    const stop = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = null;
      this.h.onMenuDrag('end', 0, 0);
    };
    s.addEventListener('pointerup', stop);
    s.addEventListener('pointercancel', stop);
    s.addEventListener('lostpointercapture', stop);
  }

  private buildGarage(): void {
    const s = el('section', 'screen garage');
    s.setAttribute('aria-label', 'Garage');
    const head = this.header('Garage', () => this.h.onBack());
    const coins = chip('coin', String(this.h.garage.coins));
    this.garageCoins = coins.value;
    coins.root.classList.add('garage__coins');
    coins.root.title = 'Your coins';
    head.append(coins.root);

    // Left: details of the selected modification. The car stays visible on the right.
    const panel = el('div', 'ui-panel garage__panel');
    this.garageBody = el('div', 'garage__body');
    this.garageMsg = el('p', 'garage__msg');
    this.garageMsg.setAttribute('role', 'status');
    panel.append(this.garageBody, this.garageMsg, el('p', 'garage__fine', 'Upgrades are saved, but they do not change how the car drives yet. That comes in Phase 2.'));

    // Bottom: five options and DONE.
    const bar = el('div', 'garage__opts');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Customization');
    for (const opt of GARAGE_OPTIONS) {
      const b = el('button', 'garage-opt');
      b.type = 'button';
      b.dataset.opt = opt;
      b.append(el('span', 'garage-opt__name', opt === 'paint' ? 'Paint' : UPGRADE_LABEL[opt]), el('span', 'garage-opt__sub'));
      b.addEventListener('click', () => this.pickGarageOption(opt));
      this.garageOpts.set(opt, b);
      bar.append(b);
    }
    this.garageDone = button({ label: 'Done', kind: 'primary', onClick: () => this.garageConfirm() });
    this.garageDone.classList.add('garage__done');
    this.garageDone.dataset.garage = 'done';
    this.garageDone.hidden = true;
    s.append(head, panel, bar, this.garageDone);
    this.screens.set('garage', s);
    this.refreshGarage();
  }

  private pickGarageOption(opt: GarageOption): void {
    this.garageOpt = opt;
    this.garageMsg.textContent = '';
    this.refreshGarage();
  }

  private garageConfirm(): void {
    const g = this.h.garage;
    const r = g.done();
    if (r.ok) {
      this.garageMsg.textContent = r.spent > 0 ? `Saved. ${r.spent} coins spent.` : 'Saved.';
      this.garageMsg.dataset.kind = 'ok';
    } else if (r.reason === 'coins') {
      this.garageMsg.textContent = `Not enough coins. You need ${r.need ?? 0} more.`;
      this.garageMsg.dataset.kind = 'warn';
    } else if (r.reason === 'save') {
      this.garageMsg.textContent = 'Could not save. Nothing was spent.';
      this.garageMsg.dataset.kind = 'warn';
    }
    this.refreshGarage();
  }

  private garageStep(id: 'speed' | 'acceleration' | 'handling' | 'braking', dir: 1 | -1): void {
    const g = this.h.garage;
    if (dir === 1) {
      const r = g.raise(id);
      if (r.ok) {
        this.garageMsg.textContent = '';
      } else if (r.reason === 'coins') {
        this.garageMsg.textContent = `Not enough coins. You need ${r.need ?? 0} more.`;
        this.garageMsg.dataset.kind = 'warn';
      } else {
        this.garageMsg.textContent = 'Already at the maximum level.';
        this.garageMsg.dataset.kind = 'warn';
      }
    } else {
      g.lower(id);
      this.garageMsg.textContent = '';
    }
    this.refreshGarage();
  }

  private garagePaint(id: string): void {
    const g = this.h.garage;
    if (!g.setPaint(id)) return;
    const p = findPaint(id);
    if (p) this.h.onPaint(p.hex);
    this.garageMsg.textContent = '';
    this.refreshGarage();
  }

  /** Called when the garage is left without DONE: pending changes are dropped and the saved paint returns. */
  private discardGarage(): void {
    const g = this.h.garage;
    const had = g.hasPending();
    g.discard();
    const p = findPaint(g.paint);
    if (had && p) this.h.onPaint(p.hex);
    this.garageMsg.textContent = '';
  }

  private refreshCoins(): void {
    const n = String(this.h.garage.coins);
    this.garageCoins.textContent = n;
    this.menuCoins.textContent = n;
  }

  private refreshGarage(): void {
    const g = this.h.garage;
    this.refreshCoins();
    const opt = this.garageOpt;
    for (const o of GARAGE_OPTIONS) {
      const b = this.garageOpts.get(o);
      if (!b) continue;
      b.classList.toggle('is-selected', o === opt);
      b.setAttribute('aria-pressed', o === opt ? 'true' : 'false');
      const sub = b.querySelector('.garage-opt__sub');
      if (!sub) continue;
      if (isUpgrade(o)) {
        const pend = g.pendingLevel(o) !== g.level(o);
        sub.textContent = `Lv ${g.pendingLevel(o)}/${MAX_LEVEL}`;
        b.classList.toggle('is-pending', pend);
      } else {
        sub.textContent = findPaint(g.pendingPaint)?.name ?? '';
        b.classList.toggle('is-pending', g.pendingPaint !== g.paint);
      }
    }
    const body = this.garageBody;
    body.replaceChildren();
    if (isUpgrade(opt)) {
      const lv = g.level(opt);
      const pl = g.pendingLevel(opt);
      body.append(el('h3', 'ui-title garage__title', UPGRADE_LABEL[opt]));
      const pips = el('div', 'garage__pips');
      pips.setAttribute('aria-hidden', 'true');
      for (let i = 1; i <= MAX_LEVEL; i++) pips.append(el('i', i <= lv ? 'is-on' : i <= pl ? 'is-pending' : ''));
      body.append(pips);
      const levelText = pl === lv ? `Level ${lv} of ${MAX_LEVEL}` : `Level ${lv} of ${MAX_LEVEL}, going to ${pl}`;
      const lvEl = el('p', 'garage__level', levelText);
      lvEl.dataset.level = String(pl);
      body.append(lvEl);
      const cost = g.nextCost(opt);
      const costEl = el('p', 'garage__cost', cost === null ? 'Maximum level reached' : `Next level: ${cost} coins`);
      costEl.dataset.cost = cost === null ? '' : String(cost);
      body.append(costEl);
      const row = el('div', 'garage__btns');
      const minus = button({ label: 'Less', kind: 'secondary', small: true, onClick: () => this.garageStep(opt, -1) });
      minus.dataset.garage = 'lower';
      minus.disabled = pl <= lv;
      const plus = button({ label: cost === null ? 'Maxed' : 'Upgrade', kind: 'secondary', small: true, onClick: () => this.garageStep(opt, 1) });
      plus.dataset.garage = 'raise';
      plus.disabled = cost === null;
      row.append(minus, plus);
      body.append(row);
    } else {
      body.append(el('h3', 'ui-title garage__title', 'Paint'));
      body.append(el('p', 'garage__level', findPaint(g.pendingPaint)?.name ?? ''));
      const grid = el('div', 'garage__swatches');
      grid.setAttribute('role', 'group');
      grid.setAttribute('aria-label', 'Paint colour');
      for (const p of PAINTS) {
        const b = el('button', 'swatch');
        b.type = 'button';
        b.dataset.paint = p.id;
        b.title = p.name;
        b.setAttribute('aria-label', p.name);
        b.setAttribute('aria-pressed', p.id === g.pendingPaint ? 'true' : 'false');
        b.style.setProperty('--sw', `#${p.hex.toString(16).padStart(6, '0')}`);
        b.classList.toggle('is-selected', p.id === g.pendingPaint);
        b.addEventListener('click', () => this.garagePaint(p.id));
        grid.append(b);
      }
      body.append(grid, el('p', 'garage__cost', 'Paint is free'));
    }
    if (g.hasPending() && g.pendingCost() > 0) body.append(el('p', 'garage__total', `Total: ${g.pendingCost()} of ${g.coins} coins`));
    this.garageDone.hidden = !g.hasPending();
  }

  private buildSettings(): void {
    const s = el('section', 'screen settings');
    s.setAttribute('aria-label', 'Settings');
    const head = this.header('Settings', () => this.h.onBack());
    const panel = el('div', 'ui-panel settings__panel');

    panel.append(el('h3', 'ui-title', 'Graphics quality'));
    const seg = el('div', 'segmented');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Graphics quality');
    for (const name of TIER_NAMES) {
      const b = button({ label: TIER_LABEL[name], kind: 'secondary', onClick: () => void this.chooseQuality(name) });
      b.dataset.tier = name;
      this.qualityButtons.set(name, b);
      seg.append(b);
    }
    this.qualityNote = el('p', 'ui-text settings__note');
    this.qualityNote.setAttribute('role', 'status');
    panel.append(seg, this.qualityNote);

    panel.append(el('h3', 'ui-title settings__sub', 'Controls'));
    const cseg = el('div', 'segmented');
    cseg.setAttribute('role', 'group');
    cseg.setAttribute('aria-label', 'Touch control layout');
    for (const [id, label] of CONTROL_CHOICES) {
      const b = button({ label, kind: 'secondary', onClick: () => this.chooseControls(id) });
      b.dataset.controls = id;
      this.controlButtons.set(id, b);
      cseg.append(b);
    }
    this.controlNote = el('p', 'ui-text settings__note');
    this.controlNote.setAttribute('role', 'status');
    panel.append(cseg, this.controlNote);
    this.refreshControls();

    const list = el('ul', 'settings__list');
    for (const [name, tag] of [
      ['Sound effects', 'Unavailable'],
      ['Music', 'Unavailable'],
      ['Language', 'Coming soon'],
    ]) {
      const li = el('li', 'settings__row');
      li.setAttribute('aria-disabled', 'true');
      li.append(el('span', undefined, name), el('span', 'settings__tag', tag));
      list.append(li);
    }
    panel.append(list);
    s.append(head, panel);
    this.screens.set('settings', s);
  }

  private chooseControls(id: ControlLayout): void {
    if (id !== this.h.getControls()) this.h.onControls(id);
    this.refreshControls();
    this.refreshPause();
  }

  /** Show which layout is in force. Selected = pressed state plus a text note, not colour alone. */
  refreshControls(): void {
    const cur = this.h.getControls();
    setSelected(this.controlButtons.values(), this.controlButtons.get(cur) ?? null);
    setSelected(this.pauseControls.values(), this.pauseControls.get(cur) ?? null);
    for (const [id, b] of this.pauseControls) b.setAttribute('aria-pressed', id === cur ? 'true' : 'false');
    this.controlNote.textContent =
      cur === 'steering' ? 'Steering: turn the wheel with your finger. Touch screens only; keyboard controls are unchanged.' : 'Buttons: left and right buttons. Touch screens only; keyboard controls are unchanged.';
  }

  private async chooseQuality(name: TierName): Promise<void> {
    if (this.qualityBusy || name === this.h.getQuality()) return;
    this.qualityBusy = true;
    try {
      await this.h.onQuality(name);
    } catch (e) {
      this.qualityNote.textContent = `Could not change quality: ${e instanceof Error ? e.message : String(e)}`;
      return;
    } finally {
      this.qualityBusy = false;
    }
    this.refreshQuality();
  }

  /** Reflect the current tier in Settings and the showroom status chip. */
  refreshQuality(): void {
    const cur = this.h.getQuality();
    for (const [name, b] of this.qualityButtons) {
      const on = name === cur;
      b.classList.toggle('is-selected', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    this.qualityNote.textContent = `${TIER_LABEL[cur]}: ${describeTier(cur)}`;
  }

  private buildSoon(): void {
    const s = el('section', 'screen soon');
    s.setAttribute('aria-label', 'Coming soon');
    const panel = el('div', 'ui-panel');
    this.softTitle = el('h2', 'ui-title');
    this.softText = el('p', 'ui-text');
    const row = el('div', 'soon__row');
    row.append(button({ label: 'Back', kind: 'secondary', icon: 'back', onClick: () => this.h.onBack() }));
    panel.append(el('p', 'menu__note', 'Coming soon'), this.softTitle, this.softText, row);
    s.append(panel);
    this.screens.set('coming-soon', s);
  }

  private buildError(): void {
    const s = el('section', 'screen fail');
    s.setAttribute('role', 'alert');
    const panel = el('div', 'ui-panel');
    this.errorText = el('p', 'ui-text');
    const row = el('div', 'fail__row');
    row.append(
      button({ label: 'Try again', kind: 'primary', onClick: () => this.h.onRetry() }),
      button({ label: 'Reload page', kind: 'secondary', onClick: () => window.location.reload() }),
    );
    panel.append(el('h2', 'ui-title', 'Could not start'), this.errorText, row);
    s.append(panel);
    this.screens.set('error', s);
  }

  // ---------- assets ----------

  /** Resolves when the splash image has loaded or failed. A failed image shows plain text instead and never blocks start-up. */
  splashReady(): Promise<'loaded' | 'failed'> {
    const img = this.splashImg;
    const done = (ok: boolean): 'loaded' | 'failed' => {
      if (!ok) {
        img.hidden = true;
        this.splashFallback.hidden = false;
      }
      return ok ? 'loaded' : 'failed';
    };
    if (img.complete) return Promise.resolve(done(img.naturalWidth > 0));
    return new Promise((res) => {
      img.addEventListener('load', () => res(done(true)), { once: true });
      img.addEventListener('error', () => res(done(false)), { once: true });
    });
  }

  /** Resolves 'loaded' when the banner image can be shown, 'failed' otherwise (the banner stage is then skipped; nothing is substituted). */
  bannerReady(): Promise<'loaded' | 'failed'> {
    const img = this.introImg;
    if (img.complete) return Promise.resolve(img.naturalWidth > 0 ? 'loaded' : 'failed');
    return new Promise((res) => {
      img.addEventListener('load', () => res('loaded'), { once: true });
      img.addEventListener('error', () => res('failed'), { once: true });
    });
  }

  /** Load the loading-screen banner once. On failure every logo slot shows the plain-text wordmark. Rejects so start-up can note the skipped asset. */
  loadBanner(): Promise<void> {
    const probe = new Image();
    return new Promise<void>((resolve, reject) => {
      probe.onload = () => resolve();
      probe.onerror = () => {
        this.logoOk = false;
        for (const l of this.logos) l.hidden = true;
        for (const w of this.wordmarks) w.hidden = false;
        reject(new Error(`Could not load ${BANNER_URL}`));
      };
      probe.src = BANNER_URL;
    });
  }

  get logoLoaded(): boolean {
    return this.logoOk;
  }

  // ---------- state ----------

  /** Names the task being worked on. The percentage comes from the LoadingMeter. */
  setProgress(p: StartupProgress): void {
    this.statusText.textContent = p.label;
  }

  /**
   * Drive the percentage and bar from a LoadingMeter until it reports 100%. The DOM is touched only when the whole
   * percent changes (at most 100 times); the bar's CSS transition smooths the movement. Resolves when finished.
   */
  runMeter(meter: LoadingMeter): Promise<void> {
    cancelAnimationFrame(this.meterRaf);
    let last = -1;
    const paint = (pct: number): void => {
      this.progress.set(pct / 100);
    };
    return new Promise<void>((resolve) => {
      const tick = (): void => {
        if (this.disposed) return resolve();
        const pct = meter.percent(performance.now());
        if (pct !== last) {
          last = pct;
          paint(pct);
        }
        if (pct >= 100) return resolve();
        this.meterRaf = requestAnimationFrame(tick);
      };
      tick();
    });
  }

  cancelMeter(): void {
    cancelAnimationFrame(this.meterRaf);
  }

  setSlowNotice(on: boolean): void {
    this.slowText.textContent = on ? 'This is taking longer than usual. Still working...' : '';
  }

  setError(message: string): void {
    this.errorText.textContent = message;
  }

  showToast(text: string, where: ScreenId = 'menu'): void {
    const host = this.screens.get(where);
    if (host && this.toast.parentElement !== host) host.append(this.toast);
    this.toast.textContent = text;
    this.toast.classList.add('is-shown');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toast.classList.remove('is-shown'), 2600);
  }

  private wait(ms: number): Promise<void> {
    if (ms <= 0 || prefersReducedMotion() || this.disposed) return Promise.resolve();
    return new Promise((r) => {
      const t = setTimeout(() => {
        this.timers.delete(t);
        r();
      }, ms);
      this.timers.add(t);
    });
  }

  /**
   * Show one screen. The current screen fades out fully, then the next fades in, so two screens are never visible together.
   * 'game' fades the front end out and hides the whole layer so it costs nothing while driving.
   */
  async show(to: ScreenId, feature: FeatureId | null = null): Promise<void> {
    if (this.disposed) return;
    const from = this.screens.get(this.current);
    if (to === 'coming-soon' && feature) {
      this.softTitle.textContent = FEATURES[feature].title;
      this.softText.textContent = FEATURES[feature].text;
    }
    if (this.current === 'garage' && to !== 'garage') this.discardGarage();
    if (from && this.current !== to) {
      from.classList.remove('is-active');
      await this.wait(FADE_MS);
      from.inert = true;
    }
    this.current = to;
    if (to === 'game') {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    const next = this.screens.get(to);
    if (!next) return;
    next.inert = false;
    if (to === 'menu' || to === 'garage') this.applyLayout();
    if (to === 'menu') {
      this.refreshCoins();
      this.refreshFeatured();
    }
    if (to === 'settings') {
      this.refreshQuality();
      this.refreshControls();
    }
    if (to === 'pause') {
      this.openPauseGroup(null);
      this.refreshPause();
    }
    if (to === 'modes') {
      this.select.resetPicks();
      this.select.refreshModes();
    }
    if (to === 'maps') this.select.showMaps();
    if (to === 'confirm') this.select.showConfirm();
    if (to === 'garage') {
      this.garageMsg.textContent = '';
      this.refreshGarage();
    }
    // One frame so the browser has applied the hidden state before the fade starts.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    next.classList.add('is-active');
    if (to !== 'splash' && to !== 'banner' && to !== 'loading') this.focusFirst(next);
    if (to === 'loading') this.resetEnter();
    await this.wait(FADE_MS);
  }

  /** Begin loading the map chosen on the map screen (the loading view is already showing). */
  launchSelectedMap(): Promise<void> {
    return this.select.launch();
  }

  private focusFirst(screen: HTMLElement): void {
    // Move focus only for keyboard users. A tap or click should not leave a focus ring on a button.
    if (!this.keyboardMode) return;
    const b = screen.querySelector<HTMLElement>('.ui-btn--primary') ?? screen.querySelector<HTMLElement>('.ui-btn, .ui-tile');
    if (b) b.focus({ preventScroll: true });
  }

  get visibleScreen(): ScreenId {
    return this.current;
  }

  /** Number of screens currently marked active. Must never exceed 1 once a transition has finished. */
  activeCount(): number {
    let n = 0;
    for (const s of this.screens.values()) if (s.classList.contains('is-active')) n++;
    return n;
  }

  // ---------- layout ----------

  private scheduleLayout(): void {
    if (this.layoutRaf || this.disposed) return;
    this.layoutRaf = requestAnimationFrame(() => {
      this.layoutRaf = 0;
      this.applyLayout();
    });
  }

  applyLayout(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const l = computeMenuLayout(w, h);
    const r = computeShowroomLayout(w, h);
    const st = this.root.style;
    st.setProperty('--menu-pad', `${l.pad}px`);
    st.setProperty('--menu-gap', `${l.gap}px`);
    st.setProperty('--menu-btn-h', `${l.buttonH}px`);
    st.setProperty('--menu-primary-h', `${l.primaryH}px`);
    st.setProperty('--menu-font', `${l.font}px`);
    st.setProperty('--bar-h', `${r.bar}px`);
    st.setProperty('--tile', `${r.tile}px`);
    st.setProperty('--play-w', `${r.playW}px`);
    st.setProperty('--play-h', `${r.playH}px`);
    st.setProperty('--nav-h', `${r.navH}px`);
    st.setProperty('--banner-h', `${r.bannerH}px`);
    st.setProperty('--feat-w', `${r.featW}px`);
    this.root.dataset.compact = r.featCompact ? '1' : '0';
    this.root.dataset.wide = w >= 900 ? '1' : '0';
    st.setProperty('--garage-w', `${r.garageW}px`);
    st.setProperty('--garage-panel', `${r.garagePanelW}px`);
    const changed = !this.layout || this.layout.garageShift !== r.garageShift || this.layout.menuShift !== r.menuShift;
    this.layout = r;
    if (changed) this.h.onLayout(r);
  }

  dispose(): void {
    this.disposed = true;
    for (const off of this.listeners) off();
    this.listeners.length = 0;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.layoutRaf) cancelAnimationFrame(this.layoutRaf);
    cancelAnimationFrame(this.meterRaf);
  }
}
