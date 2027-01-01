/** What this browser remembers of a desk: unsent text, what was read, and how the screen was left. */

import type { Outgoing, Priority } from '@/lib/desk/types';

export type TextKind = 'reply' | 'note' | 'edit';
interface Unsent { text: string; /** The customer's last message when the writing began. */ since: string }

/** What this person decided to send, kept until the desk has said what became of it. */
export interface Decision {
  kind: 'reply' | 'edit' | 'approve';
  /** One for each ticket: several drafts can be approved together. */
  steps: Array<{ ref: string; id: string; action: Outgoing['action'] }>;
  at: number;
  undone: boolean;
}

/** What is typed into the window for a new ticket. */
export interface TicketForm { who: string; email: string; phone: string; way: string; subject: string; body: string; priority: Priority }
/** Whoever writes a ticket by hand has most often been phoned. */
export const NOTHING_WRITTEN: TicketForm = { who: '', email: '', phone: '', way: 'phone', subject: '', body: '', priority: 'normal' };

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

  /** The decisions nobody has heard the end of, also those of an earlier visit. */
  decisions(): Decision[] {
    const found: Decision[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)!;
        if (key.startsWith(`${this.prefix}out:`)) found.push(JSON.parse(localStorage.getItem(key)!) as Decision);
      }
    } catch { /* as above */ }
    return found.sort((a, b) => a.at - b.at);
  }

  keepDecision({ kind, steps, at, undone }: Decision): void {
    this.write(`out:${steps[0].id}`, { kind, steps, at, undone });
  }

  forgetDecision({ steps }: Decision): void {
    this.write(`out:${steps[0].id}`, null);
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

  get form(): TicketForm { return { ...NOTHING_WRITTEN, ...this.read<TicketForm>('form') }; }
  keepForm(form: TicketForm): void { this.write('form', form.who || form.subject || form.body ? form : null); }

  /** Searches this person wants to have beside the views. */
  get searches(): string[] { return this.read<string[]>('searches') ?? []; }
  keepSearch(query: string, keep: boolean): void {
    const others = this.searches.filter((q) => q !== query);
    this.write('searches', keep ? [...others, query].slice(-12) : others);
  }

  get newestFirst(): boolean { return this.read<boolean>('newest') ?? false; }
  set newestFirst(on: boolean) { this.write('newest', on || null); }

  get folded(): boolean { return this.read<boolean>('fold') ?? false; }
  set folded(fold: boolean) { this.write('fold', fold || null); }
}
