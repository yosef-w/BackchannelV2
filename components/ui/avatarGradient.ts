// avatarGradient — the "no photo" look for people (2026-12): eight muted
// two-tone gradients with white serif initials, picked from the person's
// name so the same person always gets the same pair. Companies keep the
// white logo tile (CompanyLogo); this is for people only.

/** [from, to] at 135°. Muted, mid-dark tones so white initials pass contrast. */
export const AVATAR_GRADIENTS: readonly (readonly [string, string])[] = [
  ["#4F6B5E", "#A7C4B5"],
  ["#5B4E66", "#D7A9A0"],
  ["#5A584F", "#C9A227"],
  ["#3E4C66", "#9FB3D1"],
  ["#6B4A3A", "#D9B08C"],
  ["#2F4F4F", "#8FBCBB"],
  ["#4A3F5C", "#B7A6D6"],
  ["#5C4033", "#C7A27C"],
];

/** Stable pick for a name — same name, same gradient, on every device. */
export function avatarGradient(name?: string | null): readonly [string, string] {
  const key = (name || "").trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}

/** Up to two initials: first and last word ("Priya Raghunathan" → "PR"). */
export function personInitials(name?: string | null): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0].charAt(0);
  const last = parts.length > 1 ? parts[parts.length - 1].charAt(0) : "";
  return (first + last).toUpperCase();
}
