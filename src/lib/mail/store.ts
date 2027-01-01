/** Where the mailbox of a desk and the register of its mails are kept: beside the files, or in Postgres. */

import type { Actor } from '../desk/types';
import type { LeftOut, Mailbox, MailRecord, MailSettings, Reading } from './types';

export interface MailStore {
  /** Tells desks apart, also in ids made from mails. */
  readonly desk: string;
  box(): Promise<Mailbox>;
  /** Part of the address to which a provider passes mails on. Made when it is asked for first. */
  key(): Promise<string>;
  saveSettings(settings: MailSettings): Promise<void>;
  /** Without a connection it is disconnected. What is known about earlier mails stays: their threads go on. */
  connect(connection: Mailbox['connection'], reading: Reading | null): Promise<void>;
  /** Writes how far it was read, as long as this process is the one that reads this connection. */
  saveReading(reading: Reading, by: string, connection: string): Promise<boolean>;
  /** Takes or keeps the mailbox for one process. False: another one reads it. */
  hold(by: string, connection: string, ms: number): Promise<boolean>;
  letGo(by: string): Promise<void>;

  has(id: string): Promise<boolean>;
  /** False when it is there already. */
  add(record: MailRecord): Promise<boolean>;
  /** Writes over it: a mail that was left out became a ticket after all. */
  replace(record: MailRecord): Promise<void>;
  get(id: string): Promise<MailRecord | null>;
  /** By Message-ID, newest first. */
  find(messageIds: string[]): Promise<MailRecord[]>;
  /** Oldest first. */
  ofTicket(ticketId: string): Promise<MailRecord[]>;
  leftOut(limit: number): Promise<MailRecord[]>;
  /** Automatic answers since then: to this address, and to everybody. */
  automatic(address: string, since: Date): Promise<{ to: number; all: number }>;

  /** A teammate with an account here. */
  teammate(address: string): Promise<Actor | null>;
  /** The firm as far as the desk knows it. */
  firm(): Promise<{ name: string; timeZone?: string }>;
}

export const newSettings = (name: string): MailSettings => ({ name, signature: '', confirmation: '', signAs: 'person' });
export const newKey = (): string => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString('base64url');

export async function openMail(workspaceId?: string): Promise<MailStore> {
  if (workspaceId && process.env.DATABASE_URL) {
    const [{ getDb }, { DbMail }] = await Promise.all([import('@/db'), import('./store-db')]);
    const db = getDb();
    if (!db) throw new Error('The database cannot be reached.');
    return new DbMail(db, workspaceId);
  }
  const { openFileMail } = await import('./store-files');
  return openFileMail();
}

/** Every mailbox of this installation. `free`: nobody reads it at the moment. */
export async function connected(): Promise<Array<{ workspaceId?: string; connection: string; free: boolean }>> {
  if (process.env.DATABASE_URL) {
    const [{ getDb }, { connectedInDb }] = await Promise.all([import('@/db'), import('./store-db')]);
    const db = getDb();
    return db ? connectedInDb(db) : [];
  }
  const { connection } = await (await openMail()).box();
  return connection ? [{ connection: connection.id, free: true }] : [];
}

/** The desk to which this address for providers belongs. */
export async function deskOfKey(key: string): Promise<{ workspaceId?: string } | null> {
  if (!/^[\w-]{20,64}$/.test(key)) return null;
  if (process.env.DATABASE_URL) {
    const [{ getDb }, { workspaceOfKey }] = await Promise.all([import('@/db'), import('./store-db')]);
    const db = getDb();
    const workspaceId = db && await workspaceOfKey(db, key);
    return workspaceId ? { workspaceId } : null;
  }
  const { timingSafeEqual } = await import('crypto');
  const [mine, theirs] = [Buffer.from(await (await openMail()).key()), Buffer.from(key)];
  return mine.length === theirs.length && timingSafeEqual(mine, theirs) ? {} : null;
}

export const LEFT_OUT: Record<LeftOut, string> = {
  bounce: 'a mail that came back', auto_reply: 'automatic reply', newsletter: 'newsletter', automatic: 'written by a program', spam: 'spam', own: 'from your own address', unreadable: 'could not be read',
};
