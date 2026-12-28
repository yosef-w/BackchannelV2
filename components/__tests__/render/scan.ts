/**
 * Reads a rendered tree the way a person (or VoiceOver) does, and names
 * anything on it that no one should ever see.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { ReactTestRendererJSON } from "react-test-renderer";

export interface Shown {
  /** "text", or the accessibility prop it came from. */
  from: string;
  value: string;
}

type Node = ReactTestRendererJSON | string | null;

const flat = (node: Node | Node[]): string =>
  node == null ? "" : typeof node === "string" ? node : Array.isArray(node) ? node.map(flat).join("") : flat(node.children as Node[]);

export function collect(tree: Node | Node[]): Shown[] {
  const out: Shown[] = [];
  const visit = (node: Node, insideText: boolean) => {
    if (node == null) return;
    if (typeof node === "string") {
      // React Native throws on this: a string that isn't inside <Text>.
      if (!insideText) out.push({ from: "outside <Text>", value: node });
      return;
    }
    const p = node.props as Record<string, any>;
    if (p.accessibilityElementsHidden && p.importantForAccessibility === "no-hide-descendants" && p.pointerEvents === "none" && !node.children) return;
    for (const key of ["accessibilityLabel", "accessibilityHint", "placeholder", "aria-label"]) {
      if (p[key] !== undefined && p[key] !== null) out.push({ from: key, value: String(p[key]) });
    }
    if (p.accessibilityValue?.text) out.push({ from: "accessibilityValue", value: String(p.accessibilityValue.text) });
    if (node.type === "TextInput" && p.value) out.push({ from: "input value", value: String(p.value) });
    const isText = node.type === "Text";
    if (isText && !insideText) out.push({ from: "text", value: flat(node) });
    (node.children ?? []).forEach((c) => visit(c as Node, insideText || isText));
  };
  (Array.isArray(tree) ? tree : [tree]).forEach((n) => visit(n, false));
  return out;
}

/** VoiceOver reads joined sentences ("…apps.. Edit bio") as one pause. */
const TEXT_ONLY: [string, RegExp][] = [["double punctuation", /(?<!\.)\.\.(?!\.)|!\.|\?\./]];

const RULES: [string, RegExp][] = [
  ["undefined", /\bundefined\b/],
  ["null", /\bnull\b/],
  ["None from the server", /\bNone\b(?! yet)/],
  ["NaN", /\bNaN\b|\bNaT\b/],
  ["Infinity", /\bInfinity\b/],
  ["object", /\[object/],
  ["Invalid Date", /Invalid Date/],
  ["enum code", /\b[A-Z]{2,}_[A-Z_]+\b|\b(FULLTIME|PARTTIME|CONTRACTOR|INTERN)\b/],
  ["encoded array", /\[\s*["'\]A-Z]|["']\s*\]|^\s*["'][^"']+["']\s*$|\{["']|(^|\s)\[|\]($|\s)/],
  ["HTML entity", /&(amp|lt|gt|nbsp|quot|apos|#x?[0-9a-f]+);/i],
  ["HTML tag", /<\/?(p|ul|li|br|div|span|strong|b|em|h\d)\b[^>]*>/i],
  ["zero money", /[$€£]\s?0(?!\.?\d)|\b0k\b/i],
  ["double space", /\S {2,}\S/],
  ["double punctuation", /,\s*,|;\s*;|·\s*·|,\s*\.|(?<!e\.g|i\.e|etc|Inc)\.\s*,|\(\s*\)|…\./],
  ["dangling separator", /^\s*[·,|–—:]\s*|\s*[·,|]\s*$|(?<!work)\s(at|by|of|via)\s*[.!]?$/],
  ["missing word", /\b(at|for|with|by|of|to|from|via)\s+((?!at least)(at|for|with|by|of|from|via)|·|,|\.)(?=\s|$)/],
  ["empty possessive", /(^|\s)['’]s\b/],
  ["plural", /(^|[^\d.,–-])1 (?!is\b|was\b|has\b|wants\b|asked\b|of\b|yes\b|less\b|across\b|business\b|process\b)[a-z]+s\b(?! role| old)/],
  ["singular", /(^|[^\d.,])(0|[2-9]|\d{2,}) (role|person|applicant|sponsor|day|week|month|year|update|message|match|skill|referral|job|connection)\b(?!-)/],
  ["time", /\bin -|-\d+ (day|week|month|hour|min)|-\d+[dhmw]\b|\bNaN/],
  ["currency run into the amount", /\b(EUR|GBP|CAD|AUD)\d/],
];

export function problems(shown: Shown[]): string[] {
  const out = new Set<string>();
  for (const { from, value } of shown) {
    if (from === "outside <Text>") {
      out.add(`outside <Text>: "${value}"`);
      continue;
    }
    if (from !== "text" && !value.trim()) out.add(`empty ${from}`);
    for (const line of value.split("\n"))
      for (const [name, rule] of from === "text" ? [...RULES, ...TEXT_ONLY] : RULES)
        if (rule.test(line)) out.add(`${name} (${from}): "${line.length > 160 ? `${line.slice(0, 160)}…` : line}"`);
  }
  return [...out];
}

export interface Button {
  name: string;
  unnamed: boolean;
  disabled: boolean;
}

/** Every element a tap reaches, with the name a person would call it. */
export function buttons(tree: Node | Node[]): Button[] {
  const out: Button[] = [];
  const visit = (node: Node) => {
    if (node == null || typeof node === "string") return;
    const p = node.props as Record<string, any>;
    if (typeof p.onClick === "function") {
      const name = (p.accessibilityLabel ?? flat(node)).trim();
      out.push({ name, unnamed: !name, disabled: !!p.accessibilityState?.disabled });
    }
    (node.children ?? []).forEach((c) => visit(c as Node));
  };
  (Array.isArray(tree) ? tree : [tree]).forEach(visit);
  return out;
}
