/**
 * Screen state machine for the front end. Pure logic, no DOM, so it is unit tested.
 *
 * Moves are two-phase: begin(to) reserves the move and returns a token, and complete(token) applies it once the
 * screen change (fade out, fade in) has finished. While a move is reserved, every other request is refused, so
 * rapid taps, double clicks and key repeat cannot start a second transition or show two screens at once.
 */

export type ScreenId = 'splash' | 'banner' | 'loading' | 'error' | 'menu' | 'garage' | 'settings' | 'coming-soon' | 'modes' | 'maps' | 'levels' | 'challenges' | 'confirm' | 'game' | 'pause';
export type FeatureId = 'play' | 'garage' | 'modification' | 'settings' | 'store' | 'challenges' | 'progress' | 'premium' | 'rewards';

export interface FlowState {
  readonly screen: ScreenId;
  /** Set only on 'coming-soon': which menu entry was opened. */
  readonly feature: FeatureId | null;
}

export interface Transition {
  readonly id: number;
  readonly from: FlowState;
  readonly to: FlowState;
}

const ALLOWED: Record<ScreenId, readonly ScreenId[]> = {
  splash: ['banner', 'loading'],
  banner: ['loading'],
  loading: ['menu', 'error', 'game'],
  error: ['loading'],
  menu: ['coming-soon', 'game', 'garage', 'settings', 'modes'],
  modes: ['menu', 'maps', 'levels', 'challenges'],
  maps: ['modes', 'confirm'],
  levels: ['modes'],
  challenges: ['modes'],
  confirm: ['maps', 'game'],
  garage: ['menu', 'coming-soon'],
  settings: ['menu'],
  'coming-soon': ['menu', 'garage'],
  game: ['pause', 'menu'],
  pause: ['game', 'menu'],
};

export function canMove(from: ScreenId, to: ScreenId): boolean {
  return ALLOWED[from].includes(to);
}

export class ScreenFlow {
  private state: FlowState = { screen: 'splash', feature: null };
  private pending: Transition | null = null;
  private nextId = 1;
  /** Count of requests refused, for tests and the report. */
  refused = 0;

  constructor(private readonly onChange?: (next: FlowState, prev: FlowState) => void) {}

  get current(): FlowState {
    return this.state;
  }

  get screen(): ScreenId {
    return this.state.screen;
  }

  get busy(): boolean {
    return this.pending !== null;
  }

  /** Reserve a move. Returns null (and changes nothing) when a move is in progress or the move is not allowed. */
  begin(to: ScreenId, feature: FeatureId | null = null): Transition | null {
    if (this.pending || !canMove(this.state.screen, to) || (to === 'coming-soon') !== (feature !== null)) {
      this.refused++;
      return null;
    }
    this.pending = { id: this.nextId++, from: this.state, to: { screen: to, feature } };
    return this.pending;
  }

  /** Apply a reserved move. A stale or unknown token is ignored and returns false. */
  complete(t: Transition): boolean {
    if (!this.pending || this.pending.id !== t.id) return false;
    const prev = this.state;
    this.state = this.pending.to;
    this.pending = null;
    this.onChange?.(this.state, prev);
    return true;
  }

  /** Give up a reserved move without changing the screen. */
  cancel(t: Transition): void {
    if (this.pending && this.pending.id === t.id) this.pending = null;
  }
}
