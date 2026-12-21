// Work that isn't what the person is doing gives way to what is. A launch has a lot of it:
// the sync saved on the device is replayed, the saved rooms' messages are decrypted, and the
// launch page is saved. Done in one go, or back to back, it holds the page's one thread, and
// a tap, a key or a frame waits until it's over: the app is on screen and doesn't answer.
//
// So such work is done in slices of a few milliseconds with a turn of the event loop between
// them, which is when what's queued (input, a frame) runs. And while the page is being used
// (touched, typed in, scrolled), it waits, up to its patience.

/** How long a slice of work may hold the thread: half a frame at 60 Hz. */
export const SLICE_MS = 8;
/** The page counts as in use for this long after it last took input. */
export const IN_USE_MS = 150;

/**
 * A scroll counts as use of the page only this soon after other input, or after the scroll
 * before it: a finger's scroll goes on after the finger has left (and it's then all there
 * is to see), while the app scrolls its own panes as it loads, with nobody touching it.
 */
export const SCROLL_FOLLOWS_MS = 250;

const INPUT_EVENTS = [
  "touchstart",
  "touchmove",
  "touchend",
  "pointerdown",
  "mousedown",
  "keydown",
  "beforeinput",
  "wheel",
] as const;

let lastInput = -Infinity;
let watched = false;

function now(): number {
  return performance.now();
}

/** Notes that the page took input now (or at `at`): work that gives way waits for it. */
export function noteInput(at = now()): void {
  lastInput = at;
}

/** Notes that something in the page scrolled: input, if it follows the person's own. */
export function noteScroll(at = now()): void {
  if (at - lastInput < SCROLL_FOLLOWS_MS) lastInput = at;
}

/** When the page last took input (`performance.now()`), or -Infinity if it never did. */
export function lastInputAt(): number {
  return lastInput;
}

/** Whether the page is being used: it took input a moment ago. */
export function inUse(): boolean {
  return now() - lastInput < IN_USE_MS;
}

/** Starts noting the page's input. Called by whatever gives way; safe to call again. */
export function watchInput(): void {
  if (watched || typeof addEventListener !== "function") return;
  watched = true;
  for (const type of INPUT_EVENTS) {
    // (Capture: a scroll doesn't bubble, and a handler may stop the others.)
    addEventListener(type, () => noteInput(), { capture: true, passive: true });
  }
  addEventListener("scroll", () => noteScroll(), { capture: true, passive: true });
}

let channel: MessageChannel | undefined;
let waiting: (() => void)[] = [];

/**
 * A turn of the event loop: resolves in a task of its own, after what's queued now (input,
 * a frame). Not a timer, which browsers hold back to 4 ms once they nest.
 */
export function turn(): Promise<void> {
  return new Promise((resolve) => {
    // (Only where there's a page: elsewhere an open port would keep the process alive.)
    if (typeof document === "undefined" || typeof MessageChannel !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = () => {
        const ready = waiting;
        waiting = [];
        for (const run of ready) run();
      };
    }
    waiting.push(resolve);
    if (waiting.length === 1) channel.port2.postMessage(0);
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** How long a page that draws no frames (it's hidden) is waited on for one. */
const FRAME_WAIT_MS = 50;

/** After the page's next frame: what it had to draw is drawn, and its handlers have run. */
export function frame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== "function") {
      setTimeout(resolve, 0);
      return;
    }
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      resolve();
    };
    const fallback = setTimeout(finish, FRAME_WAIT_MS);
    // (The frame is drawn after its callbacks: the turn that follows them comes after it.)
    requestAnimationFrame(() => void turn().then(finish));
  });
}

/**
 * Gives way: a turn of the event loop, and then, while the page is being used, more of
 * them, for no longer than `patience` ms (work that's waited that long goes on, a slice at
 * a time).
 */
export async function giveWay(patience: number): Promise<void> {
  watchInput();
  await turn();
  const started = now();
  for (;;) {
    const idleIn = IN_USE_MS - (now() - lastInput);
    const left = patience - (now() - started);
    if (idleIn <= 0 || left <= 0) return;
    await wait(Math.min(idleIn, left));
  }
}

/** Paces a long job: it asks whether its slice is `spent`, and `rest`s when it is. */
export interface Pace {
  /** Whether the work has held the thread for a slice since it last rested. */
  spent(): boolean;
  /** Gives way, then starts the next slice. */
  rest(): Promise<void>;
}

export interface PaceOptions {
  /** How long a slice may hold the thread (ms). */
  slice?: number;
  /**
   * One slice in each frame the page draws, not one after the other: for work nobody is
   * waiting for, which then leaves the page at least half of every frame.
   */
  eachFrame?: boolean;
}

/**
 * A pace for one long job. `patience` is how long it waits for the page to stop being used
 * each time it rests: short for what the app is waiting for (its rooms), long for what
 * nobody is (messages of rooms that aren't open).
 */
export function pace(patience: number, options: PaceOptions = {}): Pace {
  const { slice = SLICE_MS, eachFrame = false } = options;
  watchInput();
  let started = now();
  return {
    spent: () => now() - started >= slice,
    async rest() {
      if (eachFrame) await frame();
      await giveWay(patience);
      started = now();
    },
  };
}
