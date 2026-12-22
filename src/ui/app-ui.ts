import { button, chip, el, progressBar, type ProgressBar } from './components';
import type { FeatureId, ScreenId } from './flow';
import { computeMenuLayout, type MenuLayout } from './menu-layout';
import type { StartupProgress } from '../app/startup';

export const FADE_MS = 260;
export const LOGO_URL = '/assets/branding/gripline-logo.jpg';

export interface UiHandlers {
  onSplashSkip(): void;
  onPlay(): void;
  onFeature(f: FeatureId): void;
  onBack(): void;
  onTestDrive(): void;
  onRetry(): void;
  onFullscreen(): void;
  onLayout(l: MenuLayout): void;
}

const FEATURES: Record<FeatureId, { title: string; text: string }> = {
  play: { title: 'Play', text: 'Game modes and map selection are not built yet. They arrive in a later update.' },
  garage: { title: 'Garage', text: 'Car selection and the garage are not built yet. They arrive in a later update.' },
  modification: { title: 'Modification', text: 'Car modification is not built yet. It arrives in a later update.' },
  settings: { title: 'Settings', text: 'Settings are not built yet. They arrive in a later update.' },
};

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * The DOM side of the front end: splash, loading, error, main menu and "coming soon" screens inside #ui.
 * It only shows and hides screens and reports button presses. Which screen may come next is decided by ScreenFlow.
 * Only one screen is ever visible: the current one fades out completely before the next fades in.
 */
export class AppUI {
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private current: ScreenId = 'splash';
  private readonly listeners: Array<() => void> = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private disposed = false;
  private layoutRaf = 0;

  private readonly splashImg: HTMLImageElement;
  private readonly splashFallback: HTMLElement;
  private logoOk = true;
  private readonly logos: HTMLImageElement[] = [];
  private readonly wordmarks: HTMLElement[] = [];
  private progress!: ProgressBar;
  private statusText!: HTMLElement;
  private countText!: HTMLElement;
  private slowText!: HTMLElement;
  private errorText!: HTMLElement;
  private softTitle!: HTMLElement;
  private softText!: HTMLElement;
  private toast!: HTMLElement;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private lastLayout: MenuLayout | null = null;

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
    this.buildMenu();
    this.buildSoon();
    this.buildError();
    for (const [id, s] of this.screens) {
      s.dataset.screen = id;
      if (s.parentElement !== root) root.append(s);
    }

    const skip = (): void => this.h.onSplashSkip();
    this.on(splash, 'pointerdown', skip);
    this.on(window, 'keydown', (e) => {
      if (this.current === 'splash' && !(e as KeyboardEvent).repeat) skip();
    });
    this.on(window, 'resize', () => this.scheduleLayout());
    this.on(window, 'orientationchange', () => this.scheduleLayout());
    this.applyLayout();
  }

  private on(t: EventTarget, type: string, fn: (e: Event) => void): void {
    t.addEventListener(type, fn);
    this.listeners.push(() => t.removeEventListener(type, fn));
  }

  // ---------- building ----------

  private logo(cls: string): HTMLImageElement {
    const img = el('img', cls);
    img.src = LOGO_URL;
    img.alt = 'GRIPLINE';
    img.decoding = 'async';
    img.width = 1024;
    img.height = 1024; // the file is square; the CSS box is square too, so it is never stretched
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

  private buildLoading(): void {
    const s = el('section', 'screen screen--opaque loading');
    s.setAttribute('aria-label', 'Loading');
    this.progress = progressBar();
    this.statusText = el('span');
    this.countText = el('span', 'loading__count');
    const status = el('div', 'loading__status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.append(el('span', 'loading__tick'), this.statusText, this.countText);
    this.slowText = el('p', 'loading__slow');
    s.append(this.logo('loading__logo'), this.wordmark('loading__wordmark'), this.progress.root, status, this.slowText);
    this.screens.set('loading', s);
  }

  private buildMenu(): void {
    const s = el('section', 'screen menu');
    s.setAttribute('aria-label', 'Main menu');
    const col = el('div', 'menu__col');
    const play = button({ label: 'Play', kind: 'primary', icon: 'play', onClick: () => this.h.onPlay() });
    const entries: Array<[FeatureId, string, 'garage' | 'wrench' | 'gear']> = [
      ['garage', 'Garage', 'garage'],
      ['modification', 'Modification', 'wrench'],
      ['settings', 'Settings', 'gear'],
    ];
    col.append(this.logo('menu__logo'), this.wordmark('menu__wordmark'), play);
    for (const [id, label, icon] of entries) col.append(button({ label, kind: 'secondary', icon, onClick: () => this.h.onFeature(id) }));

    const top = el('div', 'menu__top');
    // Coin balance presentation only. The economy is not built, so the value is a fixed 0.
    const coins = chip('coin', '0');
    coins.root.setAttribute('aria-label', 'Coins: 0');
    coins.root.title = 'Coins (economy not built yet)';
    const audio = button({ label: 'Music', kind: 'secondary', iconOnly: true, icon: 'speakerOff', ariaLabel: 'Music (not available yet)', onClick: () => this.showToast('Music and sound arrive in a later update.') });
    audio.setAttribute('aria-disabled', 'true');
    const full = button({ label: 'Fullscreen', kind: 'secondary', iconOnly: true, icon: 'fullscreen', onClick: () => this.h.onFullscreen() });
    top.append(coins.root, audio, full);

    const foot = el('div', 'menu__foot');
    foot.append(el('span', 'menu__note', 'Car model: temporary placeholder'), button({ label: 'Test drive (development)', kind: 'secondary', small: true, onClick: () => this.h.onTestDrive() }));
    this.toast = el('div', 'menu__toast');
    this.toast.setAttribute('role', 'status');
    s.append(col, top, foot, this.toast);
    this.screens.set('menu', s);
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
      button({ label: 'Try again', kind: 'primary', icon: 'retry', onClick: () => this.h.onRetry() }),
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
      if (ok) img.classList.add('is-loaded');
      else {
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

  /** Load the logo once. On failure every logo slot shows the plain-text wordmark. Rejects so start-up can note the skipped asset. */
  loadLogo(): Promise<void> {
    const probe = new Image();
    return new Promise<void>((resolve, reject) => {
      probe.onload = () => resolve();
      probe.onerror = () => {
        this.logoOk = false;
        for (const l of this.logos) l.hidden = true;
        for (const w of this.wordmarks) w.hidden = false;
        reject(new Error(`Could not load ${LOGO_URL}`));
      };
      probe.src = LOGO_URL;
    });
  }

  get logoLoaded(): boolean {
    return this.logoOk;
  }

  // ---------- state ----------

  /** Real progress from the start-up tasks. Never animated on its own. */
  setProgress(p: StartupProgress): void {
    this.progress.set(p.total > 0 ? p.done / p.total : 0);
    this.statusText.textContent = p.label;
    this.countText.textContent = `${Math.min(p.done + (p.done < p.total ? 1 : 0), p.total)} / ${p.total}`;
  }

  setSlowNotice(on: boolean): void {
    this.slowText.textContent = on ? 'This is taking longer than usual. Still working...' : '';
  }

  setError(message: string): void {
    this.errorText.textContent = message;
  }

  showToast(text: string): void {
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
    if (to === 'menu') this.applyLayout();
    // One frame so the browser has applied the hidden state before the fade starts.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    next.classList.add('is-active');
    if (to === 'coming-soon' || to === 'error' || to === 'menu') this.focusFirst(next);
    await this.wait(FADE_MS);
  }

  private focusFirst(screen: HTMLElement): void {
    const b = screen.querySelector<HTMLElement>('.ui-btn--primary, .ui-btn');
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
    const l = computeMenuLayout(window.innerWidth, window.innerHeight);
    const st = this.root.style;
    st.setProperty('--menu-pad', `${l.pad}px`);
    st.setProperty('--menu-gap', `${l.gap}px`);
    st.setProperty('--menu-logo', `${l.logo}px`);
    st.setProperty('--menu-btn-h', `${l.buttonH}px`);
    st.setProperty('--menu-primary-h', `${l.primaryH}px`);
    st.setProperty('--menu-font', `${l.font}px`);
    st.setProperty('--menu-col', `${l.column}px`);
    // The logo slot is removed when there is no room for it, rather than overlapping the buttons.
    for (const lg of this.logos) if (lg.classList.contains('menu__logo')) lg.style.display = l.logo < 48 ? 'none' : '';
    if (!this.lastLayout || this.lastLayout.stageShift !== l.stageShift) this.h.onLayout(l);
    this.lastLayout = l;
  }

  dispose(): void {
    this.disposed = true;
    for (const off of this.listeners) off();
    this.listeners.length = 0;
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.toastTimer) clearTimeout(this.toastTimer);
    if (this.layoutRaf) cancelAnimationFrame(this.layoutRaf);
  }

}
