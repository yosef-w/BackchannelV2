// brandTone — the color a company's role card is lit with (2026-12).
// The applicant's hero is the company's logo on a light card, with a soft
// pastel glow of the company's own hue behind it ("glow behind the logo",
// chosen 2026-12-12 over the earlier deep plates, which read as too dark).
// Until we read a real brand color from the logo, each company gets one of
// a few curated hues, always the same one for the same name. Text on the
// card stays ink on near-white, so every hue is AA by construction.

export interface BrandTone {
  /** The glow's core, right behind the logo. */
  mid: string;
  /** The glow's body. */
  soft: string;
  /** Where the glow fades out, before the card's paper. */
  wash: string;
  /** A deep shade of the hue: the logo's fallback initial. */
  ink: string;
}

export const BRAND_TONES: BrandTone[] = [
  { mid: "#8FA4D6", soft: "#C9D4EE", wash: "#EEF1F8", ink: "#1E2E57" }, // navy
  { mid: "#A592DD", soft: "#D6CCF2", wash: "#F2EFF9", ink: "#3A2C6B" }, // violet
  { mid: "#7DBAA6", soft: "#BFE0D5", wash: "#ECF5F2", ink: "#1C4A40" }, // pine
  { mid: "#D99A80", soft: "#F0CDBF", wash: "#F8EFEB", ink: "#6A3526" }, // clay
  { mid: "#7FB0C9", soft: "#C0DAE7", wash: "#ECF3F7", ink: "#22485C" }, // harbor
  { mid: "#CDAA62", soft: "#EBDCB2", wash: "#F8F3E8", ink: "#5A4317" }, // brass
  { mid: "#A29DB6", soft: "#D6D3E0", wash: "#F1F0F4", ink: "#3E3A50" }, // slate
];

export function brandTone(name: string | null | undefined): BrandTone {
  const key = (name || "").trim().toLowerCase();
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) % 9973;
  return BRAND_TONES[h % BRAND_TONES.length];
}
