import type { SgRoot } from "@codemod.com/jssg-types/main";
import { editNodes } from "@-/com.leonsilicon.zami.configs.patches.codemods";

/** Give Zam's native pusher the identity and alert format of Zami's Expo gateway. */
export default function codemod(root: SgRoot): string | null {
  if (root.filename().endsWith("/NotificationSettings.svelte")) {
    // Zam's iOS settings offer its sideload relays (Bark, ntfy, Companion PWA) in place of
    // the OS permission prompt. Zami's iOS app pushes through Zami's gateway, as on Android.
    return editNodes(root, [
      {
        kinds: [String(root.root().kind())],
        contains: "    const iosNative = isIos();",
        from: "    const iosNative = isIos();",
        to: "    const iosNative = false; // Zami: iOS pushes through Zami's gateway (zam.zami-pusher)",
        marker: "const iosNative = false; // Zami",
      },
    ]);
  }
  return editNodes(root, [
    {
      kinds: ["program"],
      contains: "const APP_ID =",
      from: 'const APP_ID = isIos() ? "moe.crafty.matrix.ios" : "moe.crafty.matrix";',
      to: `const APP_ID: string =
    (globalThis as { __zamiShell?: { appId?: string | null } }).__zamiShell
        ?.appId ?? "com.leonsilicon.zami";`,
      marker: "__zamiShell?: { appId?: string | null }",
    },
    {
      kinds: ["program"],
      contains: 'app_display_name: "Zam",',
      from: 'app_display_name: "Zam",',
      to: 'app_display_name: "Zami",',
      marker: 'app_display_name: "Zami",',
    },
    {
      kinds: ["program"],
      contains: "function apnsPayload",
      from: `/**
 * iOS: Sygnal sends \`default_payload\` as the APNs payload base. The
 * notification service extension (ios/App/NotificationService) only runs for
 * a visible alert with mutable-content, so the pusher carries a placeholder
 * alert that the extension replaces with the real sender and text.
 */
function apnsPayload<T extends object>(
    tagPayload: T,
): T | Record<string, unknown> {
    if (!isIos()) return tagPayload;
    const base =
        (tagPayload as { default_payload?: Record<string, unknown> })
            .default_payload ?? {};
    return {
        default_payload: {
            ...base,
            aps: {
                "mutable-content": 1,
                alert: { body: t("notificationPrivacy.newMessage") },
                sound: "default",
            },
        },
    };
}`,
      to: `/** Add the Expo alert alongside Zam's opaque account tag. */
function expoPayload(tagPayload: ReturnType<typeof pushTagPayload>) {
    return {
        default_payload: {
            ...tagPayload.default_payload,
            expo: {
                body: t("notificationPrivacy.newMessage"),
                sound: "default",
                ...(isIos() ? { mutableContent: true } : {}),
            },
        },
    };
}`,
      marker: "function expoPayload(",
    },
    {
      kinds: ["program"],
      contains: "...apnsPayload(",
      from: `        ...apnsPayload(
            pushTagPayload(ensurePushTag(matrixClient.getUserId() || "")),
        ),`,
      to: `        ...expoPayload(
            pushTagPayload(ensurePushTag(matrixClient.getUserId() || "")),
        ),`,
      marker: "...expoPayload(",
    },
    {
      kinds: ["program"],
      contains: "await initIosSideloadPush(matrixClient);",
      from: `        if (isIos()) {
            await initIosSideloadPush(matrixClient);
            return;
        }
`,
      to: `        // Zami: iOS registers its Expo token with Zami's gateway (the "fcm"
        // path below), not one of Zam's sideload relays (Bark, ntfy, PWA).
`,
      marker: "not one of Zam's sideload relays",
    },
    {
      kinds: ["program"],
      contains: `import { nativeNotificationIds`,
      from: `import { nativeNotificationIds } from "$lib/utils/nativeNotificationId";
import { ensurePushTag } from "$lib/stores/accounts.svelte";
import { pushTagPayload } from "$lib/utils/pushTag";
import { navigateToRoom } from "$lib/stores/rooms.svelte";
`,
      to: `import { accountsState, ensurePushTag } from "$lib/stores/accounts.svelte";
import { LEGACY_PUSH_ACCOUNT_FIELD, PUSH_TAG_FIELD, pushTagPayload } from "$lib/utils/pushTag";
`,
      marker: `import { accountsState, ensurePushTag }`,
    },
    {
      kinds: ["program"],
      contains: `// User tapped a notification`,
      from: `        (action) => {
            if (isIos()) {
                runIosNotificationAction(
                    action.actionId,
                    action.notification.data,
                    action.inputValue,
                );
                return;
            }
            const roomId = action.notification.data?.room_id;
            // event_id_only FCM data carries the event; thread it so the tap
            // jumps to the exact message, not just the room.
            const eventId = action.notification.data?.event_id;
            if (roomId) {
                // Navigate to the room (switching space if needed).
                navigateToRoom(roomId, eventId);
            }
        },
`,
      to: `        (action) => {
            const data = action.notification.data;
            runExpoNotificationAction(
                action.actionId,
                { ...data, user_id: expoNotificationAccount(data) },
                action.inputValue,
            );
        },
`,
      marker: `runExpoNotificationAction(
                action.actionId,`,
    },
    {
      kinds: ["program"],
      contains: `function runIosNotificationAction(`,
      from: `/**
 * iOS notification taps and actions reach the same window hooks the Android
 * MainActivity calls. On a cold start AppShell may not have defined them yet,
 * so wait for the hook (every 500 ms, up to 3 minutes, like MainActivity).
 */
function runIosNotificationAction(
`,
      to: `/** Resolve the gateway's opaque account tag against this device's registry. */
function expoNotificationAccount(data?: Record<string, unknown>): string | undefined {
    const tag = data?.[PUSH_TAG_FIELD];
    if (typeof tag === "string")
        return accountsState.registry.accounts.find((account) => account.pushTag === tag)?.userId;
    const legacyAccount = data?.[LEGACY_PUSH_ACCOUNT_FIELD];
    return typeof legacyAccount === "string" ? legacyAccount : undefined;
}

/** Wait for Zam's notification hook when a tap starts the app. */
function runExpoNotificationAction(
`,
      marker: `function expoNotificationAccount(`,
    },
    {
      kinds: ["program"],
      contains: `export async function dismissNativeRoomNotifications(`,
      from: `/**
 * Take down \`userId\`'s Android notifications of rooms that have been read
 * (here or on another device). MatrixMessagingService posts one per account
 * and room (nativeNotificationId.ts); a server that sends no "clear" push
 * would otherwise leave them up after the messages were read. Another
 * account's notification for the same room stays up.
 */
export async function dismissNativeRoomNotifications(
    userId: string | null,
    roomIds: readonly string[],
): Promise<void> {
    if (!Capacitor.isNativePlatform() || roomIds.length === 0) return;
    try {
        const wanted = new Set(
            roomIds.flatMap((r) =>
                nativeNotificationIds(userId, r).map((id) => String(id)),
            ),
        );
        const { notifications } =
            await PushNotifications.getDeliveredNotifications();
        // iOS: APNs picks the request ids, so match the room and account the
        // notification service extension put in userInfo instead.
        const rooms = new Set(roomIds);
        const hits = isIos()
            ? notifications.filter(
                  (n) =>
                      rooms.has(n.data?.room_id) &&
                      (!userId || n.data?.user_id === userId),
              )
            : notifications.filter((n) => wanted.has(String(n.id)));
`,
      to: `/** Remove delivered Expo notifications for the rooms this account has read. */
export async function dismissNativeRoomNotifications(
    userId: string | null,
    roomIds: readonly string[],
): Promise<void> {
    if (!Capacitor.isNativePlatform() || roomIds.length === 0) return;
    try {
        const rooms = new Set(roomIds);
        const { notifications } =
            await PushNotifications.getDeliveredNotifications();
        const hits = notifications.filter(({ data }) => {
            if (!rooms.has(data?.room_id)) return false;
            if (!userId) return true;
            const account = expoNotificationAccount(data);
            if (account) return account === userId;
            return !data?.[PUSH_TAG_FIELD] && accountsState.registry.activeUserId === userId;
        });
`,
      marker: `Remove delivered Expo notifications`,
    },
  ]);
}
