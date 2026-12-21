// How much of the window the keyboard covers, from what React Native reports of it.
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { androidKeyboardOverlap, iosKeyboardOverlap } from "#keyboard";

const phone = { height: 874, bottomInset: 34 };
const tablet = { height: 1366, bottomInset: 20 };

test("a docked iOS keyboard covers the window from its top down", () => {
  assert.equal(iosKeyboardOverlap(null, phone), 0);
  assert.equal(iosKeyboardOverlap({ screenY: 538, height: 336 }, phone), 336);
});

test("a keyboard that floats or is split leaves the bottom of the window free", () => {
  assert.equal(iosKeyboardOverlap({ screenY: 700, height: 320 }, tablet), 0);
  // (With "Prefer Cross-Fade Transitions", one that goes is reported at the top.)
  assert.equal(iosKeyboardOverlap({ screenY: 0, height: 336 }, phone), 0);
});

test("a hardware keyboard's bar covers what's shown of it, not the height it's reported with", () => {
  assert.equal(iosKeyboardOverlap({ screenY: 1297, height: 420 }, tablet), 69);
  assert.equal(iosKeyboardOverlap({ screenY: 1366, height: 420 }, tablet), 0);
});

test("an Android keyboard covers the navigation bar too, which its height leaves out", () => {
  assert.equal(androidKeyboardOverlap(null, { height: 915, bottomInset: 48 }), 0);
  assert.equal(
    androidKeyboardOverlap({ screenY: 567, height: 300 }, { height: 915, bottomInset: 48 }),
    348,
  );
});
