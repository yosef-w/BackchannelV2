/**
 * Everything the render probes stub. Only the platform is faked (native
 * modules, the router, the network); every component, store, query and
 * transform is the app's own.
 *
 * Import this file FIRST: the mocks must be registered before the app loads.
 */

// Mounting the whole app is slow the first time, while Babel's cache is cold.
jest.setTimeout(120_000);

/* eslint-disable @typescript-eslint/no-explicit-any */

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/lib/analytics/mixpanel", () =>
  new Proxy({ __esModule: true }, {
    get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : () => {}),
  }),
);
jest.mock("@/lib/sentry", () => ({
  Sentry: { captureException: jest.fn(), captureMessage: jest.fn(), setUser: jest.fn(), addBreadcrumb: jest.fn() },
  captureApiServerError: jest.fn(),
  logBreadcrumb: jest.fn(),
}));
jest.mock("expo-blur", () => ({ BlurView: jest.requireActual("react-native").View }));
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  notificationAsync: jest.fn(async () => {}),
  selectionAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: {},
  NotificationFeedbackType: {},
}));
jest.mock("expo-image", () => {
  const { View } = jest.requireActual("react-native");
  return { Image: Object.assign((p: any) => <View {...p} />, { prefetch: jest.fn(async () => true) }) };
});
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: () => {} })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: () => {} })),
  useLastNotificationResponse: () => null,
  clearLastNotificationResponseAsync: jest.fn(async () => {}),
  getPermissionsAsync: jest.fn(async () => ({ status: "undetermined", granted: false, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ status: "denied", granted: false, canAskAgain: false })),
  getDevicePushTokenAsync: jest.fn(async () => ({ data: "tok", type: "ios" })),
  scheduleNotificationAsync: jest.fn(async () => "id"),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  setBadgeCountAsync: jest.fn(async () => true),
  SchedulableTriggerInputTypes: {},
}));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ status: "granted", granted: true })),
  requestCameraPermissionsAsync: jest.fn(async () => ({ status: "granted", granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  MediaTypeOptions: {},
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: jest.fn(async () => ({ canceled: true, assets: null })),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("expo-store-review", () => ({
  isAvailableAsync: jest.fn(async () => false),
  requestReview: jest.fn(async () => {}),
  hasAction: jest.fn(async () => false),
}));
jest.mock("react-native-webview", () => {
  const { View } = jest.requireActual("react-native");
  return { WebView: (p: any) => <View {...p} />, default: View };
});
jest.mock("react-native-purchases", () => ({
  __esModule: true,
  default: new Proxy({}, { get: () => jest.fn(async () => ({})) }),
  LOG_LEVEL: {},
  PACKAGE_TYPE: {},
}));
jest.mock("react-native-purchases-ui", () => ({ __esModule: true, default: {} }));
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: { addEventListener: () => () => {}, fetch: async () => ({ isConnected: true }) },
  addEventListener: () => () => {},
  useNetInfo: () => ({ isConnected: true, isInternetReachable: true }),
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return {
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    SafeAreaView: View,
    SafeAreaProvider: View,
  };
});
// The drag gesture needs native code. The content, its close handle and its
// accessible escape stay.
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { ScrollView, View } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ children, onDismiss }: any) => (
      <View testID="sheet" onAccessibilityEscape={onDismiss}>{children}</View>
    ),
    SheetScrollView: ScrollView,
  };
});
jest.mock("react-native-gesture-handler", () => ({
  ...jest.requireActual("react-native-gesture-handler"),
  GestureHandlerRootView: jest.requireActual("react-native").View,
}));
jest.mock("react-native-gesture-handler/ReanimatedSwipeable", () => {
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: ({ children, renderRightActions }: any) => (
      <View>
        {children}
        {renderRightActions?.({ value: 0 }, { value: 0 }, { close: () => {} })}
      </View>
    ),
  };
});
// A router with one job: which tab is showing, and what was asked of it.
jest.mock("expo-router", () => {
  const ReactLib = jest.requireActual("react");
  const { create } = jest.requireActual("zustand");
  const nav = create(() => ({ path: "/home", params: {} as Record<string, string>, log: [] as string[] }));
  const go = (kind: string) => (to: any) => {
    const href = typeof to === "string" ? to : to.pathname;
    nav.setState((s: any) => ({
      path: href.startsWith("/(tabs)/") ? href.replace("/(tabs)", "") : s.path,
      log: [...s.log, `${kind} ${href}`],
    }));
  };
  const router = {
    navigate: go("navigate"),
    push: go("push"),
    replace: go("replace"),
    back: () => go("back")("back"),
    canGoBack: () => true,
    canDismiss: () => false,
    dismissAll: () => {},
    dismissTo: go("dismissTo"),
    setParams: () => {},
  };
  const Tabs: any = ({ tabBar, children }: any) => {
    const name = nav((s: any) => s.path).slice(1);
    const names: string[] = ReactLib.Children.toArray(children).map((c: any) => c.props.name);
    const load: Record<string, () => any> = {
      home: () => require("@/app/(tabs)/home").default,
      jobs: () => require("@/app/(tabs)/jobs").default,
      matches: () => require("@/app/(tabs)/matches").default,
      messages: () => require("@/app/(tabs)/messages").default,
      profile: () => require("@/app/(tabs)/profile").default,
    };
    const Screen = load[name]();
    return (
      <>
        <Screen key={name} />
        {tabBar({
          state: { index: names.indexOf(name), routes: names.map((n) => ({ name: n, key: n })) },
          navigation: { emit: () => ({ defaultPrevented: false }), navigate: (n: string) => router.navigate(`/(tabs)/${n}`) },
          descriptors: {},
        })}
      </>
    );
  };
// eslint-disable-next-line react/display-name
  Tabs.Screen = () => null;
  return {
    __nav: nav,
    router,
    useRouter: () => router,
    usePathname: () => nav((s: any) => s.path),
    useLocalSearchParams: () => nav((s: any) => s.params),
    useGlobalSearchParams: () => nav((s: any) => s.params),
    useFocusEffect: (fn: () => void) => ReactLib.useEffect(fn, [fn]),
    Redirect: ({ href }: any) => {
      ReactLib.useEffect(() => router.replace(href), [href]);
      return null;
    },
    Stack: Object.assign(({ children }: any) => children ?? null, { Screen: () => null }),
    Tabs,
  };
});
jest.mock("expo-router/react-navigation", () => ({
  useIsFocused: () => true,
  NavigationContext: jest.requireActual("react").createContext(undefined),
}));
export {};
