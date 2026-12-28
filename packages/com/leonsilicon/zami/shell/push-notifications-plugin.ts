// Capacitor's PushNotifications plugin (@capacitor/push-notifications), on expo-notifications.
// Zam registers its pusher with the token `registration` hands it (push.ts `initFcm`); here
// that's an Expo push token, which Zami's own gateway (apps/push-gateway, Zam's
// VITE_PUSH_GATEWAY_URL in the web build) delivers through Expo's push service.
//
// Zam registers once a run, so what fails here (no network yet, as the app starts) is tried
// again here: without a token there's no pusher, and so no notification, until the next one.
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { PluginError, type PluginEvents, type ShellPlugin } from "#bridge";

/** The waits between tries at a token; the last one is repeated. */
const RETRY_MS = [15_000, 60_000, 300_000, 1_800_000];

/** The Expo project the app's push tokens belong to (`eas init` sets it). */
function easProjectId(): string | undefined {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined;
  const id = Constants.easConfig?.projectId ?? extra?.eas?.projectId;
  return typeof id === "string" && id !== "" ? id : undefined;
}

function permission(status: Notifications.NotificationPermissionsStatus): {
  receive: "granted" | "denied" | "prompt";
} {
  if (status.granted) return { receive: "granted" };
  return { receive: status.canAskAgain ? "prompt" : "denied" };
}

interface DeliveredNotification {
  id: string;
  title?: string;
  subtitle?: string;
  body?: string;
  data: Record<string, unknown>;
}

/** A notification as Capacitor describes one. */
function describe(notification: Notifications.Notification): DeliveredNotification {
  const { content, identifier } = notification.request;
  const data = (content.data ?? {}) as Record<string, unknown>;
  return {
    id: identifier,
    ...(content.title ? { title: content.title } : {}),
    ...(content.subtitle ? { subtitle: content.subtitle } : {}),
    ...(content.body ? { body: content.body } : {}),
    data,
  };
}

export function createPushNotificationsPlugin(options: {
  /** The room the user is looking at, if any. */
  roomInView: () => string | null;
}): ShellPlugin {
  let events: PluginEvents | null = null;
  let tokenListener: Notifications.EventSubscription | null = null;
  /** The device's token, and the Expo one it was last given. */
  let sent: { device: string; expo: string } | null = null;
  /** Zam wants a token (it registered, and hasn't unregistered since). */
  let wanted = false;
  let failures = 0;
  /** The device's token, as last reported. */
  let device: string | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  /** One token is asked for at a time. */
  let work: Promise<void> = Promise.resolve();

  // Shown while the app is open too, as Capacitor's presentationOptions (Zam's
  // capacitor.config.ts: badge, sound, alert) ask: the WebView has no Notification API, so
  // nothing else alerts. But not for the conversation that's on screen: the message itself is.
  Notifications.setNotificationHandler({
    handleNotification: async ({ request }) => {
      const room = options.roomInView();
      const alert = room === null || request.content.data?.room_id !== room;
      return {
        shouldShowBanner: alert,
        shouldShowList: alert,
        shouldPlaySound: alert,
        shouldSetBadge: true,
      };
    },
  });

  async function sendToken(devicePushToken: Notifications.DevicePushToken): Promise<void> {
    const projectId = easProjectId();
    if (projectId === undefined) throw new Error("The app config has no EAS project id");
    const reported = String(devicePushToken.data);
    device = reported;
    if (sent?.device !== reported) {
      const token = await Notifications.getExpoPushTokenAsync({
        projectId,
        devicePushToken,
        // A simulator's APNs token is a sandbox one.
        ...(Platform.OS === "ios" && !Device.isDevice ? { development: true } : {}),
      });
      sent = { device: reported, expo: token.data };
    }
    // (Zam may have unregistered while this was on its way.)
    if (wanted) events?.emit("registration", { value: sent.expo }, { retain: true });
  }

  /** Gets a token and hands it to Zam; keeps trying for as long as Zam wants one. */
  function register(devicePushToken?: Notifications.DevicePushToken): void {
    work = work.then(async () => {
      if (!wanted) return;
      // The token that getDevicePushTokenAsync answers with is reported to the listener as
      // well: that isn't a new one, and its retry (if it failed) is already waiting.
      if (devicePushToken !== undefined && String(devicePushToken.data) === device) return;
      clearTimeout(retry);
      try {
        await sendToken(devicePushToken ?? (await Notifications.getDevicePushTokenAsync()));
        failures = 0;
      } catch (error) {
        console.warn("[zami-shell] push registration failed", error);
        // (Zam is told once, not at each try.)
        if (failures === 0) {
          events?.emit(
            "registrationError",
            { error: error instanceof Error ? error.message : String(error) },
            { retain: true },
          );
        }
        const wait = RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];
        failures++;
        clearTimeout(retry);
        if (wanted) retry = setTimeout(() => register(), wait);
      }
    });
  }

  function stopRegistering(): void {
    clearTimeout(retry);
    tokenListener?.remove();
    tokenListener = null;
  }

  return {
    name: "PushNotifications",
    methods: {
      checkPermissions: async () => permission(await Notifications.getPermissionsAsync()),
      requestPermissions: async () =>
        permission(
          await Notifications.requestPermissionsAsync({
            ios: { allowAlert: true, allowBadge: true, allowSound: true },
          }),
        ),
      // Resolves at once, as Capacitor's does: the token comes as `registration`.
      register: () => {
        wanted = true;
        failures = 0;
        // The system can replace the device's token at any time.
        tokenListener ??= Notifications.addPushTokenListener((devicePushToken) => {
          register(devicePushToken);
        });
        register();
      },
      unregister: async () => {
        wanted = false;
        sent = null;
        device = null;
        stopRegistering();
        await Notifications.unregisterForNotificationsAsync();
      },
      getDeliveredNotifications: async () => ({
        notifications: (await Notifications.getPresentedNotificationsAsync()).map(describe),
      }),
      removeDeliveredNotifications: async ({ notifications }) => {
        if (!Array.isArray(notifications)) throw new PluginError("Must provide notifications");
        const ids = new Set(
          notifications
            .map((notification) => (notification as { id?: unknown }).id)
            .filter((id): id is string | number => typeof id === "string" || typeof id === "number")
            .map(String),
        );
        for (const identifier of ids) {
          await Notifications.dismissNotificationAsync(identifier);
        }
      },
      removeAllDeliveredNotifications: async () => {
        await Notifications.dismissAllNotificationsAsync();
      },
      // Android's notification channels.
      createChannel: async (channel) => {
        if (Platform.OS !== "android") return;
        if (typeof channel.id !== "string") throw new PluginError("Must provide a channel id");
        await Notifications.setNotificationChannelAsync(channel.id, {
          name: typeof channel.name === "string" ? channel.name : channel.id,
          importance:
            typeof channel.importance === "number"
              ? (channel.importance as Notifications.AndroidImportance)
              : Notifications.AndroidImportance.HIGH,
          ...(typeof channel.description === "string" ? { description: channel.description } : {}),
        });
      },
      deleteChannel: async ({ id }) => {
        if (Platform.OS === "android" && typeof id === "string") {
          await Notifications.deleteNotificationChannelAsync(id);
        }
      },
      listChannels: async () => ({
        channels:
          Platform.OS === "android"
            ? (await Notifications.getNotificationChannelsAsync()).map((channel) => ({
                id: channel.id,
                name: channel.name ?? channel.id,
                importance: channel.importance,
              }))
            : [],
      }),
    },
    start(pluginEvents) {
      events = pluginEvents;
      const received = Notifications.addNotificationReceivedListener((notification) => {
        pluginEvents.emit("pushNotificationReceived", describe(notification));
      });
      const tapped = (response: Notifications.NotificationResponse) => {
        pluginEvents.emit(
          "pushNotificationActionPerformed",
          {
            actionId:
              response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER
                ? "tap"
                : response.actionIdentifier,
            notification: describe(response.notification),
            inputValue: response.userText,
          },
          // A tap that launched the app comes before Zam's listener does.
          { retain: true },
        );
      };
      const responses = Notifications.addNotificationResponseReceivedListener(tapped);
      const launch = Notifications.getLastNotificationResponse();
      if (launch) {
        tapped(launch);
        Notifications.clearLastNotificationResponse();
      }
      return () => {
        received.remove();
        responses.remove();
        stopRegistering();
        events = null;
      };
    },
  };
}
