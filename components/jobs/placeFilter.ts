/** "remote" is a flag on a listing, not part of its address: "Remote, Austin"
 * becomes remote roles in Austin. */
export function placeFilter(location: string): { location?: string; remote?: boolean } {
  if (!/\bremote\b/i.test(location)) return { location: location.trim() || undefined };
  const place = location
    .replace(/\bremote\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;/()-]+|[\s,;/()-]+$/g, "");
  return { location: place || undefined, remote: true };
}
