// A value the shell's parts share, and hear about: what a part of the screen draws from one
// is redrawn alone, so a message from the page never redraws the web view.
import { useSyncExternalStore } from "react";

export interface Store<T> {
  get: () => T;
  /** Sets it, if it's another value than it has. */
  set: (value: T) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createStore<T>(initial: T): Store<T> {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(value) {
      if (Object.is(value, current)) return;
      current = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get);
}
