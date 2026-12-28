// Exact edits inside syntax nodes that jssg selects, as Haniverse's codemods make them:
// parsing picks the node (the tightest of the given kinds that contains an anchor), and the
// edit replaces exact text within it (or within the new text of an enclosing node an earlier
// edit changed). An anchor that isn't found, or is found twice, throws, so upstream drift
// fails loudly instead of leaving the file unpatched. An npm package's edits have a marker:
// one whose marker is already in the file is skipped, so the codemod can run again on a file
// it changed (`bun patch` hands back the patched package).
//
// An anchor that upstream only reindented or rewrapped still matches, ignoring whitespace
// (anchor.ts), and the edit prints a line `_patches check` reports, so the anchor gets
// refreshed; a change to the code itself still throws.
//
// No runtime imports from npm: this runs inside `codemod jssg run`'s sandbox.
import type { Edit, SgNode, SgRoot } from "@codemod.com/jssg-types/main";
import { containsAnchor, findAnchor, REFLOWED_PREFIX, reflowedReplacement } from "#anchor";

export interface NodeEdit {
  /** Tree-sitter node kinds to look in (in patch.json's language); the whole file if absent. */
  kinds?: readonly string[];
  /** Text the node contains, before the edit and after it; `from` if absent. */
  contains?: string;
  /** The text within the node to replace: found once (ignoring whitespace if not exactly). */
  from: string;
  to: string;
  /** Text only the edited file has. Only for an npm package. */
  marker?: string;
}

/** Text of the file to replace: found once (ignoring whitespace if not exactly). */
export type Change = [from: string, to: string];

function tightestNode(root: SgRoot, edit: NodeEdit): SgNode {
  const top = root.root();
  const { kinds = [String(top.kind())], contains = edit.from } = edit;
  // findAll looks below the root, never at it.
  const candidates = [
    ...(kinds.includes(String(top.kind())) ? [top] : []),
    ...kinds.flatMap((kind) => top.findAll({ rule: { kind } })),
  ].sort((a, b) => a.text().length - b.text().length);
  const node =
    candidates.find((candidate) => candidate.text().includes(contains)) ??
    candidates.find((candidate) => containsAnchor(candidate.text(), contains));
  if (node === undefined) {
    throw new Error(
      `${root.filename()}: no ${kinds.join("/")} contains ${JSON.stringify(contains.slice(0, 120))}`,
    );
  }
  return node;
}

/** The file with `edits` made, or null when every one is already there. */
export function editNodes(root: SgRoot, edits: readonly NodeEdit[]): string | null {
  const source = root.root().text();
  const pending = new Map<SgNode, string>();
  for (const edit of edits) {
    if (edit.marker !== undefined && source.includes(edit.marker)) continue;
    const node = tightestNode(root, edit);
    // An edit inside a node an earlier edit changed goes into that node's new text: its
    // replacement would otherwise overwrite this one.
    const enclosing = new Set([node.id(), ...node.ancestors().map((other) => other.id())]);
    const known = [...pending.keys()].find((other) => enclosing.has(other.id()));
    if (
      known === undefined &&
      [...pending.keys()].some((other) => other.ancestors().some((up) => up.id() === node.id()))
    ) {
      throw new Error(
        `${root.filename()}: the edit for ${JSON.stringify(edit.from.slice(0, 80))} contains an ` +
          `earlier edit's node, whose change it would overwrite: list it before that edit.`,
      );
    }
    const target = known ?? node;
    const text = pending.get(target) ?? target.text();
    const matches = findAnchor(text, edit.from);
    const match = matches[0];
    if (match === undefined) {
      throw new Error(
        `${root.filename()}: anchor drifted: ${JSON.stringify(edit.from.slice(0, 160))}`,
      );
    }
    if (matches.length > 1) {
      throw new Error(
        `${root.filename()}: anchor is ambiguous: ${JSON.stringify(edit.from.slice(0, 160))}`,
      );
    }
    if (!match.exact) {
      console.warn(`${REFLOWED_PREFIX}${JSON.stringify(edit.from.slice(0, 80))}`);
    }
    const to = match.exact ? edit.to : reflowedReplacement(edit.from, edit.to);
    pending.set(target, text.slice(0, match.start) + to + text.slice(match.end));
  }
  if (pending.size === 0) return null;
  const replacements: Edit[] = [...pending].map(([node, text]) => node.replace(text));
  return root.root().commitEdits(replacements);
}

/** The file with `changes` made. */
export function editText(root: SgRoot, changes: readonly Change[]): string | null {
  return editNodes(
    root,
    changes.map(([from, to]) => ({ from, to })),
  );
}
