// An anchor matches what upstream only reindented or rewrapped, never what it changed.
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { containsAnchor, findAnchor, reflowedReplacement } from "#anchor";

test("an exact match is used as it is", () => {
  const text = "a();\n    b(x);\n";
  assert.deepEqual(findAnchor(text, "    b(x);"), [{ start: 5, end: 14, exact: true }]);
});

test("exact matches win over ones that ignore whitespace", () => {
  // The second `b(x)` matches only ignoring whitespace: one exact match is unambiguous.
  assert.equal(findAnchor("b(x);\nb( x );", "b(x);").length, 1);
});

test("a reindented anchor matches from its first non-space character to its last", () => {
  // Upstream took a level of nesting away.
  const text = "if (y) {\n    out.push(osc);\n}";
  const [match, ...rest] = findAnchor(text, "        out.push(osc);\n");
  assert.equal(rest.length, 0);
  assert.equal(match?.exact, false);
  assert.equal(text.slice(match!.start, match!.end), "out.push(osc);");
});

test("a rewrapped call matches, with the trailing comma Prettier adds", () => {
  const upstream = `...apnsPayload(\n            pushTagPayload(tag),\n        ),`;
  const [match] = findAnchor(upstream, "...apnsPayload(pushTagPayload(tag)),");
  assert.equal(match?.exact, false);
  assert.equal(upstream.slice(match!.start, match!.end), upstream);
});

test("changed code doesn't match", () => {
  assert.deepEqual(findAnchor("osc.start(t0);", "osc.stop(t0);"), []);
  // A comma between arguments is code.
  assert.deepEqual(findAnchor("f(a, b)", "f(ab)"), []);
  assert.equal(containsAnchor("let a = 1;", "let a = 2;"), false);
});

test("two matches that ignore whitespace are ambiguous, not resolved", () => {
  assert.equal(findAnchor("f( a );\nf(a );", "f(a);").length, 2);
});

test("a trailing comma is ignored either way", () => {
  assert.equal(findAnchor("f(\n    a,\n)", "f(a)")[0]?.exact, false);
  assert.equal(findAnchor("[a, b]", "[\n  a,\n  b,\n]")[0]?.exact, false);
});

test("whitespace alone is no anchor", () => {
  assert.deepEqual(findAnchor("a b", " \n"), []);
});

test("a reflowed replacement drops the whitespace the match left out", () => {
  assert.equal(
    reflowedReplacement("    return x;\n", "    return y;\n    return x;\n"),
    "return y;\n    return x;",
  );
  // Text the anchor doesn't start or end with is kept.
  assert.equal(reflowedReplacement("a();", "// note\na();"), "// note\na();");
});
