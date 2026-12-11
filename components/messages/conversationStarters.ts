// Conversation starters: the thread's "Break the ice" chips and the opener
// the Referrals tab's Up next card puts in the composer for a new match.
// One source, so the card and the thread never suggest different openers.

export interface StarterContext {
  jobContext?: { jobTitle?: string | null; company?: string | null } | null;
  company?: string | null;
  skills?: string[] | null;
}

export function getConversationStarters(
  conversation: StarterContext | null | undefined,
  userType: "applicant" | "sponsor",
): string[] {
  const jobTitle = conversation?.jobContext?.jobTitle || undefined;
  const company =
    conversation?.jobContext?.company || conversation?.company || undefined;
  const skill =
    Array.isArray(conversation?.skills) && conversation.skills.length > 0
      ? conversation.skills[0]
      : undefined;

  if (userType === "applicant") {
    return [
      company
        ? `What's the team culture like at ${company}?`
        : "What's the team culture like there?",
      jobTitle
        ? `What's the interview process like for the ${jobTitle} role?`
        : "What's the interview process like?",
      company
        ? `What made you want to work at ${company}?`
        : "What made you want to work there?",
    ];
  }

  return [
    jobTitle
      ? `What interests you about the ${jobTitle} role?`
      : "What are you looking for in your next role?",
    skill
      ? `I noticed you know ${skill}. How have you used that day to day?`
      : "Tell me a bit about your background.",
    "What's most important to you in your next role?",
  ];
}

/** The opener the Up next card suggests: a greeting plus the first starter. */
export function suggestedOpener(
  firstName: string,
  conversation: StarterContext | null | undefined,
  userType: "applicant" | "sponsor",
): string {
  const hi = firstName ? `Hi ${firstName}! ` : "Hi! ";
  return hi + getConversationStarters(conversation, userType)[0];
}
