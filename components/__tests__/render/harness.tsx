/**
 * Mounts the signed-in app (the real tab shell and everything in it) against
 * a fake server, and drives it by the names of its buttons.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import "./setup";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render } from "@testing-library/react-native";
import React from "react";
import { Alert, Linking, Share } from "react-native";
import { clearHeldDecision } from "@/components/home/heldDecision";
import { pendingStops } from "@/components/jobs/pendingStops";
import { resetReferralsSnoozes } from "@/components/referrals/ReferralsSections";
import { useBrandMoments } from "@/lib/brandMoments";
import { useAuthStore } from "@/stores/useAuthStore";
import { useJobsStore } from "@/stores/useJobsStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { buttons, collect, problems, type Button, type Shown } from "./scan";
import { createServer, ME, NOW, type DatasetName, type Role } from "./server";

const { __nav: nav } = jest.requireMock("expo-router");

class DeadSocket {
  onopen: any; onclose: any; onmessage: any; onerror: any;
  readyState = 0;
  close() {}
  send() {}
}

export type Tab = "home" | "messages" | "jobs" | "profile";

export interface App {
  ui: ReturnType<typeof render>;
  server: ReturnType<typeof createServer>;
  /** Everything outside the tree a tap can cause, in order. */
  log: string[];
  errors: string[];
  strings: () => Shown[];
  problems: () => string[];
  buttons: () => Button[];
  press: (name: string, nth?: number) => Promise<void>;
  /** Type into the nth text field whose label or placeholder is `name`. */
  type: (name: string, text: string, nth?: number) => Promise<void>;
  settle: (ms?: number) => Promise<void>;
  close: () => void;
}

export async function settle(ms = 1500) {
  for (let i = 0; i < 6; i++) await act(async () => { await jest.advanceTimersByTimeAsync(ms / 6); });
}

let undo: (() => void)[] = [];

/** Who's holding the phone: signed in, signed out, or through Apple/Google
 * but without a role yet. */
export type Who = "member" | "nobody" | "sso";

async function begin(dataset: DatasetName, role: Role, who: Who) {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(NOW));
  await AsyncStorage.clear();
  clearHeldDecision();
  resetReferralsSnoozes();
  pendingStops.clear();
  useBrandMoments.setState({ hired: null } as any);
  const server = createServer(dataset, role);
  const log: string[] = [];
  const errors: string[] = [];
  (globalThis as any).fetch = server.fetchMock;
  (globalThis as any).WebSocket = DeadSocket;
  const spy = <T extends object>(o: T, k: any, fn: any) => {
    const s = jest.spyOn(o, k).mockImplementation(fn);
    undo.push(() => s.mockRestore());
  };
  spy(Alert, "alert", (title: string, msg?: string, btns?: any[]) =>
    log.push(`alert: ${[title, msg].filter(Boolean).join(" / ")} [${(btns ?? []).map((b) => b.text).join(", ")}]`));
  spy(Linking, "openURL", async (url: string) => log.push(`open ${url}`));
  spy(Linking, "canOpenURL", async () => true);
  spy(Share, "share", async (c: any) => { log.push(`share: ${c.message ?? c.url}`); return { action: "dismissedAction" }; });
  spy(console, "warn", () => {});
  spy(console, "log", () => {});
  spy(console, "error", (...a: any[]) => {
    const m = a.map(String).join(" ");
    if (!/not wrapped in act|SafeAreaView has been deprecated/.test(m)) errors.push(m.slice(0, 400));
  });
  useToastStore.setState({ visible: false, message: "", action: null });
  undo.push(useToastStore.subscribe((s: any, prev: any) => {
    if (s.message && s.message !== prev.message) log.push(`toast: ${s.message}`);
  }));
  const authed = role === "sponsor" ? "Sponsor" : "Applicant";
  useJobsStore.getState().reset();
  useAuthStore.setState({ accessToken: "t", refreshToken: "r", isAuthenticated: true, role: authed, roles: [authed] } as any);
  useOnboardingStore.getState().clearProfile();
  await useUserProfileStore.getState().clearData();
  if (who !== "member") {
    const signedIn = who === "sso";
    useAuthStore.setState({ accessToken: signedIn ? "t" : null, refreshToken: signedIn ? "r" : null, isAuthenticated: signedIn, role: null, roles: [] } as any);
    if (signedIn)
      useOnboardingStore.getState().setSsoSession({ provider: "apple", userId: ME, email: "jordan@example.com", givenName: null, familyName: null } as any);
    return { server, log, errors };
  }
  await useUserProfileStore.getState().fetchFromBackend();
  if (useUserProfileStore.getState().userId !== ME) throw new Error("profile did not load");
  return { server, log, errors };
}

/** Render anything against the fake server. */
export async function mount(node: React.ReactElement, dataset: DatasetName, role: Role, who: Who = "member"): Promise<App> {
  const { server, log, errors } = await begin(dataset, role, who);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  const { AppToast } = require("@/components/ui/AppToast");
  const ui = render(
    <QueryClientProvider client={client}>
      {node}
      <AppToast />
    </QueryClientProvider>,
  );
  await settle(3000);
  const strings = () => [
    ...collect(ui.toJSON() as any),
    ...log.map((value) => ({ from: "outside the tree", value: value.replace(/\[[^\]]*\]$/, "") })),
  ];
  const app: App = {
    ui, server, log, errors, strings,
    settle,
    problems: () => problems(strings()),
    buttons: () => buttons(ui.toJSON() as any),
    press: async (name, nth = 0) => {
      const hits = ui.UNSAFE_root.findAll(
        (n: any) => typeof n.type === "string" && typeof n.props.onClick === "function" && nameOf(n) === name,
      );
      if (!hits[nth]) throw new Error(`no button "${name}"`);
      await act(async () => {
        hits[nth].props.onClick({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
      });
      await settle();
    },
    type: async (name, text, nth = 0) => {
      const hits = ui.UNSAFE_root.findAll(
        (n: any) => n.type === "TextInput" && [n.props.accessibilityLabel, n.props.placeholder].includes(name),
      );
      if (!hits[nth]) throw new Error(`no field "${name}"`);
      await act(async () => { hits[nth].props.onChangeText(text); });
      await settle(300);
    },
    close: () => {
      cleanup();
      client.clear();
      undo.forEach((u) => u());
      undo = [];
      jest.clearAllTimers();
      // Mocks remember every call, and through its arguments the whole app.
      jest.clearAllMocks();
    },
  };
  return app;
}

const words = (n: any): string =>
  typeof n === "string" ? n : (n.children ?? []).map(words).join("");
const nameOf = (n: any): string => (n.props.accessibilityLabel ?? words(n)).trim();

async function open(node: React.ReactElement, path: string, params: Record<string, string>, ...rest: [DatasetName, Role, Who?]) {
  nav.setState({ path, params, log: [] });
  const app = await mount(node, ...rest);
  let seen = 0;
  undo.push(nav.subscribe((s: any) => { app.log.push(...s.log.slice(seen)); seen = s.log.length; }));
  return app;
}

/** The signed-in app, on one of its tabs. */
export function openApp(tab: Tab, dataset: DatasetName, role: Role): Promise<App> {
  const Shell = require("@/app/(tabs)/_layout").default;
  return open(<Shell />, `/${tab}`, {}, dataset, role);
}

/** One of the routes outside the tabs, by its file in app/. */
export function openRoute(
  Route: React.ComponentType,
  params: Record<string, string>,
  { dataset = "typical", role = "applicant", who = "nobody" }: { dataset?: DatasetName; role?: Role; who?: Who } = {},
): Promise<App> {
  return open(<Route />, "/route", params, dataset, role, who);
}
