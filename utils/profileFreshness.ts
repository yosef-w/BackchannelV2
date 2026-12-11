// Remembers when a person last confirmed their profile is still true, per
// account, so the Profile tab's freshness check (profileSteps.ts) asks at
// most every FRESHNESS_DAYS. Best-effort: a failed read just means no nudge.

import AsyncStorage from "@react-native-async-storage/async-storage";

const key = (userId: string) => `profile:confirmedAt:${userId}`;

export async function getProfileConfirmedAt(
  userId: string | null | undefined,
): Promise<number | null> {
  if (!userId) return null;
  try {
    const raw = await AsyncStorage.getItem(key(userId));
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function setProfileConfirmedAt(
  userId: string | null | undefined,
  at: number = Date.now(),
): Promise<void> {
  if (!userId) return;
  try {
    await AsyncStorage.setItem(key(userId), String(at));
  } catch {
    // Best-effort.
  }
}
