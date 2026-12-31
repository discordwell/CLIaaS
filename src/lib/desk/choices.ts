import type { Desk } from './desk';

/** What one can choose from when writing a rule or a macro: only what is on this desk. */
export async function choicesOf(desk: Desk): Promise<{ tags: string[]; people: string[]; plans: string[] }> {
  const [rows, people] = await Promise.all([desk.rows(), desk.people()]);
  const sorted = (values: Iterable<string | undefined>) => [...new Set([...values].filter((v): v is string => !!v))].sort((a, b) => a.localeCompare(b));
  return { tags: sorted(rows.flatMap((r) => r.tags)), people: sorted(people.map((p) => p.name)), plans: sorted(rows.map((r) => r.requester.plan)) };
}
