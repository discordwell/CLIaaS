/**
 * Reading a mailbox: one loop for each, in one process only.
 *
 * What is to be done is written down before it is done, and a mail that was done is known by its
 * own id. So a program that is stopped anywhere goes on where it was and takes no mail twice.
 * The mailbox itself is opened for reading only: nothing is marked, moved or deleted.
 */

import type { ImapFlow } from 'imapflow';
import type { Desk } from '../desk/desk';
import { openWorkspace } from '../desk/open';
import { imapTo, inWords, passwordOf } from './connect';
import { idsIn, parseMail } from './parse';
import { idFrom } from './secret';
import { connected, openMail, type MailStore } from './store';
import { take, type Taken } from './take';
import type { Mail, MailRecord, Mailbox, Reading } from './types';

const ME = `${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
const HOLD_MS = 45_000;
const BEAT_MS = 15_000;
/** News are announced by the server. This is for servers that forget to, and for the folder of sent mails. */
const LOOK_AGAIN_MS = 60_000;
const SCAN_MS = 10_000;
const WAIT_MS = [5_000, 15_000, 30_000, 60_000, 120_000, 300_000];
const WRONG_PASSWORD_MS = 30 * 60_000;
const BATCH = { mails: 20, bytes: 20 * 1024 * 1024 };
/** Of a larger mail only the beginning is fetched: its text. */
const MAX_MAIL = 40 * 1024 * 1024;
const BEGINNING = 2 * 1024 * 1024;
const TRIES = 3;
const DRAFTS_AT_FIRST = 50;
const DAY_MS = 86_400_000;

type Folder = Reading['folders'][string];
interface Letter { place: NonNullable<MailRecord['place']>; size: number; at?: Date; source?: Buffer }

export class Reader {
  readonly done: Promise<void>;
  private stopped = false;
  private ring: (() => void) | undefined;
  private news = false;
  private client: ImapFlow | undefined;
  private failures = 0;
  private fine = false;
  private reading!: Reading;

  constructor(private readonly mail: MailStore, private readonly desk: Desk, readonly connection: string) {
    this.done = this.run().catch((err: Error) => console.error('[mail] the reader ended:', err.message));
  }

  stop(): void {
    this.stopped = true;
    this.wake();
    this.client?.close();
  }

  /** Look now. */
  wake(): void {
    this.news = true;
    this.ring?.();
  }

  private async sleep(ms: number): Promise<void> {
    if (!this.news && !this.stopped) {
      let timer: NodeJS.Timeout | undefined;
      await new Promise<void>((done) => { this.ring = done; timer = setTimeout(done, ms); });
      clearTimeout(timer);
      this.ring = undefined;
    }
    this.news = false;
  }

  private async run(): Promise<void> {
    if (!(await this.mail.hold(ME, this.connection, HOLD_MS))) return;
    const beat = setInterval(() => void this.mail.hold(ME, this.connection, HOLD_MS).then((mine) => { if (!mine) this.stop(); }, () => {}), BEAT_MS);
    try {
      while (!this.stopped) {
        const box = await this.mail.box();
        if (box.connection?.id !== this.connection) return;
        try {
          await this.session(box, box.connection);
        } catch (err) {
          if (this.stopped) return;
          // Servers close a line now and then. That is a problem only when there is no new one.
          if (this.fine) {
            this.fine = false;
            await this.sleep(1_000);
            continue;
          }
          const problem = inWords(err, box.connection.imap, box.connection.user);
          const before = this.reading?.problem;
          this.reading = { ...(this.reading ?? box.reading!), problem: { ...problem, at: before?.text === problem.text ? before.at : new Date().toISOString() } };
          await this.save().catch(() => {});
          await this.sleep(problem.password ? WRONG_PASSWORD_MS : WAIT_MS[Math.min(this.failures++, WAIT_MS.length - 1)]);
        }
      }
    } finally {
      clearInterval(beat);
      this.client?.close();
      await this.mail.letGo(ME).catch(() => {});
    }
  }

  private async save(): Promise<void> {
    if (!(await this.mail.saveReading(this.reading, ME, this.connection))) this.stop();
  }

  private async session(box: Mailbox, connection: NonNullable<Mailbox['connection']>): Promise<void> {
    this.reading = box.reading!;
    const client = await imapTo(connection, passwordOf(connection));
    this.client = client;
    try {
      await client.connect();
      client.on('exists', () => this.wake());
      client.on('close', () => this.wake());
      const sent = (await client.list()).find((f) => f.specialUse === '\\Sent' || /^(?:INBOX[./])?(?:sent(?: items| messages| mail)?|gesendet(?:e objekte|e elemente)?)$/i.test(f.path))?.path;
      const folders = ['INBOX', ...(sent ? [sent] : [])];
      if (this.reading.days) await this.unanswered(client, folders, connection.address);
      while (!this.stopped) {
        await this.look(client, folders);
        await this.work(client, connection.address);
        if (this.stopped) return;
        const { problem: _, ...fine } = this.reading;
        this.reading = { ...fine, checkedAt: new Date().toISOString() };
        await this.save();
        this.failures = 0;
        this.fine = true;
        // The server tells only about the folder that is open.
        (await client.getMailboxLock('INBOX', { readOnly: true })).release();
        await this.sleep(LOOK_AGAIN_MS);
        if (!this.stopped) await client.noop();
      }
    } finally {
      client.close();
    }
  }

  /** Runs with a folder open, for reading only. */
  private async within<T>(client: ImapFlow, folder: string, run: (validity: string, next: number) => Promise<T>): Promise<T> {
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const { mailbox } = client;
      if (!mailbox) throw new Error('NoConnection');
      return await run(String(mailbox.uidValidity), mailbox.uidNext);
    } finally {
      lock.release();
    }
  }

  /** What is new in each folder goes to the end of the queue. */
  private async look(client: ImapFlow, folders: string[]): Promise<void> {
    for (const folder of folders) {
      const known: Folder | undefined = this.reading.folders[folder];
      await this.within(client, folder, async (validity, next) => {
        if (!known) {
          this.reading = { ...this.reading, folders: { ...this.reading.folders, [folder]: { validity, last: next - 1 } } };
          return this.save();
        }
        // The server has numbered everything anew. What is known is recognised by itself, the rest by its date.
        const renumbered = known.validity !== validity;
        const last = renumbered ? 0 : known.last;
        const found = (await client.search(renumbered ? { since: new Date(this.reading.since) } : { uid: `${last + 1}:*` }, { uid: true })) || [];
        let fresh = found.filter((uid) => uid > last).sort((a, b) => a - b);
        if (!fresh.length && !renumbered) return;
        if (renumbered && fresh.length) {
          const dated = await client.fetchAll(fresh, { uid: true, internalDate: true, envelope: true }, { uid: true });
          fresh = dated.filter((m) => [m.internalDate, m.envelope?.date].every((d) => !d || new Date(d).toISOString() >= this.reading.since)).map((m) => m.uid);
        }
        const todo = [...this.reading.todo.filter(([f]) => !renumbered || f !== folder), ...fresh.map((uid): Reading['todo'][number] => [folder, uid])];
        this.reading = { ...this.reading, folders: { ...this.reading.folders, [folder]: { validity, last: Math.max(renumbered ? next - 1 : last, ...fresh) } }, todo, of: todo.length };
        await this.save();
      });
    }
  }

  /** The first reading: conversations of the last days in which the customer spoke last. */
  private async unanswered(client: ImapFlow, folders: string[], own: string): Promise<void> {
    interface Head { folder: string; uid: number; at: number; ours: boolean; answered: boolean; names: string[] }
    const letters: Head[] = [];
    const baseline = { ...this.reading.folders };
    for (const folder of folders) {
      await this.within(client, folder, async (validity, next) => {
        baseline[folder] ??= { validity, last: next - 1 };
        const found = (await client.search({ since: new Date(Date.parse(this.reading.since) - this.reading.days! * DAY_MS) }, { uid: true })) || [];
        const uids = found.filter((uid) => uid <= baseline[folder].last);
        if (!uids.length) return;
        for await (const m of client.fetch(uids, { uid: true, envelope: true, flags: true, internalDate: true, headers: ['references', 'auto-submitted'] }, { uid: true })) {
          const head = m.headers?.toString('latin1') ?? '';
          const from = m.envelope?.from?.[0]?.address?.toLowerCase() ?? '';
          if (/^auto-submitted:\s*(?!no\b)/im.test(head) || from.startsWith('mailer-daemon@')) continue;
          letters.push({
            folder, uid: m.uid, at: new Date(m.internalDate ?? m.envelope?.date ?? 0).getTime(), ours: folder !== 'INBOX' || from === own, answered: !!m.flags?.has('\\Answered'),
            names: [...idsIn(m.envelope?.messageId), ...idsIn(m.envelope?.inReplyTo), ...idsIn(head.replace(/\r?\n[ \t]+/g, ' '))],
          });
        }
      });
    }
    // Letters that name one another are one conversation.
    const parent = letters.map((_, i) => i);
    const root = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const byName = new Map<string, number>();
    letters.forEach(({ names }, i) => { for (const n of names) { const j = byName.get(n); if (j === undefined) byName.set(n, i); else parent[root(i)] = root(j); } });
    const talks = new Map<number, Head[]>();
    letters.forEach((l, i) => talks.set(root(i), [...talks.get(root(i)) ?? [], l]));
    const open = [...talks.values()].map((t) => t.sort((a, b) => a.at - b.at)).filter((t) => { const last = t.at(-1)!; return !last.ours && !last.answered; });

    const todo = open.flat().sort((a, b) => a.at - b.at).map(({ folder, uid }): Reading['todo'][number] => [folder, uid]);
    const { days: _, ...rest } = this.reading;
    this.reading = { ...rest, folders: baseline, todo, of: todo.length };
    await this.save();
  }

  /** The next mails of the queue, as many as fit into memory. What is missing was deleted in the meantime. */
  private async fetch(client: ImapFlow, next: Reading['todo']): Promise<{ batch: Reading['todo']; letters: Map<string, Letter> }> {
    const folders = [...new Set(next.map(([folder]) => folder))];
    const letters = new Map<string, Letter>();
    const uidsIn = (folder: string, todo: Reading['todo']) => todo.filter(([f]) => f === folder).map(([, uid]) => uid);
    for (const folder of folders) {
      await this.within(client, folder, async (validity) => {
        for (const m of await client.fetchAll(uidsIn(folder, next), { uid: true, size: true, internalDate: true }, { uid: true })) {
          letters.set(`${folder} ${m.uid}`, { place: { folder, validity, uid: m.uid }, size: m.size ?? 0, at: m.internalDate ? new Date(m.internalDate) : undefined });
        }
      });
    }
    let bytes = 0;
    const full = next.findIndex(([folder, uid]) => (bytes += Math.min(letters.get(`${folder} ${uid}`)?.size ?? 0, MAX_MAIL)) > BATCH.bytes);
    const batch = full < 0 ? next : next.slice(0, Math.max(full, 1));
    for (const folder of folders) {
      for (const large of [false, true]) {
        const uids = uidsIn(folder, batch).filter((uid) => { const l = letters.get(`${folder} ${uid}`); return l && l.size > MAX_MAIL === large; });
        if (!uids.length) continue;
        await this.within(client, folder, async () => {
          for (const m of await client.fetchAll(uids, { uid: true, source: large ? { start: 0, maxLength: BEGINNING } : true }, { uid: true })) letters.get(`${folder} ${m.uid}`)!.source = m.source;
        });
      }
    }
    return { batch, letters };
  }

  private async work(client: ImapFlow, own: string): Promise<void> {
    let old = 0;
    while (this.reading.todo.length && !this.stopped) {
      const { batch, letters } = await this.fetch(client, this.reading.todo.slice(0, BATCH.mails));
      const again: Reading['todo'] = [];
      let { lastMailAt } = this.reading;
      for (const [folder, uid, tries = 0] of batch) {
        if (this.stopped) return;
        const letter = letters.get(`${folder} ${uid}`);
        if (!letter?.source) continue;
        let m: Mail;
        try {
          m = { ...await parseMail(letter.source, { at: letter.at, whole: letter.size <= MAX_MAIL }), place: letter.place };
        } catch {
          await this.unreadable(letter);
          continue;
        }
        try {
          // Mail servers count in whole seconds.
          const before = m.at.getTime() + 1_000 <= Date.parse(this.reading.since);
          const taken = await take(m, { desk: this.desk, mail: this.mail, own, sent: folder !== 'INBOX', old: before });
          if (before && taken.did === 'ticket') old++;
          if (folder === 'INBOX' && taken.did !== 'known' && !(lastMailAt && lastMailAt > m.at.toISOString())) lastMailAt = m.at.toISOString();
        } catch (err) {
          console.error('[mail] a mail could not be stored:', err instanceof Error ? err.message : err);
          if (tries + 1 >= TRIES) await this.unreadable(letter, m);
          else again.push([folder, uid, tries + 1]);
        }
      }
      this.reading = { ...this.reading, todo: [...this.reading.todo.slice(batch.length), ...again], lastMailAt };
      await this.save();
      // Nothing else is left: time to breathe before it is tried again.
      if (again.length && this.reading.todo.length === again.length) return;
    }
    if (old && !this.stopped) {
      const { draftWaiting } = await import('../desk/draft');
      void draftWaiting(this.desk, Math.min(old, DRAFTS_AT_FIRST)).catch((err: Error) => console.error('[mail] no drafts:', err.message));
    }
  }

  private async unreadable({ place, at }: Letter, m?: Mail): Promise<void> {
    await this.mail.add({
      id: idFrom(this.mail.desk, place.folder, place.validity, String(place.uid)), direction: 'in', messageId: m?.messageId ?? '', at: (at ?? new Date()).toISOString(), leftOut: 'unreadable',
      from: m?.from ?? { address: '' }, to: m?.to ?? [], cc: [], subject: m?.subject ?? '', references: [], place,
    });
  }
}

/** All mailboxes of this installation that no other process reads. */
class Readers {
  private running = new Map<string, Reader>();
  private timer: NodeJS.Timeout | undefined;
  private scanning: Promise<void> | undefined;

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.scan(), SCAN_MS);
    void this.scan();
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    this.timer = undefined;
    const all = [...this.running.values()];
    for (const r of all) r.stop();
    await Promise.race([Promise.allSettled(all.map((r) => r.done)), new Promise((done) => setTimeout(done, 5_000))]);
  }

  /** Something was connected, disconnected or should be tried again now. */
  async wake(workspaceId?: string): Promise<void> {
    this.running.get(workspaceId ?? '')?.wake();
    if (this.timer) await this.scan();
  }

  private scan(): Promise<void> {
    return (this.scanning ??= this.compare().catch((err: Error) => console.error('[mail] the mailboxes could not be listed:', err.message)).finally(() => { this.scanning = undefined; }));
  }

  private async compare(): Promise<void> {
    const wanted = new Map((await connected()).map((c) => [c.workspaceId ?? '', c]));
    for (const [key, reader] of this.running) if (wanted.get(key)?.connection !== reader.connection) { reader.stop(); this.running.delete(key); }
    for (const [key, { workspaceId, connection, free }] of wanted) {
      if (this.running.has(key) || !free) continue;
      const reader = new Reader(await openMail(workspaceId), await openWorkspace(workspaceId), connection);
      this.running.set(key, reader);
      void reader.done.then(() => { if (this.running.get(key) === reader) this.running.delete(key); });
    }
  }
}

declare global {
  var __cliaasMailReaders: Readers | undefined;
}

export const readers = (): Readers => (globalThis.__cliaasMailReaders ??= new Readers());

/** A mail that was left out becomes a ticket after all. Returns what stands in the way. */
export async function takeAfterAll(mail: MailStore, desk: Desk, id: string): Promise<Taken | { error: string }> {
  const [{ connection }, record] = [await mail.box(), await mail.get(id)];
  if (!record?.leftOut) return { error: 'This mail is not in the list any more.' };
  if (!connection || !record.place) return { error: 'It did not come from this mailbox, so it cannot be fetched again.' };
  const { folder, validity, uid } = record.place;
  let client: ImapFlow | undefined;
  try {
    client = await imapTo(connection, passwordOf(connection));
    await client.connect();
    const lock = await client.getMailboxLock(folder, { readOnly: true });
    try {
      const found = client.mailbox && String(client.mailbox.uidValidity) === validity ? await client.fetchOne(String(uid), { source: { start: 0, maxLength: MAX_MAIL }, internalDate: true }, { uid: true }) : false;
      if (!found || !found.source) return { error: 'It is no longer in the mailbox.' };
      const m = await parseMail(found.source, { at: found.internalDate ? new Date(found.internalDate) : undefined });
      return await take({ ...m, place: record.place }, { desk, mail, own: connection.address, force: true });
    } finally {
      lock.release();
    }
  } catch (err) {
    return { error: inWords(err, connection.imap, connection.user).text };
  } finally {
    client?.close();
  }
}
