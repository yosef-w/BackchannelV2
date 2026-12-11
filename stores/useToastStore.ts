import { create } from "zustand";

export type ToastVariant = "success" | "error" | "info";

/** An optional button on the toast (e.g. "Undo"). Tapping it runs
 * `onPress` and dismisses the toast. A toast with an action stays up a
 * little longer so there's time to reach it. */
export interface ToastAction {
  label: string;
  onPress: () => void;
}

interface ToastState {
  visible: boolean;
  message: string;
  variant: ToastVariant;
  action: ToastAction | null;
  /** Bumped on every showToast so a repeat of the same message restarts
   * the timer. */
  seq: number;
  showToast: (
    message: string,
    variant?: ToastVariant,
    action?: ToastAction,
  ) => void;
  hideToast: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  visible: false,
  message: "",
  variant: "success",
  action: null,
  seq: 0,
  showToast: (message, variant = "success", action) =>
    set((s) => ({
      visible: true,
      message,
      variant,
      action: action ?? null,
      seq: s.seq + 1,
    })),
  hideToast: () => set({ visible: false, action: null }),
}));
