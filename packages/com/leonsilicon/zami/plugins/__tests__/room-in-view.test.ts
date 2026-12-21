// Which conversation counts as being on screen.
import { expect, test, vi } from "vite-plus/test";

// (Runes are compiled by Svelte, with Zam's app.)
vi.mock("#runes.svelte", () => ({ watch: () => () => {} }));

const { roomInView } = await import("#room-in-view");

const rooms = {
  activeRoomId: "!a:example.org",
  showInbox: false,
  showSpaceHome: false,
  draftDm: null,
};
const ui = { isMobile: true, leftOpen: false, zamiTab: "home" };

test("a conversation is in view while nothing takes its place", () => {
  expect(roomInView({ rooms, ui })).toBe("!a:example.org");
  expect(roomInView({ rooms: { ...rooms, activeRoomId: null }, ui })).toBe(null);
});

test("another tab, the drawer on a phone, or another view hides it", () => {
  for (const tab of ["notifications", "servers", "settings", "profile"]) {
    expect(roomInView({ rooms, ui: { ...ui, zamiTab: tab } })).toBe(null);
  }
  expect(roomInView({ rooms, ui: { ...ui, leftOpen: true } })).toBe(null);
  // (Beside the conversation, where there's room for both.)
  expect(roomInView({ rooms, ui: { ...ui, isMobile: false, leftOpen: true } })).toBe(
    rooms.activeRoomId,
  );
  expect(roomInView({ rooms: { ...rooms, showInbox: true }, ui })).toBe(null);
  expect(roomInView({ rooms: { ...rooms, showSpaceHome: true }, ui })).toBe(null);
  expect(roomInView({ rooms: { ...rooms, draftDm: {} }, ui })).toBe(null);
});
