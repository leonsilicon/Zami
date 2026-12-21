// Which web view is shown and when it can be seen, through every way one's life ends.
import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vite-plus/test";
import { COVER_TIMEOUT_MS, DEATHS_WINDOW_MS, MAX_DEATHS, WebViewLifecycle } from "#web-view-state";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function started(): WebViewLifecycle {
  const lifecycle = new WebViewLifecycle();
  lifecycle.start();
  return lifecycle;
}

test("the web view is covered until its launch frame has painted, not until it has loaded", () => {
  const lifecycle = started();
  lifecycle.loaded();
  assert.equal(lifecycle.state.get().covered, true);
  lifecycle.drawn();
  assert.equal(lifecycle.state.get().covered, false);
});

test("without a frame it's shown once it has loaded, whichever is heard of first", () => {
  const first = started();
  first.undrawn();
  assert.equal(first.state.get().covered, true);
  first.loaded();
  assert.equal(first.state.get().covered, false);

  const second = started();
  second.loaded();
  second.undrawn();
  assert.equal(second.state.get().covered, false);
});

test("a page that says nothing is shown after a while", () => {
  const lifecycle = started();
  vi.advanceTimersByTime(COVER_TIMEOUT_MS);
  assert.equal(lifecycle.state.get().covered, false);
});

test("a web view whose process has gone is replaced, covered like the first one", () => {
  const lifecycle = started();
  lifecycle.drawn();
  lifecycle.gone();
  assert.deepEqual(lifecycle.state.get(), { instance: 1, covered: true, failure: null });
  // What the last page said doesn't count for this one.
  lifecycle.loaded();
  assert.equal(lifecycle.state.get().covered, true);
  vi.advanceTimersByTime(COVER_TIMEOUT_MS);
  assert.equal(lifecycle.state.get().covered, false);
});

test("in the background, the next web view waits for the app to be opened", () => {
  const lifecycle = started();
  lifecycle.drawn();
  lifecycle.setActive(false);
  lifecycle.gone();
  lifecycle.gone();
  vi.advanceTimersByTime(COVER_TIMEOUT_MS);
  assert.deepEqual(lifecycle.state.get(), { instance: null, covered: true, failure: null });
  lifecycle.setActive(true);
  assert.deepEqual(lifecycle.state.get(), { instance: 1, covered: true, failure: null });
  // And opening the app again leaves a web view that works alone.
  lifecycle.setActive(false);
  lifecycle.setActive(true);
  assert.equal(lifecycle.state.get().instance, 1);
});

test("a process that keeps dying isn't started for ever, but can be tried again", () => {
  const lifecycle = started();
  for (let death = 0; death < MAX_DEATHS; death++) lifecycle.gone();
  const { instance, covered, failure } = lifecycle.state.get();
  assert.deepEqual([instance, covered], [null, false]);
  assert.ok(failure);
  // It stays so until it's asked for.
  lifecycle.setActive(false);
  lifecycle.setActive(true);
  assert.equal(lifecycle.state.get().instance, null);
  lifecycle.retry();
  assert.deepEqual(lifecycle.state.get(), {
    instance: MAX_DEATHS,
    covered: true,
    failure: null,
  });
  lifecycle.gone();
  assert.equal(lifecycle.state.get().failure, null);
});

test("deaths that are far apart are no reason to stop", () => {
  const lifecycle = started();
  for (let death = 0; death < MAX_DEATHS * 3; death++) {
    lifecycle.gone();
    vi.advanceTimersByTime(DEATHS_WINDOW_MS);
  }
  assert.equal(lifecycle.state.get().failure, null);
});

test("a page that couldn't be loaded says why, and what follows its failure changes nothing", () => {
  const lifecycle = started();
  lifecycle.failed("Could not connect to the server.");
  lifecycle.loaded();
  lifecycle.undrawn();
  vi.advanceTimersByTime(COVER_TIMEOUT_MS);
  assert.deepEqual(lifecycle.state.get(), {
    instance: null,
    covered: false,
    failure: "Could not connect to the server.",
  });
});
