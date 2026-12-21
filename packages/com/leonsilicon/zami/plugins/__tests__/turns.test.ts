// Work that gives way: a turn of the event loop between slices, and a wait while the page
// is in use, up to the work's patience.
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import {
  frame,
  giveWay,
  IN_USE_MS,
  inUse,
  noteInput,
  noteScroll,
  pace,
  SCROLL_FOLLOWS_MS,
  SLICE_MS,
  turn,
} from "#turns";

/** Holds the thread, as a slice of work does. */
function spin(ms: number): void {
  const until = performance.now() + ms;
  while (performance.now() < until);
}

test("a turn lets what was queued before it run first", async () => {
  const order: string[] = [];
  setTimeout(() => order.push("queued"), 0);
  await turn();
  order.push("after the turn");
  assert.deepEqual(order, ["queued", "after the turn"]);
});

test("work goes on after one turn when the page isn't in use", async () => {
  noteInput(-Infinity);
  // (The quickest of a few: a busy machine can hold back any one of them.)
  let quickest = Infinity;
  for (let tries = 0; tries < 5; tries++) {
    const started = performance.now();
    await giveWay(5000);
    quickest = Math.min(quickest, performance.now() - started);
  }
  assert.ok(quickest < IN_USE_MS / 2, `resumed after ${quickest} ms`);
});

test("work waits until the page has stopped being used", async () => {
  noteInput();
  assert.equal(inUse(), true);
  const started = performance.now();
  await giveWay(5000);
  const waited = performance.now() - started;
  assert.ok(waited >= IN_USE_MS - 5, `resumed after ${waited} ms`);
  assert.equal(inUse(), false);
});

test("input during the wait puts the work off again", async () => {
  noteInput();
  setTimeout(() => noteInput(), IN_USE_MS / 2);
  const started = performance.now();
  await giveWay(5000);
  const waited = performance.now() - started;
  assert.ok(waited >= IN_USE_MS * 1.5 - 10, `resumed after ${waited} ms`);
});

test("work that has waited out its patience goes on while the page is still in use", async () => {
  noteInput();
  const typing = setInterval(() => noteInput(), 10);
  try {
    const started = performance.now();
    await giveWay(60);
    const waited = performance.now() - started;
    assert.ok(waited >= 55 && waited < IN_USE_MS * 2, `resumed after ${waited} ms`);
    assert.equal(inUse(), true);
  } finally {
    clearInterval(typing);
  }
});

test("a pace's slice is spent once the work has held the thread for it, until it rests", async () => {
  noteInput(-Infinity);
  const pacing = pace(1000);
  assert.equal(pacing.spent(), false);
  spin(SLICE_MS + 1);
  assert.equal(pacing.spent(), true);
  await pacing.rest();
  assert.equal(pacing.spent(), false);
});

test("a job paced by the frame rests until a frame has been drawn, or the page draws none", async () => {
  noteInput(-Infinity);
  // (No page here, so no frames: the wait for one ends at once.)
  const started = performance.now();
  await frame();
  await pace(1000, { eachFrame: true }).rest();
  assert.ok(performance.now() - started < IN_USE_MS);
});

test("a scroll is use of the page only when it follows the person's input", () => {
  // The app scrolling a pane of its own as it loads: nobody is using the page.
  noteInput(-Infinity);
  noteScroll();
  assert.equal(inUse(), false);

  // A finger's scroll, which goes on after the finger has left.
  const touched = performance.now() - IN_USE_MS - 20;
  noteInput(touched);
  assert.equal(inUse(), false);
  noteScroll(touched + SCROLL_FOLLOWS_MS - 1);
  noteScroll(touched + 2 * (SCROLL_FOLLOWS_MS - 1));
  assert.equal(inUse(), true);
});
