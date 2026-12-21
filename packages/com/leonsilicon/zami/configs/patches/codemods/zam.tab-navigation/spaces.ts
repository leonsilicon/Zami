import type { Change } from "#codemod";

export const spaceChanges: Change[] = [
  [
    "    let { onOpenSpaceSettings }: Props = $props();",
    "    let { onOpenSpaceSettings, onNavigate }: Props = $props();",
    "onOpenSpaceSettings, onNavigate }: Props",
  ],
  [
    "        onOpenSpaceSettings?: (room: Room) => void;",
    "        onOpenSpaceSettings?: (room: Room) => void;\n        onNavigate: () => void;",
    "onNavigate: () => void;",
  ],
  [
    'class="space-rail w-[4.5rem] bg-zam-backgroundTertiary flex flex-col items-center py-3 gap-2 overflow-y-auto scrollbar-hide flex-shrink-0"',
    'class="zami-server-list" aria-label={t("zami.servers")}',
    'class="zami-server-list"',
  ],
  [
    '            onclick={pick}\n            data-nav-space=""',
    `            onclick={() => {
                pick();
                onNavigate();
            }}
            aria-current={active ? "true" : undefined}
            data-nav-space=""`,
    "                pick();\n                onNavigate();",
  ],
  [
    "            {#each [getNotifs()] as n}",
    '            <span class="zami-server-name">{label}</span>\n            {#each [getNotifs()] as n}',
    'class="zami-server-name">{label}',
  ],
  [
    "            onclick={() => openPinnedRoom(room.roomId)}",
    `            onclick={() => {
                openPinnedRoom(room.roomId);
                onNavigate();
            }}`,
    "openPinnedRoom(room.roomId);\n                onNavigate();",
  ],
  [
    "            {@render voiceBadge(getPinnedVoice(room), false)}",
    '            <span class="zami-server-name">{roomName}</span>\n            {@render voiceBadge(getPinnedVoice(room), false)}',
    'class="zami-server-name">{roomName}',
  ],
  [
    `                onclick={() =>
                    roomsState.activeSpaceId === item.space.roomId &&
                    roomsState.spaceDrillParentId === null
                        ? roomsState.showSpaceHome
                            ? restoreLastRoom()
                            : showSpaceHome()
                        : setActiveSpace(item.space.roomId, undefined, {
                              overview: settingsState.spaceClickOverview,
                          })}`,
    `                onclick={() => {
                    if (roomsState.activeSpaceId === item.space.roomId &&
                        roomsState.spaceDrillParentId === null) {
                        if (roomsState.showSpaceHome) restoreLastRoom();
                        else showSpaceHome();
                    } else {
                        setActiveSpace(item.space.roomId, undefined, {
                            overview: settingsState.spaceClickOverview,
                        });
                    }
                    onNavigate();
                }}
                aria-current={isActive ? "true" : undefined}`,
    "setActiveSpace(item.space.roomId, undefined, {",
  ],
  [
    "                {@render voiceBadge(spaceVoice, false)}",
    '                <span class="zami-server-name">{spaceName}</span>\n                {@render voiceBadge(spaceVoice, false)}',
    'class="zami-server-name">{spaceName}',
  ],
  [
    "                    {#if folderHasActive && !isExpanded}",
    '                    <span class="zami-server-name">{folderName}</span>\n                    {#if folderHasActive && !isExpanded}',
    'class="zami-server-name">{folderName}',
  ],
  [
    `                                onclick={() =>
                                    setActiveSpace(space.roomId, undefined, {
                                        overview:
                                            settingsState.spaceClickOverview,
                                    })}`,
    `                                onclick={() => {
                                    setActiveSpace(space.roomId, undefined, {
                                        overview:
                                            settingsState.spaceClickOverview,
                                    });
                                    onNavigate();
                                }}
                                aria-current={isActive ? "true" : undefined}`,
    "                                    setActiveSpace(space.roomId, undefined, {\n                                        overview:\n                                            settingsState.spaceClickOverview,\n                                    });\n                                    onNavigate();",
  ],
  [
    "                                {@render voiceBadge(childVoice, true)}",
    '                                <span class="zami-server-name">{childName}</span>\n                                {@render voiceBadge(childVoice, true)}',
    'class="zami-server-name">{childName}',
  ],
  [
    "    </button>\n\n    <!-- Explore public rooms -->",
    '        <span class="zami-server-name">{t("spaceSidebar.addASpace")}</span>\n    </button>\n\n    <!-- Explore public rooms -->',
    'class="zami-server-name">{t("spaceSidebar.addASpace")}',
  ],
  [
    "    </button>\n\n    <!-- Touch drag ghost -->",
    '        <span class="zami-server-name">{t("spaceSidebar.exploreRooms")}</span>\n    </button>\n\n    <!-- Touch drag ghost -->',
    'class="zami-server-name">{t("spaceSidebar.exploreRooms")}',
  ],
];
