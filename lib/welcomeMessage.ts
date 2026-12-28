// The "we sent you a link" note after sign-up. Shown when the Home intro
// slides close: any earlier it sat over the door film and then over the
// slides, and was gone before it could be read. Held in memory only.

import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";

let pending: string | null = null;

/** What was really sent: the login link only for an email sign-up, the work
 * link only when a work email was given. */
export function welcomeMessage(sent: {
  loginLink: boolean;
  workLink: boolean;
}): string {
  if (sent.loginLink && sent.workLink) {
    return "Welcome. We sent links to verify your login email and your work email. Check your spam folder too.";
  }
  if (sent.loginLink) {
    return "Welcome. We sent a link to verify your email. Check your spam folder too.";
  }
  if (sent.workLink) {
    return "Welcome. We sent a link to verify your work email. Check your spam folder too.";
  }
  return "Welcome. Your account is ready.";
}

export function holdWelcomeMessage(message: string): void {
  pending = message;
}

/** Replace a message that is still waiting; no-op once it was shown. */
export function amendWelcomeMessage(message: string): void {
  if (pending) pending = message;
}

export function clearWelcomeMessage(): void {
  pending = null;
}

export function showWelcomeMessage(): void {
  const message = pending;
  pending = null;
  if (!message || !useAuthStore.getState().isAuthenticated) return;
  useToastStore.getState().showToast(message, "success");
}
