// aboutLead — splits an applicant's bio into a serif headline (its first
// sentence) and the rest, for the sponsor card's About section. Pure, so
// it's testable, and conservative: when the first sentence isn't a clean
// headline, it returns no lead and the bio renders exactly as before.
//
// A clean headline is a first sentence of LEAD_MIN..LEAD_MAX characters
// that ends in . ! or ? followed by whitespace and a capital (or an opening
// quote/bracket) — so "e.g. this" or "B.S. in CS" don't split mid-thought,
// and a wall-of-text first sentence never becomes a giant serif block. A
// bio that is a single short sentence becomes all lead.

export const LEAD_MIN = 24;
export const LEAD_MAX = 120;

export interface AboutLead {
  lead: string | null;
  rest: string;
}

// Common abbreviations that end in a period but don't end a sentence.
const ABBREVIATIONS = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|Inc|Ltd|Co|Corp|approx|incl)|\b[A-Z])\.$/;

export function splitLead(bio: string | null | undefined): AboutLead {
  const text = (bio || "").replace(/\s+/g, " ").trim();
  if (!text) return { lead: null, rest: "" };

  // Whole bio is one tidy sentence → it's all headline.
  if (text.length >= LEAD_MIN && text.length <= LEAD_MAX && !/[.!?]\s+\S/.test(text)) {
    return { lead: text, rest: "" };
  }

  const boundary = /[.!?](?=\s+["“'(\[]?[A-Z])/g;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text)) !== null) {
    const end = m.index + 1;
    if (end > LEAD_MAX) break;
    const candidate = text.slice(0, end);
    if (ABBREVIATIONS.test(candidate)) continue;
    if (end < LEAD_MIN) return { lead: null, rest: text };
    return { lead: candidate, rest: text.slice(end).trim() };
  }
  return { lead: null, rest: text };
}
