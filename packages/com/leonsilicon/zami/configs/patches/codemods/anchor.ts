// Where an edit's anchor is in a node's text: exactly, or else ignoring whitespace and the
// trailing commas Prettier adds or drops as it wraps a list, so an anchor survives upstream
// reindenting or rewrapping the code around it but not a change to the code itself. Pure, so
// it's tested without jssg.

/** A match of an anchor in a text: `text.slice(start, end)`. */
export interface AnchorMatch {
  start: number;
  end: number;
  /** False when it matched only with whitespace ignored. */
  exact: boolean;
}

/** Prefix of a message `editNodes` prints when an anchor matched only with whitespace ignored. */
export const REFLOWED_PREFIX = "zami-codemod reflowed: ";

function exactMatches(text: string, needle: string): AnchorMatch[] {
  const matches: AnchorMatch[] = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
    matches.push({ start: at, end: at + needle.length, exact: true });
  }
  return matches;
}

/**
 * `text` without whitespace or trailing commas (a comma before a closing bracket), and the
 * index in `text` of each character kept.
 */
function squeeze(text: string): { squeezed: string; at: number[] } {
  let squeezed = "";
  const at: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (/\s/.test(char)) continue;
    if (char === "," && /^\s*[)\]}]/.test(text.slice(index + 1, index + 200))) continue;
    squeezed += char;
    at.push(index);
  }
  return { squeezed, at };
}

/**
 * Every match of `needle` in `text`. The exact ones when there are any; otherwise those that
 * differ from it only in whitespace and trailing commas, from the needle's first character
 * that counts to its last.
 */
export function findAnchor(text: string, needle: string): AnchorMatch[] {
  const exact = exactMatches(text, needle);
  if (exact.length > 0) return exact;
  const core = squeeze(needle).squeezed;
  if (core === "") return [];
  const { squeezed, at } = squeeze(text);
  return exactMatches(squeezed, core).map(({ start, end }) => ({
    start: at[start]!,
    end: at[end - 1]! + 1,
    exact: false,
  }));
}

/** Whether `text` contains `needle`, exactly or ignoring whitespace. */
export function containsAnchor(text: string, needle: string): boolean {
  return findAnchor(text, needle).length > 0;
}

/**
 * The replacement for a match that ignored whitespace: `to` without the whitespace `from`
 * starts and ends with, since the match spans only from its first non-space character to
 * its last.
 */
export function reflowedReplacement(from: string, to: string): string {
  const lead = /^\s*/.exec(from)![0];
  const trail = /\s*$/.exec(from)![0];
  let core = to;
  if (core.startsWith(lead)) core = core.slice(lead.length);
  if (trail !== "" && core.endsWith(trail)) core = core.slice(0, core.length - trail.length);
  return core;
}
