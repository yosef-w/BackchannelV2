import { createHash } from "crypto";
import { encodeQr, qrPath, utf8Bytes } from "../qr";

// The two matrices below were decoded with Apple's Vision barcode reader
// (VNDetectBarcodesRequest) on 2026-12-17 and read back exactly; these
// hashes lock that output so a refactor can't silently break scanning.
const VERIFIED: [string, number, string][] = [
  ["https://backchannel.it.com/r/yosef?s=qr", 3, "3e50a7db56325061e945a9186aee1c34d0727875"],
  [
    "https://backchannel.it.com/r/abcdefghijklmnopqrstuvwxyz-1234?s=qr",
    5,
    "936f1df0f7b3bdc7aadb4709f958e388870be4b6",
  ],
];

function hash(modules: boolean[][]): string {
  const bits = modules.map((r) => r.map((c) => (c ? 1 : 0)).join("")).join("\n");
  return createHash("sha1").update(bits).digest("hex");
}

/** Reads the 15 format bits around the top-left finder and checks the BCH code. */
function formatBitsValid(m: boolean[][]): boolean {
  const bit = (x: number, y: number) => (m[y][x] ? 1 : 0);
  let bits = 0;
  const seq: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  seq.forEach(([x, y], i) => {
    bits |= bit(x, y) << i;
  });
  bits ^= 0x5412;
  const data = bits >>> 10;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  return ((data << 10) | (rem & 0x3ff)) === bits;
}

describe("encodeQr", () => {
  it.each(VERIFIED)("matches the scanner-verified matrix for %s", (text, version, sha) => {
    const qr = encodeQr(text);
    expect(qr.version).toBe(version);
    expect(qr.size).toBe(version * 4 + 17);
    expect(hash(qr.modules)).toBe(sha);
  });

  it("draws the three finder patterns and the timing lines", () => {
    const { modules: m, size } = encodeQr("https://backchannel.it.com/r/maya-c?s=qr");
    for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
      // Outer ring dark, next ring light, 3×3 core dark.
      expect(m[oy][ox]).toBe(true);
      expect(m[oy + 1][ox + 1]).toBe(false);
      expect(m[oy + 3][ox + 3]).toBe(true);
    }
    for (let i = 8; i < size - 8; i++) {
      expect(m[6][i]).toBe(i % 2 === 0);
      expect(m[i][6]).toBe(i % 2 === 0);
    }
    expect(m[size - 8][8]).toBe(true); // the always-dark module
    expect(formatBitsValid(m)).toBe(true);
  });

  it("grows the version with the text and handles any length a handle allows", () => {
    const short = encodeQr("hi");
    const long = encodeQr(`https://backchannel.it.com/r/${"a".repeat(30)}?s=qr`);
    expect(short.version).toBe(1);
    expect(long.version).toBeGreaterThan(short.version);
    expect(long.version).toBeLessThanOrEqual(5);
  });

  it("throws on text too long for any QR version", () => {
    expect(() => encodeQr("x".repeat(3000))).toThrow(RangeError);
  });

  it("encodes non-ASCII as UTF-8", () => {
    expect(utf8Bytes("é✓")).toEqual([0xc3, 0xa9, 0xe2, 0x9c, 0x93]);
  });
});

describe("qrPath", () => {
  it("merges horizontal runs and offsets by the quiet zone", () => {
    const qr = { size: 3, version: 1, modules: [[true, true, false], [false, false, false], [false, true, false]] };
    expect(qrPath(qr, 4)).toBe("M4 4h2v1h-2zM5 6h1v1h-1z");
  });
});
