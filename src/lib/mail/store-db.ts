/** The mailbox of a workspace in Postgres. */

import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { AppDb } from '@/db';
import * as schema from '@/db/schema';
import type { Actor } from '../desk/types';
import { newKey, newSettings, type MailStore } from './store';
import type { LeftOut, Mailbox, MailRecord, MailSettings, Reading } from './types';

const b = schema.mailboxes;
const m = schema.mails;
type Row = typeof m.$inferSelect;
type Detail = Omit<MailRecord, 'id' | 'messageId' | 'ticketId' | 'leftOut' | 'at'>;

const toRecord = (r: Pick<Row, 'id' | 'messageId' | 'leftOut' | 'at' | 'detail' | 'ticketId'>): MailRecord => ({
  ...(r.detail as Detail), id: r.id, messageId: r.messageId, at: r.at.toISOString(),
  ...(r.ticketId ? { ticketId: r.ticketId } : {}), ...(r.leftOut ? { leftOut: r.leftOut as LeftOut } : {}),
});

/** A ticket that was merged into another one: the thread goes on there. */
const ticketNow = sql<string | null>`(select coalesce(t.merged_into_ticket_id, t.id) from tickets t where t.id = ${m.ticketId})`;
const columns = { id: m.id, messageId: m.messageId, leftOut: m.leftOut, at: m.at, detail: m.detail, ticketId: ticketNow };

export class DbMail implements MailStore {
  readonly desk: string;

  constructor(private readonly db: AppDb, private readonly workspaceId: string) {
    this.desk = workspaceId;
  }

  async box(): Promise<Mailbox> {
    const [row] = await this.db.select().from(b).where(eq(b.workspaceId, this.workspaceId));
    if (!row) return { settings: newSettings((await this.firm()).name), connection: null, reading: null };
    return { settings: row.settings as MailSettings, connection: row.connection as Mailbox['connection'], reading: row.reading as Reading | null };
  }

  async key(): Promise<string> {
    const { settings } = await this.box();
    await this.db.insert(b).values({ workspaceId: this.workspaceId, key: newKey(), settings }).onConflictDoNothing();
    return (await this.db.select({ key: b.key }).from(b).where(eq(b.workspaceId, this.workspaceId)))[0].key;
  }

  async saveSettings(settings: MailSettings): Promise<void> {
    await this.key();
    await this.db.update(b).set({ settings }).where(eq(b.workspaceId, this.workspaceId));
  }

  async connect(connection: Mailbox['connection'], reading: Reading | null): Promise<void> {
    await this.key();
    await this.db.update(b).set({ connection, reading, reader: null, readerUntil: null }).where(eq(b.workspaceId, this.workspaceId));
  }

  private readBy = (by: string, connection: string) => and(eq(b.workspaceId, this.workspaceId), eq(b.reader, by), sql`${b.connection}->>'id' = ${connection}`);

  async saveReading(reading: Reading, by: string, connection: string): Promise<boolean> {
    return (await this.db.update(b).set({ reading }).where(this.readBy(by, connection)).returning({ id: b.workspaceId })).length > 0;
  }

  async hold(by: string, connection: string, ms: number): Promise<boolean> {
    const until = sql`now() + ${ms / 1000} * interval '1 second'`;
    const held = await this.db.update(b).set({ reader: by, readerUntil: until as unknown as Date })
      .where(and(eq(b.workspaceId, this.workspaceId), sql`${b.connection}->>'id' = ${connection}`, sql`(${b.reader} is null or ${b.reader} = ${by} or ${b.readerUntil} < now())`))
      .returning({ id: b.workspaceId });
    return held.length > 0;
  }

  async letGo(by: string): Promise<void> {
    await this.db.update(b).set({ reader: null, readerUntil: null }).where(and(eq(b.workspaceId, this.workspaceId), eq(b.reader, by)));
  }

  private select() {
    return this.db.select(columns).from(m).$dynamic();
  }

  async has(id: string): Promise<boolean> {
    return (await this.db.select({ id: m.id }).from(m).where(and(eq(m.workspaceId, this.workspaceId), eq(m.id, id)))).length > 0;
  }

  private values({ id, messageId, ticketId, leftOut, at, ...detail }: MailRecord): typeof m.$inferInsert {
    return { id, workspaceId: this.workspaceId, messageId, ticketId: ticketId ?? null, leftOut: leftOut ?? null, at: new Date(at), detail };
  }

  async add(record: MailRecord): Promise<boolean> {
    return (await this.db.insert(m).values(this.values(record)).onConflictDoNothing().returning({ id: m.id })).length > 0;
  }

  async replace(record: MailRecord): Promise<void> {
    const values = this.values(record);
    await this.db.insert(m).values(values).onConflictDoUpdate({ target: [m.workspaceId, m.id], set: values });
  }

  async get(id: string): Promise<MailRecord | null> {
    const [row] = await this.select().where(and(eq(m.workspaceId, this.workspaceId), eq(m.id, id)));
    return row ? toRecord(row) : null;
  }

  async find(messageIds: string[]): Promise<MailRecord[]> {
    if (!messageIds.length) return [];
    return (await this.select().where(and(eq(m.workspaceId, this.workspaceId), inArray(m.messageId, messageIds))).orderBy(desc(m.at))).map(toRecord);
  }

  async ofTicket(ticketId: string): Promise<MailRecord[]> {
    return (await this.select().where(and(eq(m.workspaceId, this.workspaceId),
      inArray(m.ticketId, this.db.select({ id: schema.tickets.id }).from(schema.tickets).where(sql`${schema.tickets.id} = ${ticketId} or ${schema.tickets.mergedIntoTicketId} = ${ticketId}`)))).orderBy(asc(m.at))).map(toRecord);
  }

  async leftOut(limit: number): Promise<MailRecord[]> {
    return (await this.select().where(and(eq(m.workspaceId, this.workspaceId), isNotNull(m.leftOut))).orderBy(desc(m.at)).limit(limit)).map(toRecord);
  }

  async automatic(address: string, since: Date): Promise<{ to: number; all: number }> {
    const rows = await this.db.select({ detail: m.detail }).from(m)
      .where(and(eq(m.workspaceId, this.workspaceId), gte(m.at, since), sql`${m.detail}->>'direction' = 'out'`, sql`${m.detail}->>'auto' = 'true'`));
    return { to: rows.filter((r) => (r.detail as Detail).to.some((a) => a.address === address)).length, all: rows.length };
  }

  async teammate(address: string): Promise<Actor | null> {
    const u = schema.users;
    const [found] = await this.db.select({ id: u.id, name: u.name, email: u.email }).from(u)
      .where(and(eq(u.workspaceId, this.workspaceId), eq(u.status, 'active'), sql`lower(${u.email}) = ${address}`)).limit(1);
    return found ? { kind: 'person', id: found.id, name: found.name || found.email || address } : null;
  }

  async firm(): Promise<{ name: string; timeZone?: string }> {
    const w = schema.workspaces;
    const [found] = await this.db.select({ name: w.name, timeZone: w.timezone }).from(w).where(eq(w.id, this.workspaceId));
    return found ?? { name: '' };
  }
}

export const connectedInDb = (db: AppDb): Promise<Array<{ workspaceId: string; connection: string; free: boolean }>> =>
  db.select({ workspaceId: b.workspaceId, connection: sql<string>`${b.connection}->>'id'`, free: sql<boolean>`(${b.reader} is null or ${b.readerUntil} < now())` }).from(b).where(isNotNull(b.connection));

export async function workspaceOfKey(db: AppDb, key: string): Promise<string | null> {
  const [found] = await db.select({ id: b.workspaceId }).from(b).where(eq(b.key, key)).limit(1);
  return found?.id ?? null;
}
