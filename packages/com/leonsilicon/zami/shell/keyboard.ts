// How much of the window's bottom the keyboard covers. React Native reports the keyboard's
// frame differently on each platform, and its height alone is right on neither.

/** The part of React Native's keyboard event this reads (`endCoordinates`). */
export interface KeyboardFrame {
  /** Its top, from the top of the window. */
  screenY: number;
  height: number;
}

/** The window the keyboard is over. */
export interface KeyboardWindow {
  height: number;
  /** The safe area at its bottom (the home indicator, the navigation bar). */
  bottomInset: number;
}

/**
 * How much of the window's bottom an iOS keyboard covers. One that floats or is split (iPad)
 * leaves the bottom free, and one that's mostly off screen (a hardware keyboard's bar)
 * covers only what's shown of it.
 */
export function iosKeyboardOverlap(frame: KeyboardFrame | null, window: KeyboardWindow): number {
  if (frame === null || frame.height <= 0) return 0;
  if (frame.screenY + frame.height < window.height - 1) return 0;
  return Math.max(0, window.height - frame.screenY);
}

/**
 * How much of the window's bottom an Android keyboard covers. The app is drawn edge to edge,
 * and React Native leaves the navigation bar out of the keyboard's height (ReactRootView's
 * `checkForKeyboardEvents`: the IME's inset less the system bars').
 */
export function androidKeyboardOverlap(
  frame: KeyboardFrame | null,
  window: KeyboardWindow,
): number {
  if (frame === null || frame.height <= 0) return 0;
  return frame.height + window.bottomInset;
}
