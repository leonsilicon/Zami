import type { Change } from "@-/com.leonsilicon.zami.configs.patches.codemods";

export const spaceChanges: Change[] = [
  [
    "    let { onOpenSpaceSettings }: Props = $props();",
    "    let { onOpenSpaceSettings, onNavigate }: Props = $props();",
  ],
  [
    "        onOpenSpaceSettings?: (room: Room) => void;",
    "        onOpenSpaceSettings?: (room: Room) => void;\n        onNavigate: () => void;",
  ],
  [
    'class="space-rail w-[4.5rem] bg-zam-backgroundTertiary flex flex-col items-center py-3 gap-2 overflow-y-auto scrollbar-hide flex-shrink-0"',
    'class="zami-server-list" aria-label={t("zami.servers")}',
  ],
  [
    '            onclick={pick}\n            data-nav-space=""',
    `            onclick={() => {
                pick();
                onNavigate();
            }}
            aria-current={active ? "true" : undefined}
            data-nav-space=""`,
  ],
  [
    "            {#each [getNotifs()] as n}",
    '            <span class="zami-server-name">{label}</span>\n            {#each [getNotifs()] as n}',
  ],
  [
    "            {@render voiceBadge(getPinnedVoice(room), false)}",
    '            <span class="zami-server-name">{roomName}</span>\n            {@render voiceBadge(getPinnedVoice(room), false)}',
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
  ],
  [
    "                {@render voiceBadge(spaceVoice, false)}",
    '                <span class="zami-server-name">{spaceName}</span>\n                {@render voiceBadge(spaceVoice, false)}',
  ],
  [
    "                    {#if folderHasActive && !isExpanded}",
    '                    <span class="zami-server-name">{folderName}</span>\n                    {#if folderHasActive && !isExpanded}',
  ],
  [
    "                                data-nav-space={space.roomId}",
    '                                aria-current={isActive ? "true" : undefined}\n                                data-nav-space={space.roomId}',
  ],
  [
    "                                {@render voiceBadge(childVoice, true)}",
    '                                <span class="zami-server-name">{childName}</span>\n                                {@render voiceBadge(childVoice, true)}',
  ],
  [
    "    </button>\n\n    <!-- Explore public rooms -->",
    '        <span class="zami-server-name">{t("spaceSidebar.addASpace")}</span>\n    </button>\n\n    <!-- Explore public rooms -->',
  ],
  [
    "    </button>\n\n    <!-- Touch drag ghost -->",
    '        <span class="zami-server-name">{t("spaceSidebar.exploreRooms")}</span>\n    </button>\n\n    <!-- Touch drag ghost -->',
  ],
];
