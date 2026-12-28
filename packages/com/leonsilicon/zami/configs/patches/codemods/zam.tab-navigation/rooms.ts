import type { Change } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export const roomsChanges: Change[] = [
  [
    "    if (spaceId === roomsState.activeSpaceId) return;",
    '    interfaceState.zamiTab = "home";\n    if (spaceId === roomsState.activeSpaceId) return;',
  ],
  [
    "    markRoomPendingArrival(roomId);\n    roomsState.draftDm = null;",
    '    interfaceState.zamiTab = "home";\n    markRoomPendingArrival(roomId);\n    roomsState.draftDm = null;',
  ],
  [
    "export function showInviteInbox(): void {\n    roomsState.draftDm = null;",
    'export function showInviteInbox(): void {\n    interfaceState.zamiTab = "home";\n    roomsState.draftDm = null;',
  ],
  [
    "    roomsState.draftDm = { userId, encrypt };",
    '    interfaceState.zamiTab = "home";\n    roomsState.draftDm = { userId, encrypt };',
  ],
];
