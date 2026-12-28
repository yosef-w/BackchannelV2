// Catches the passwords the server refuses (Django's validators: too short,
// all numbers, too common, too close to the name or email) while the
// password field is still on screen. The account is only created later, for
// a sponsor after ten questions. Not the full list of common passwords: the
// server still has the last word.

const MIN_LENGTH = 8;

const COMMON = new Set(
  (
    "password password1 password12 password123 passw0rd p@ssw0rd p@ssword " +
    "qwertyui qwertyuiop qwerty123 qwerty12 qwerty1234 1q2w3e4r 1q2w3e4r5t " +
    "1qaz2wsx zaq12wsx qazwsxedc asdfghjk asdfghjkl abcd1234 abc12345 " +
    "abcdefgh a1b2c3d4 iloveyou iloveyou1 iloveyou2 sunshine sunshine1 " +
    "princess princess1 football football1 baseball baseball1 basketball " +
    "superman superman1 starwars letmein1 letmein123 welcome1 welcome123 " +
    "trustno1 whatever changeme computer internet michelle jennifer " +
    "chocolate butterfly liverpool charlie1 monkey123 dragon123 master123 " +
    "admin123 test1234 q1w2e3r4 samsung1 pokemon1 babygirl"
  ).split(" "),
);

/** Same measure as the server's (difflib's quick_ratio): how many letters
 * the two share, whatever their order. */
function similarity(a: string, b: string): number {
  const counts = new Map<string, number>();
  for (const ch of b) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let shared = 0;
  for (const ch of a) {
    const left = counts.get(ch) ?? 0;
    if (left > 0) {
      shared++;
      counts.set(ch, left - 1);
    }
  }
  return (2 * shared) / (a.length + b.length);
}

/** What's wrong with the password, for the person choosing it; null if it
 * looks fine. */
export function passwordProblem(
  password: string,
  own: { firstName: string; lastName: string; email: string },
): string | null {
  if (password.length < MIN_LENGTH) {
    return `Password must be at least ${MIN_LENGTH} characters.`;
  }
  if (/^\d+$/.test(password)) {
    return "Your password can't be only numbers.";
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) {
    return "That password is too common. Choose one that's harder to guess.";
  }
  for (const value of [own.firstName, own.lastName, own.email]) {
    const whole = value.trim().toLowerCase();
    for (const part of [...whole.split(/\W+/), whole]) {
      // The server skips parts far shorter than the password too.
      if (!part || part.length < 0.35 * password.length) continue;
      if (similarity(lower, part) >= 0.7) {
        return "Your password is too close to your name or email. Choose a different one.";
      }
    }
  }
  return null;
}
