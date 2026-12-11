// brandTone — the deep color a company's role card is lit on (2026-12).
// The applicant's hero is the company's logo on its own dark plate, the way
// the sponsor's hero is a person's photo. Until we read a real brand color
// from the logo, each company gets one of a few curated deep tones, always
// the same one for the same name. Every tone keeps white text above AA.

export interface BrandTone {
  /** The plate's edge (and the text's ground). */
  deep: string;
  /** The light behind the logo. */
  glow: string;
}

export const BRAND_TONES: BrandTone[] = [
  { deep: "#0F1A30", glow: "#2B4170" }, // navy
  { deep: "#1B1530", glow: "#4B3B80" }, // violet
  { deep: "#0E2622", glow: "#2F6B5F" }, // pine
  { deep: "#2A1714", glow: "#7A4433" }, // clay
  { deep: "#13222E", glow: "#356179" }, // harbor
  { deep: "#221A10", glow: "#6E5527" }, // brass
  { deep: "#1E1A24", glow: "#55506B" }, // slate
];

export function brandTone(name: string | null | undefined): BrandTone {
  const key = (name || "").trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return BRAND_TONES[h % BRAND_TONES.length];
}
