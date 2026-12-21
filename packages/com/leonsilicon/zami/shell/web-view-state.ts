// Which web view the app shows, and whether it can be seen yet. A web view's life ends in
// more ways than one (its process is killed, it can't load its page), and every way back is
// the same here: a new web view, covered until its page has something to show, exactly as at
// a launch. Nothing of React Native's, so it runs under Node in the tests.
import { createStore, type Store } from "#store";

export interface WebViewState {
  /** The web view that's shown: another number is another one. Null: none for now. */
  instance: number | null;
  /** The web view has nothing to show yet: the shell draws over it. */
  covered: boolean;
  /** Why there's no web app to show, if there's none. */
  failure: string | null;
}

/** A web view is shown this long after it was made, whatever its page has said. */
export const COVER_TIMEOUT_MS = 6000;

/** A web process that dies this often within this long isn't started again by itself. */
export const MAX_DEATHS = 3;
export const DEATHS_WINDOW_MS = 60_000;

export class WebViewLifecycle {
  readonly state: Store<WebViewState>;
  #next = 1;
  #active = true;
  /** What the page has said this launch shows: a frame, once drawn, or none. */
  #undrawn = false;
  #loaded = false;
  #deaths: number[] = [];
  #cover: ReturnType<typeof setTimeout> | undefined;
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
    this.state = createStore<WebViewState>({ instance: 0, covered: true, failure: null });
  }

  /** Starts the time the first web view has to show something; returns how to stop. */
  start(): () => void {
    this.#startCover();
    return () => clearTimeout(this.#cover);
  }

  /** The page has drawn what this launch opens on. */
  drawn(): void {
    this.#uncover();
  }

  /** The page draws nothing before the app does: it's shown once it has loaded. */
  undrawn(): void {
    this.#undrawn = true;
    if (this.#loaded) this.#uncover();
  }

  /** The page has loaded. (That can come before its launch frame has painted.) */
  loaded(): void {
    this.#loaded = true;
    if (this.#undrawn) this.#uncover();
  }

  /** The page couldn't be loaded. */
  failed(reason: string): void {
    this.#stop(reason);
  }

  /** The web view's process has gone, and its page with it. */
  gone(): void {
    if (this.state.get().instance === null) return;
    const now = this.#now();
    this.#deaths = [...this.#deaths.filter((at) => now - at < DEATHS_WINDOW_MS), now];
    if (this.#deaths.length >= MAX_DEATHS) this.#stop("Its web process keeps stopping.");
    else if (this.#active) this.#renew();
    // In the background the system takes the memory back, and would again: the next one is
    // made as the app is opened. (The old one can't be used, on Android not even kept.)
    else this.#clear();
  }

  /** The app is in front of the user, or isn't. */
  setActive(active: boolean): void {
    this.#active = active;
    const { instance, failure } = this.state.get();
    if (active && instance === null && failure === null) this.#renew();
  }

  /** Starts over, after a failure. */
  retry(): void {
    this.#deaths = [];
    this.#renew();
  }

  #renew(): void {
    this.#undrawn = false;
    this.#loaded = false;
    this.state.set({ instance: this.#next++, covered: true, failure: null });
    this.#startCover();
  }

  #clear(): void {
    clearTimeout(this.#cover);
    this.state.set({ instance: null, covered: true, failure: null });
  }

  #stop(failure: string): void {
    clearTimeout(this.#cover);
    this.state.set({ instance: null, covered: false, failure });
  }

  #uncover(): void {
    clearTimeout(this.#cover);
    const state = this.state.get();
    if (state.covered && state.instance !== null) this.state.set({ ...state, covered: false });
  }

  #startCover(): void {
    clearTimeout(this.#cover);
    if (this.state.get().covered) {
      this.#cover = setTimeout(() => this.#uncover(), COVER_TIMEOUT_MS);
    }
  }
}
