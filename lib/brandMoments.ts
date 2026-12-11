// App-wide brand moments that outlive the screen that triggered them
// (see docs/BRAND_MOMENTS.md). Hosts live in app/_layout.tsx.

import { create } from "zustand";

export interface HiredInfo {
  role: string | null;
  company: string | null;
  sponsorFirstName: string | null;
}

interface BrandMomentsState {
  /** "You're hired." — set after an applicant checks in as Hired. */
  hired: HiredInfo | null;
  showHired: (info: HiredInfo) => void;
  dismissHired: () => void;
  /**
   * The door passage into Home after sign-up finishes. Set right before
   * the onboarding screen replaces itself with the dashboard; the overlay
   * clears itself.
   */
  passage: boolean;
  startPassage: () => void;
  endPassage: () => void;
}

export const useBrandMoments = create<BrandMomentsState>((set) => ({
  hired: null,
  showHired: (hired) => set({ hired }),
  dismissHired: () => set({ hired: null }),
  passage: false,
  startPassage: () => set({ passage: true }),
  endPassage: () => set({ passage: false }),
}));

/** iOS can't present a modal while another is still dismissing. */
export const AFTER_SHEET_MS = 450;
