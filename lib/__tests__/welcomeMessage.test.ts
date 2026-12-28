jest.mock("expo-secure-store", () => ({}));
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));

import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import {
  amendWelcomeMessage,
  holdWelcomeMessage,
  showWelcomeMessage,
  welcomeMessage,
} from "../welcomeMessage";

it("only claims the emails that were sent", () => {
  expect(welcomeMessage({ loginLink: true, workLink: false })).not.toMatch(/work/);
  expect(welcomeMessage({ loginLink: true, workLink: true })).toMatch(/login email and your work email/);
  expect(welcomeMessage({ loginLink: false, workLink: false })).not.toMatch(/sent/);
});

it("waits to be shown, once, and never after signing out", () => {
  useAuthStore.setState({ isAuthenticated: true });
  holdWelcomeMessage("both");
  expect(useToastStore.getState().visible).toBe(false);
  amendWelcomeMessage("login only");
  showWelcomeMessage();
  expect(useToastStore.getState().message).toBe("login only");
  useToastStore.getState().hideToast();
  showWelcomeMessage();
  expect(useToastStore.getState().visible).toBe(false);
  holdWelcomeMessage("late");
  useAuthStore.setState({ isAuthenticated: false });
  showWelcomeMessage();
  expect(useToastStore.getState().visible).toBe(false);
});
