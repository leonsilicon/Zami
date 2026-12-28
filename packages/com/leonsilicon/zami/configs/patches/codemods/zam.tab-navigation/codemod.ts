import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editText, type Change } from "@-/com.leonsilicon.zami.configs.patches.codemods";
import { matrixChanges, notificationsChanges } from "#recent";
import { messageAreaChanges, roomsChanges } from "#rooms";
import { footerChanges, profileChanges, settingsChanges } from "#settings";
import { shellChanges } from "#shell";
import { spaceChanges } from "#spaces";

const changes: Record<string, Change[]> = {
  "AppShell.svelte": shellChanges,
  "AppSettings.svelte": settingsChanges,
  "AccountSettings.svelte": profileChanges,
  "ProfileFooter.svelte": footerChanges,
  "MessageArea.svelte": messageAreaChanges,
  "NotificationsPanel.svelte": notificationsChanges,
  "SpaceSidebar.svelte": spaceChanges,
  "client.ts": matrixChanges,
  "rooms.svelte.ts": roomsChanges,
  "interface.svelte.ts": [
    [
      "    sidebar: null as SidebarId | null,",
      '    sidebar: null as SidebarId | null,\n    zamiTab: "home" as "home" | "notifications" | "servers" | "settings" | "profile",',
    ],
  ],
};

const strings: Record<string, [servers: string, empty: string]> = {
  en: ["Servers", "No recent messages"],
  de: ["Server", "Keine aktuellen Nachrichten"],
  es: ["Servidores", "No hay mensajes recientes"],
  fr: ["Serveurs", "Aucun message récent"],
  ja: ["サーバー", "最近のメッセージはありません"],
  pt: ["Servidores", "Não há mensagens recentes"],
  ru: ["Серверы", "Нет недавних сообщений"],
  uk: ["Сервери", "Немає нещодавніх повідомлень"],
  zh: ["服务器", "没有最近的消息"],
};

export default function codemod(root: SgRoot): string | null {
  const file = root.filename().split("/").at(-1) ?? "";
  const locale = strings[file.replace(/\.ts$/, "")];
  const edits: Change[] = locale
    ? [
        [
          '    "common.settings":',
          `    "zami.servers": ${JSON.stringify(locale[0])},\n    "zami.noRecentMessages": ${JSON.stringify(locale[1])},\n    "common.settings":`,
        ],
      ]
    : (changes[file] ?? []);
  return editText(root, edits);
}
