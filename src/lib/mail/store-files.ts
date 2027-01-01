/** The mailbox of a desk in plain files: `mail/mailbox.json`, and `mail/mails.jsonl` with a line per mail. */

import { appendFileSync, chmodSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'fs';
import { join } from 'path';
import { withLock } from '../desk/file-store';
import { dataDir } from '../desk/paths';
import type { Actor } from '../desk/types';
import { newKey, newSettings, type MailStore } from './store';
import type { Mailbox, MailRecord, MailSettings, Reading } from './types';

interface Kept extends Mailbox {
  key: string;
  reader?: { by: string; pid: number; until: number };
}

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; }
};

class FileMail implements MailStore {
  readonly desk = 'files';
  private records = new Map<string, MailRecord>();
  private byMessageId = new Map<string, string[]>();
  private byTicket = new Map<string, string[]>();
  private read = 0;

  constructor(private readonly folder: string) {}

  private get file(): string { return join(this.folder, 'mailbox.json'); }
  private get log(): string { return join(this.folder, 'mails.jsonl'); }

  private load(): Kept | null {
    return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf-8')) as Kept : null;
  }

  /** One process at a time; a reader never sees half a file. */
  private change<T>(run: (kept: Kept) => { kept?: Kept; result: T }): T {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    return withLock(this.file, () => {
      const { kept, result } = run(this.load() ?? { settings: newSettings(''), connection: null, reading: null, key: newKey() });
      if (kept) {
        writeFileSync(`${this.file}.new`, JSON.stringify(kept, null, 1), { mode: 0o600 });
        renameSync(`${this.file}.new`, this.file);
      }
      return result;
    });
  }

  async box(): Promise<Mailbox> {
    return this.load() ?? { settings: newSettings(''), connection: null, reading: null };
  }

  async key(): Promise<string> {
    return this.load()?.key ?? this.change((kept) => ({ kept, result: kept.key }));
  }

  async saveSettings(settings: MailSettings): Promise<void> {
    this.change((kept) => ({ kept: { ...kept, settings }, result: undefined }));
  }

  async connect(connection: Mailbox['connection'], reading: Reading | null): Promise<void> {
    this.change((kept) => ({ kept: { ...kept, connection, reading, reader: undefined }, result: undefined }));
  }

  async saveReading(reading: Reading, by: string, connection: string): Promise<boolean> {
    return this.change((kept) => (kept.connection?.id === connection && kept.reader?.by === by ? { kept: { ...kept, reading }, result: true } : { result: false }));
  }

  async hold(by: string, connection: string, ms: number): Promise<boolean> {
    return this.change((kept) => {
      const { reader } = kept;
      // A program that was killed is known by its number: nobody waits for the time to run out.
      const taken = reader && reader.by !== by && reader.until > Date.now() && reader.pid !== process.pid && alive(reader.pid);
      if (taken || kept.connection?.id !== connection) return { result: false };
      return { kept: { ...kept, reader: { by, pid: process.pid, until: Date.now() + ms } }, result: true };
    });
  }

  async letGo(by: string): Promise<void> {
    this.change((kept) => (kept.reader?.by === by ? { kept: { ...kept, reader: undefined }, result: undefined } : { result: undefined }));
  }

  // ---- the register ----

  private refresh(): void {
    let size = 0;
    try { size = statSync(this.log).size; } catch { return; }
    if (size < this.read) { this.records.clear(); this.byMessageId.clear(); this.byTicket.clear(); this.read = 0; }
    if (size === this.read) return;
    const chunk = Buffer.alloc(size - this.read);
    const fd = openSync(this.log, 'r');
    try { readSync(fd, chunk, 0, chunk.length, this.read); } finally { closeSync(fd); }
    const end = chunk.lastIndexOf(10);
    if (end < 0) return;
    this.read += end + 1;
    for (const line of chunk.subarray(0, end).toString('utf-8').split('\n')) {
      let r: MailRecord;
      try { r = JSON.parse(line) as MailRecord; } catch { continue; }
      if (!this.records.has(r.id)) this.byMessageId.set(r.messageId, [...this.byMessageId.get(r.messageId) ?? [], r.id]);
      const before = this.records.get(r.id)?.ticketId;
      if (r.ticketId && r.ticketId !== before) this.byTicket.set(r.ticketId, [...this.byTicket.get(r.ticketId) ?? [], r.id]);
      this.records.set(r.id, r);
    }
  }

  async has(id: string): Promise<boolean> {
    this.refresh();
    return this.records.has(id);
  }

  async add(record: MailRecord): Promise<boolean> {
    mkdirSync(this.folder, { recursive: true, mode: 0o700 });
    return withLock(this.log, () => {
      this.refresh();
      if (this.records.has(record.id)) return false;
      this.write(record);
      return true;
    });
  }

  async replace(record: MailRecord): Promise<void> {
    withLock(this.log, () => this.write(record));
  }

  private write(record: MailRecord): void {
    const fresh = !existsSync(this.log);
    appendFileSync(this.log, `${JSON.stringify(record)}\n`, { mode: 0o600 });
    if (fresh) chmodSync(this.log, 0o600);
  }

  async get(id: string): Promise<MailRecord | null> {
    this.refresh();
    return this.records.get(id) ?? null;
  }

  async find(messageIds: string[]): Promise<MailRecord[]> {
    this.refresh();
    return messageIds.flatMap((m) => this.byMessageId.get(m) ?? []).map((id) => this.records.get(id)!).sort((a, b) => (a.at < b.at ? 1 : -1));
  }

  async ofTicket(ticketId: string): Promise<MailRecord[]> {
    this.refresh();
    return (this.byTicket.get(ticketId) ?? []).map((id) => this.records.get(id)!).sort((a, b) => (a.at < b.at ? -1 : 1));
  }

  async leftOut(limit: number): Promise<MailRecord[]> {
    this.refresh();
    return [...this.records.values()].filter((r) => r.leftOut).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
  }

  async automatic(address: string, since: Date): Promise<{ to: number; all: number }> {
    this.refresh();
    const sent = [...this.records.values()].filter((r) => r.direction === 'out' && r.auto && r.at >= since.toISOString());
    return { to: sent.filter((r) => r.to.some((a) => a.address === address)).length, all: sent.length };
  }

  async teammate(): Promise<Actor | null> {
    return null;
  }

  async firm(): Promise<{ name: string }> {
    return { name: '' };
  }
}

declare global {
  var __cliaasFileMail: Map<string, FileMail> | undefined;
}

export function openFileMail(): MailStore {
  const folder = join(dataDir(), 'mail');
  const open = (globalThis.__cliaasFileMail ??= new Map());
  return open.get(folder) ?? open.set(folder, new FileMail(folder)).get(folder)!;
}
