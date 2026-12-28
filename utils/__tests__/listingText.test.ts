import { listingText, listingTitle } from "../listingText";

it("shows a title without its web codes", () => {
  expect(listingTitle("R&amp;D Lead &#8211; Growth ")).toBe("R&D Lead – Growth");
  expect(listingTitle(null)).toBe("");
});

it("cleans a description that carries markup", () => {
  const text = listingText("<p>Build &amp; ship.</p><ul><li>Own it</li></ul>");
  expect(text).toContain("Build & ship.");
  expect(text).toContain("Own it");
  expect(text).not.toMatch(/<|&amp;/);
});

it("leaves plain text exactly as written", () => {
  const plain = "First.\n\n  Second: a < b, R&D, 5 > 3.\n";
  expect(listingText(plain)).toBe(plain);
  expect(listingText(undefined)).toBe("");
});

it("keeps paragraphs when only a code needs changing", () => {
  expect(listingText("One\n\nR&amp;D team\n\nTwo")).toBe("One\n\nR&D team\n\nTwo");
});
