// What the web view's messages go through (protocol.ts). Two things are settled here, for
// every message there is or will be:
//
// - Only the app's own pages are heard. Frames the app embeds (a room's widgets, a video)
//   can reach react-native-webview's message handler too, and what they say isn't the app's:
//   a call to a plugin, or a page for the next launch to draw.
// - Each message belongs to the document that sent it. The first one of a new document ends
//   the last one, whatever order the web view reports its loading in, and a late one of a
//   document that has ended is dropped.
import type { Bridge } from "#bridge";
import { originOf } from "#origin";
import { parsePageMessage, type CapacitorCall, type PageMessage } from "#protocol";

type ShellMessage = Exclude<PageMessage, CapacitorCall>;

export type PageHandlers = {
  [Event in ShellMessage["event"]]: (message: Extract<ShellMessage, { event: Event }>) => void;
} & {
  /** Another document has taken over: what the last one showed around it is gone. */
  documentChanged(): void;
};

/** How many ended documents are remembered: messages come late by a moment, not by many. */
const MAX_ENDED = 8;

export class PageReceiver {
  #document: string | null = null;
  readonly #ended: string[] = [];
  readonly #origin: string;
  readonly #bridge: Bridge;
  readonly #handlers: PageHandlers;

  constructor(options: { origin: string; bridge: Bridge; handlers: PageHandlers }) {
    this.#origin = options.origin;
    this.#bridge = options.bridge;
    this.#handlers = options.handlers;
  }

  /** Takes a message from a frame at `url` (or, on Android, of that origin). */
  receive(raw: string, url: string): void {
    if (originOf(url) !== this.#origin) return;
    const envelope = parsePageMessage(raw);
    if (envelope === null || !this.#enter(envelope.document)) return;
    const { document, message } = envelope;
    if (message.type === "capacitor") void this.#bridge.call(document, message);
    else (this.#handlers[message.event] as (message: ShellMessage) => void)(message);
  }

  /** The web view and its document are gone. */
  end(): void {
    if (this.#document === null) return;
    this.#ended.push(this.#document);
    if (this.#ended.length > MAX_ENDED) this.#ended.shift();
    this.#document = null;
    this.#bridge.disconnect();
    this.#handlers.documentChanged();
  }

  /** Whether `document` is the one that's shown: it is from its first message on. */
  #enter(document: string): boolean {
    if (document === this.#document) return true;
    if (this.#ended.includes(document)) return false;
    this.end();
    this.#document = document;
    this.#bridge.connect(document);
    return true;
  }
}
