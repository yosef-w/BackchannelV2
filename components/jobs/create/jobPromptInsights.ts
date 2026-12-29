// Serializes Hinge-style job prompt answers into the backend's fixed
// insights object. The API contract for createJobFromUrl expects exactly
// { dayToDay, teamCulture, idealCandidate, insiderInsights } — prompts are a
// pure client-side presentation, so each answer is stored under its
// category's insightKey as "PROMPT — answer", newline-joined when a sponsor
// answers multiple prompts in the same category.

import {
  JOB_PROMPT_CATEGORIES,
  type JobInsightKey,
} from "@/constants/prompts";
import type { PromptAnswer } from "@/components/ui/PromptsIntake";

export type JobInsights = Record<JobInsightKey, string>;

const PROMPT_TO_KEY: Record<string, JobInsightKey> = Object.fromEntries(
  JOB_PROMPT_CATEGORIES.flatMap((cat) =>
    cat.prompts.map((p) => [p, cat.insightKey] as const),
  ),
);

export const EMPTY_JOB_INSIGHTS: JobInsights = {
  dayToDay: "",
  teamCulture: "",
  idealCandidate: "",
  insiderInsights: "",
};

// Listings keep the prompt's exact words, so a prompt that is reworded or
// retired in constants/prompts.ts must stay recognisable here.
const ENTRY_START = new RegExp(
  `(?:^|\\n\\s*)(${Object.keys(PROMPT_TO_KEY)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|")}) — `,
  "g",
);

/**
 * The reverse of promptAnswersToInsights, for display: each answer under
 * its own prompt. Text that didn't come from a prompt gets `fallbackLabel`.
 */
export function insightPassages(
  text: string | null | undefined,
  fallbackLabel: string,
): { label: string; text: string }[] {
  const raw = (text ?? "").trim();
  const starts = [...raw.matchAll(ENTRY_START)];
  const out = [{ label: fallbackLabel, text: raw.slice(0, starts[0]?.index).trim() }];
  starts.forEach((m, i) => {
    out.push({
      label: m[1].replace(/\bRESUME\b/g, "RÉSUMÉ"),
      text: raw.slice(m.index + m[0].length, starts[i + 1]?.index).trim(),
    });
  });
  return out.filter((p) => p.text);
}

export function promptAnswersToInsights(answers: PromptAnswer[]): JobInsights {
  const out: JobInsights = { ...EMPTY_JOB_INSIGHTS };
  for (const { question, answer } of answers) {
    const trimmed = answer.trim();
    if (!trimmed) continue;
    // Unknown prompts (catalog drift) still ship rather than silently drop —
    // insiderInsights is the catch-all field.
    const key = PROMPT_TO_KEY[question] ?? "insiderInsights";
    const entry = `${question} — ${trimmed}`;
    out[key] = out[key] ? `${out[key]}\n\n${entry}` : entry;
  }
  return out;
}
