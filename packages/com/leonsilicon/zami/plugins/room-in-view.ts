// Tells the shell which conversation is on screen, so that a message in it isn't also
// announced over it (push-notifications-plugin.ts in @-/com.leonsilicon.zami.shell).
import { requireModule } from "#registry";
import { watch } from "#runes.svelte";
import { inShell, postToShell } from "#shell-channel";

/** The parts of Zam's stores that decide what's on screen. */
export interface Surface {
  rooms: {
    activeRoomId: string | null;
    showInbox: boolean;
    showSpaceHome: boolean;
    draftDm: object | null;
  };
  ui: {
    isMobile: boolean;
    leftOpen: boolean;
    /** The tab the app shows (the `zam.tab-navigation` codemod). */
    zamiTab?: string;
  };
}

/** The room whose conversation can be seen, or null. */
export function roomInView({ rooms, ui }: Surface): string | null {
  const elsewhere =
    rooms.showInbox ||
    rooms.showSpaceHome ||
    rooms.draftDm !== null ||
    // (At a phone's width the drawer is over the conversation.)
    (ui.isMobile && ui.leftOpen) ||
    (ui.zamiTab !== undefined && ui.zamiTab !== "home");
  return elsewhere ? null : rooms.activeRoomId;
}

let reporting = false;

/** Reports the room in view from now on. */
export function reportRoomInView(): void {
  if (reporting || !inShell()) return;
  const surface: Surface = {
    rooms: requireModule("$lib/stores/rooms.svelte").roomsState as Surface["rooms"],
    ui: requireModule("$lib/stores/interface.svelte").interfaceState as Surface["ui"],
  };
  reporting = true;
  watch(
    () => roomInView(surface),
    (roomId) => postToShell({ type: "zami", event: "roomInView", roomId }),
  );
}
