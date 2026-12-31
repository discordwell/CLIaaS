/**
 * Default first-response targets in minutes, per ticket priority. The SLA
 * policies, the reports and the inbox all read them here. Apart from sla.ts,
 * because the browser needs the numbers and must not load the database.
 */
export const DEFAULT_FIRST_RESPONSE_TARGET_MINUTES: Record<string, number> = {
  urgent: 15,
  high: 60,
  normal: 240,
  low: 480,
};
