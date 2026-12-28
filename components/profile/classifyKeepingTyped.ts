import { classifyResume, updateGeneralProfile } from "@/lib/api";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

/** What the person wrote themselves, as the server names it. */
export interface TypedAnswers {
  first_name?: string;
  last_name?: string;
  bio?: string;
}

/** The name and bio in the profile right now. */
export function typedAnswersNow(): TypedAnswers {
  const { data } = useUserProfileStore.getState();
  return {
    first_name: data.personal?.firstName,
    last_name: data.personal?.lastName,
    bio: data.professional?.summary,
  };
}

/**
 * Reads the uploaded résumé into the profile without losing the name and bio
 * already there: the server replaces both with whatever the résumé says, so
 * the person's own are put straight back. Resolves to the fields the résumé
 * really filled.
 */
export async function classifyKeepingTyped(
  typed: TypedAnswers,
  signal?: AbortSignal,
): Promise<string[]> {
  const result = await classifyResume(signal);
  const overwritten = result.user_fields_updated || [];
  const putBack = Object.fromEntries(
    Object.entries(typed).filter(
      ([field, value]) => !!value?.trim() && overwritten.includes(field),
    ),
  ) as TypedAnswers;
  if (Object.keys(putBack).length) {
    // One more try on a dropped connection. The résumé itself was read, so
    // failing twice doesn't undo that.
    const send = () => updateGeneralProfile(putBack);
    await send().catch(send).catch((error) => {
      console.warn("[Resume] Couldn't put the typed answers back:", error);
    });
  }
  return [...(result.applicant_fields_updated || []), ...overwritten].filter(
    // resume_data is the raw reading behind the others, not a field.
    (field) => field !== "resume_data" && !(field in putBack),
  );
}
