// The app: Zam's web app in one WebView, inside the safe area, with Capacitor's native side
// (create-shell.ts, bridge.ts) behind it. Zam's code runs unmodified; what makes it a native
// app is here and in the plugins.
//
// Each part of the screen draws itself from the state it needs, and the web view from none
// of it: what the page says, the keyboard and the theme never redraw it.
import * as Application from "expo-application";
import { StatusBar } from "expo-status-bar";
import { memo, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";
import {
  AppState,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type KeyboardEvent,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView, type WebViewProps } from "react-native-webview";
import { isLight } from "#color";
import { createShell, type Shell, type WebAppSource } from "#create-shell";
import { androidKeyboardOverlap, iosKeyboardOverlap, type KeyboardFrame } from "#keyboard";
import { originOf } from "#origin";
import { useStore } from "#store";

/**
 * No links made of phone numbers and addresses (Zam makes its own). An array, as Android
 * hands a string straight to a native prop that wants one; one array, as a new one each
 * render warns that the prop changed.
 */
const NO_DATA_DETECTORS: ["none"] = ["none"];
const ANY_ORIGIN = ["*"];

/**
 * Whether Safari's Web Inspector (iOS) or Chrome's DevTools (Android) can attach to the page:
 * in development, and in the staging app ("(S) Zami"), so a launch or a stall on a real
 * account can be profiled from TestFlight builds. Not in the production app.
 */
const INSPECTABLE = __DEV__ || (Application.applicationId?.endsWith(".staging") ?? false);

/** How much of the window's bottom the keyboard covers, as it changes. */
function useKeyboardOverlap(bottomInset: number): number {
  const [frame, setFrame] = useState<KeyboardFrame | null>(null);
  const { height } = useWindowDimensions();
  useEffect(() => {
    const show = (event: KeyboardEvent) => setFrame(event.endCoordinates);
    const hide = () => setFrame(null);
    const [shown, hidden] =
      Platform.OS === "ios"
        ? (["keyboardWillChangeFrame", "keyboardWillHide"] as const)
        : (["keyboardDidShow", "keyboardDidHide"] as const);
    const subscriptions = [Keyboard.addListener(shown, show), Keyboard.addListener(hidden, hide)];
    return () => {
      for (const subscription of subscriptions) subscription.remove();
    };
  }, []);
  const overlap = Platform.OS === "ios" ? iosKeyboardOverlap : androidKeyboardOverlap;
  return overlap(frame, { height, bottomInset });
}

function openOutside(url: string): void {
  void Linking.openURL(url).catch(() => {});
}

/** What the web view tells the shell. The same functions for as long as it's there. */
function webViewHandlers(shell: Shell, source: WebAppSource) {
  return {
    onMessage: ({ nativeEvent }) => shell.receive(nativeEvent.data, nativeEvent.url ?? ""),
    onLoadEnd: () => shell.lifecycle.loaded(),
    // (Of the page itself: what it loads fails on its own.)
    onError: (event) => {
      const { url, description } = event.nativeEvent;
      console.warn("[zami-shell] the web app didn't load", url, description);
      // The shell says so itself.
      event.preventDefault();
      shell.webViewFailed(description);
    },
    onHttpError: ({ nativeEvent: { url, statusCode } }) => {
      console.warn("[zami-shell] HTTP error", url, statusCode);
    },
    onNavigationStateChange: (state) => shell.setCanGoBack(state.canGoBack),
    // The app's own pages and what they embed load here; any other page opens in its app.
    onShouldStartLoadWithRequest: ({ url, isTopFrame }) => {
      if (!isTopFrame || /^(?:about|data|blob):/.test(url)) return true;
      if (originOf(url) === source.origin) return true;
      openOutside(url);
      return false;
    },
    onOpenWindow: ({ nativeEvent }) => openOutside(nativeEvent.targetUrl),
    // The web content process can be killed, mostly in the background.
    onContentProcessDidTerminate: () => shell.webViewGone(),
    onRenderProcessGone: () => shell.webViewGone(),
  } satisfies WebViewProps;
}

/** Zam's web app. Drawn once for each web view there is. */
const WebApp = memo(function WebApp({ shell, source }: { shell: Shell; source: WebAppSource }) {
  const handlers = useMemo(() => webViewHandlers(shell, source), [shell, source]);
  // WebView's props are `WebViewProps & P`, and P defaults to undefined (so: never).
  return (
    <WebView<object>
      ref={shell.attach}
      source={{ uri: source.url }}
      style={styles.web}
      containerStyle={styles.web}
      originWhitelist={ANY_ORIGIN}
      {...(source.injected === null
        ? {}
        : { injectedJavaScriptBeforeContentLoaded: source.injected })}
      {...handlers}
      setSupportMultipleWindows
      javaScriptCanOpenWindowsAutomatically
      // Zam scrolls its own panes; the page itself never moves.
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      contentInsetAdjustmentBehavior="never"
      automaticallyAdjustContentInsets={false}
      allowsBackForwardNavigationGestures={false}
      allowsLinkPreview={false}
      pullToRefreshEnabled={false}
      hideKeyboardAccessoryView
      keyboardDisplayRequiresUserAction={false}
      dataDetectorTypes={NO_DATA_DETECTORS}
      textZoom={100}
      // Calls, voice messages and media.
      allowsInlineMediaPlayback
      allowsPictureInPictureMediaPlayback
      allowsAirPlayForMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="prompt"
      allowsProtectedMedia
      geolocationEnabled
      webviewDebuggingEnabled={INSPECTABLE}
      applicationNameForUserAgent="Zami"
    />
  );
});

/** The web view there is now, and what stands in for it while there's none to see. */
function WebAppView({ shell, source }: { shell: Shell; source: WebAppSource }) {
  const { instance, failure } = useStore(shell.lifecycle.state);
  if (failure !== null) {
    return (
      <Notice shell={shell} title="Zami couldn't open" detail={failure}>
        <Pressable
          accessibilityRole="button"
          onPress={() => shell.lifecycle.retry()}
          style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </Notice>
    );
  }
  return instance === null ? null : <WebApp key={instance} shell={shell} source={source} />;
}

/** What the shell says itself, where the web app would be. */
function Notice(props: { shell: Shell; title: string; detail: string; children?: ReactNode }) {
  const color = isLight(useStore(props.shell.theme)) ? "#1f2023" : "#f2f3f5";
  return (
    <View style={styles.notice}>
      <Text accessibilityRole="header" style={[styles.title, { color }]}>
        {props.title}
      </Text>
      <Text style={[styles.detail, { color }]}>{props.detail}</Text>
      {props.children}
    </View>
  );
}

/** The page's panels, continued below the web view: the page is laid out in the safe area. */
function BottomInset({ shell, height }: { shell: Shell; height: number }) {
  const surfaces = useStore(shell.surfaces);
  const { left, right } = useSafeAreaInsets();
  if (surfaces.length === 0 || height === 0) return null;
  return (
    <View pointerEvents="none" style={[styles.bottomInset, { left, right, height }]}>
      {surfaces.map((surface) => (
        <View
          key={surface.id}
          style={[
            styles.bottomInsetSurface,
            {
              width: surface.width,
              backgroundColor: surface.color,
              opacity: surface.opacity,
              zIndex: surface.kind === "drawer" ? 0 : surface.id,
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Over the web view until it has something to show. */
function Cover({ shell }: { shell: Shell }) {
  const { covered } = useStore(shell.lifecycle.state);
  const theme = useStore(shell.theme);
  return covered ? <View style={[StyleSheet.absoluteFill, { backgroundColor: theme }]} /> : null;
}

export function ZamiShell() {
  const [shell] = useState(createShell);
  const theme = useStore(shell.theme);
  const { top, bottom, left, right } = useSafeAreaInsets();
  const keyboard = useKeyboardOverlap(bottom);
  const { source } = shell;

  useEffect(() => shell.start(), [shell]);
  useEffect(() => {
    // ("inactive" is still in front of the user: under the control center, a system dialog.)
    const update = (state: string | null | undefined) =>
      shell.lifecycle.setActive(state !== "background");
    update(AppState.currentState);
    const subscription = AppState.addEventListener("change", update);
    return () => subscription.remove();
  }, [shell]);
  useLayoutEffect(() => {
    shell.setWindow({ top, keyboard: keyboard > 0 });
  }, [shell, top, keyboard]);

  // The web view sits in the safe area (Zam's layout doesn't pad for a notch), and its
  // bottom edge follows the keyboard, so Zam's layout shrinks instead of scrolling away.
  const margins = {
    marginTop: top,
    marginBottom: Math.max(bottom, keyboard),
    marginLeft: left,
    marginRight: right,
  };
  return (
    <View style={[styles.fill, { backgroundColor: theme }]}>
      <StatusBar style={isLight(theme) ? "dark" : "light"} />
      <View style={[styles.fill, margins]}>
        {source === null ? (
          <Notice
            shell={shell}
            title="There's no web app in this build"
            detail="Build it with `vpx _web build` and rebuild the app."
          />
        ) : (
          <WebAppView shell={shell} source={source} />
        )}
      </View>
      <BottomInset shell={shell} height={keyboard > bottom ? 0 : bottom} />
      {source === null ? null : <Cover shell={shell} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  web: { flex: 1, backgroundColor: "transparent" },
  bottomInset: { position: "absolute", bottom: 0, overflow: "hidden" },
  bottomInsetSurface: { position: "absolute", top: 0, bottom: 0, left: 0 },
  notice: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
  title: { fontSize: 20, fontWeight: "600", textAlign: "center" },
  detail: { fontSize: 16, lineHeight: 22, textAlign: "center" },
  button: {
    minHeight: 44,
    marginTop: 8,
    paddingHorizontal: 24,
    borderRadius: 22,
    justifyContent: "center",
    backgroundColor: "#5355b6",
  },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: "#ffffff", fontSize: 16, fontWeight: "600" },
});
