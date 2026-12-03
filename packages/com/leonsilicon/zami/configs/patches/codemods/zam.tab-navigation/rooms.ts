import type { Change } from "#codemod";

export const roomsChanges: Change[] = [
  [
    "    if (spaceId === roomsState.activeSpaceId) return;",
    '    interfaceState.zamiTab = "home";\n    if (spaceId === roomsState.activeSpaceId) return;',
    'interfaceState.zamiTab = "home";\n    if (spaceId === roomsState.activeSpaceId)',
  ],
  [
    "pendingJump: null as { roomId: string; eventId: string } | null,",
    "pendingJump: null as { roomId: string; eventId: string; threadRootId?: string } | null,",
    "eventId: string; threadRootId?: string } | null",
  ],
  [
    "    markRoomPendingArrival(roomId);\n    roomsState.draftDm = null;",
    '    interfaceState.zamiTab = "home";\n    markRoomPendingArrival(roomId);\n    roomsState.draftDm = null;',
    'interfaceState.zamiTab = "home";\n    markRoomPendingArrival(roomId);',
  ],
  [
    "export function showInviteInbox(): void {\n    roomsState.draftDm = null;",
    'export function showInviteInbox(): void {\n    interfaceState.zamiTab = "home";\n    roomsState.draftDm = null;',
    'function showInviteInbox(): void {\n    interfaceState.zamiTab = "home";',
  ],
  [
    "    roomsState.draftDm = { userId, encrypt };",
    '    interfaceState.zamiTab = "home";\n    roomsState.draftDm = { userId, encrypt };',
    'interfaceState.zamiTab = "home";\n    roomsState.draftDm = { userId, encrypt };',
  ],
  [
    "export function navigateToRoom(roomId: string, eventId?: string): void {",
    "export function navigateToRoom(roomId: string, eventId?: string, threadRootId?: string): void {",
    "eventId?: string, threadRootId?: string): void",
  ],
  [
    "    roomsState.pendingJump = eventId ? { roomId, eventId } : null;",
    "    roomsState.pendingJump = eventId ? { roomId, eventId, threadRootId } : null;",
    "roomsState.pendingJump = eventId ? { roomId, eventId, threadRootId }",
  ],
];

export const messageAreaChanges: Change[] = [
  [
    "            void scrollToMessage(jump.eventId);",
    `            if (jump.threadRootId) {
                openThread(jump.threadRootId);
                threadJumpEventId = jump.eventId;
            } else {
                void scrollToMessage(jump.eventId);
            }`,
    "openThread(jump.threadRootId);",
  ],
];
