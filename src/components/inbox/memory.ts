/** What this browser remembers of a desk: unsent text, what was read, and how the screen was left. */

export type TextKind = 'reply' | 'note' | 'edit';
interface Unsent { text: string; /** The customer's last message when the writing began. */ since: string; /** The page was closed while it went out: look whether it arrived. */ leaving?: true }

export class Memory {
  private readonly prefix: string;
  private texts = new Map<string, Unsent>();
  private since: string;
  private seen: Record<string, string>;

  constructor(desk: string) {
    this.prefix = `cliaas:inbox:${desk}:`;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)!;
        if (key.startsWith(`${this.prefix}text:`)) this.texts.set(key.slice(this.prefix.length + 5), JSON.parse(localStorage.getItem(key)!) as Unsent);
      }
    } catch { /* storage is off: nothing is remembered */ }
    this.since = this.read<string>('since') ?? new Date().toISOString();
    this.seen = this.read<Record<string, string>>('seen') ?? {};
    this.write('since', this.since);
  }

  private read<T>(key: string): T | null {
    try { return JSON.parse(localStorage.getItem(this.prefix + key) ?? 'null') as T | null; } catch { return null; }
  }

  private write(key: string, value: unknown): void {
    try {
      if (value === null) localStorage.removeItem(this.prefix + key);
      else localStorage.setItem(this.prefix + key, JSON.stringify(value));
    } catch { /* full or off */ }
  }

  text(ticketId: string, kind: TextKind): string {
    return this.texts.get(`${ticketId}:${kind}`)?.text ?? '';
  }

  begunAt(ticketId: string, kind: TextKind): string | undefined {
    return this.texts.get(`${ticketId}:${kind}`)?.since;
  }

  /** Returns true when a ticket begins or stops to have unsent text. */
  keep(ticketId: string, kind: TextKind, text: string, lastAt = ''): boolean {
    const key = `${ticketId}:${kind}`;
    const before = this.texts.get(key);
    const now = text.trim() ? { text, since: before?.since ?? lastAt } : null;
    if (now) this.texts.set(key, now);
    else this.texts.delete(key);
    this.write(`text:${key}`, now);
    return !before !== !now;
  }

  unsent(ticketId: string): 'reply' | 'note' | null {
    return this.texts.has(`${ticketId}:reply`) ? 'reply' : this.texts.has(`${ticketId}:note`) ? 'note' : null;
  }

  leaving(ticketId: string, kind: TextKind): void {
    const known = this.texts.get(`${ticketId}:${kind}`);
    if (known) this.write(`text:${ticketId}:${kind}`, { ...known, leaving: true });
  }

  left(): Array<{ ticketId: string; kind: TextKind; text: string }> {
    return [...this.texts].filter(([, t]) => t.leaving).map(([key, { text }]) => {
      const at = key.lastIndexOf(':');
      return { ticketId: key.slice(0, at), kind: key.slice(at + 1) as TextKind, text };
    });
  }

  /** The customer wrote since this person last looked. */
  isNew(ticket: { id: string; lastAt: string; lastFrom: string | null }): boolean {
    return ticket.lastFrom !== 'us' && ticket.lastAt > this.since && ticket.lastAt > (this.seen[ticket.id] ?? '');
  }

  look(ticket: { id: string; lastAt: string }): boolean {
    if (ticket.lastAt <= this.since || ticket.lastAt === this.seen[ticket.id]) return false;
    this.seen[ticket.id] = ticket.lastAt;
    this.write('seen', this.seen);
    return true;
  }

  get folded(): boolean { return this.read<boolean>('fold') ?? false; }
  set folded(fold: boolean) { this.write('fold', fold || null); }
}
