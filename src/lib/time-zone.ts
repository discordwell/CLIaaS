/** The name of a time zone as this program knows it, or null. */
export function timeZoneOf(name: unknown): string | null {
  if (typeof name !== 'string' || !name) return null;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}
