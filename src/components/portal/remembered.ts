/** The tickets written from this browser, so that nobody has to keep their link. */

export interface Kept { key: string; number: string; subject: string }

const at = (desk: string): string => `tickets:${desk}`;

export function kept(desk: string): Kept[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(at(desk)) ?? "[]");
    return Array.isArray(list) ? (list as Kept[]).filter((t) => t?.key && t.subject) : [];
  } catch {
    return [];
  }
}

export function keep(desk: string, ticket: Kept): void {
  try { localStorage.setItem(at(desk), JSON.stringify([ticket, ...kept(desk).filter((t) => t.key !== ticket.key)].slice(0, 50))); } catch { /* a private window */ }
}

export function forgetAll(desk: string): void {
  try { localStorage.removeItem(at(desk)); } catch { /* a private window */ }
}
