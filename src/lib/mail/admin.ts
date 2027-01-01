/** What the settings page shows and changes. */

import { NextResponse, type NextRequest } from 'next/server';
import { openWorkspace } from '../desk/open';
import { mailStatus } from '../email/status';
import { requirePerm } from '../rbac';
import { SLOW_MS, reachable, tryBoth } from './connect';
import { findServers, type Found } from './providers';
import { readers } from './reader';
import { seal } from './secret';
import { NOWHERE } from './send';
import { LEFT_OUT, openMail, type MailStore } from './store';
import type { Connection, Mailbox, MailSettings, Problem, Reading, Server } from './types';

export interface MailView {
  connected: { address: string; user: string; imap: Server; smtp: Server; since: string; lastMailAt?: string; problem?: Problem; /** The first look has not happened yet. */ fresh: boolean; reading?: { left: number; of: number } } | null;
  /** The mailbox that was connected before, and when it was last looked into. */
  before?: { address: string; until: string };
  /** Answers that only lie here because nothing was connected, by how long ago they were written. Counted when the page opens and when something is connected. */
  unsent?: { lately: number; all: number };
  settings: MailSettings;
  key: string;
  /** Set on the whole installation: how mails leave when no mailbox is connected. */
  installation: { by: string; from: string } | null;
  leftOut: Array<{ id: string; at: string; from: string; subject: string; why: string; again: boolean }>;
}

const SHOWN = 30;
export const LATELY_DAYS = 14;

/** Only to customers who can be reached by mail. */
async function unsentOf(workspaceId: string | undefined): Promise<MailView['unsent']> {
  const since = new Date(Date.now() - LATELY_DAYS * 86_400_000).toISOString();
  const left = (await (await openWorkspace(workspaceId)).rows()).filter((t) => t.unsent && t.requester.email && !NOWHERE.test(t.requester.email));
  return { lately: left.filter((t) => t.lastAt >= since).length, all: left.length };
}

const stoppedAt = (r: Reading): string => r.checkedAt ?? r.since;

/** `whole`: also what takes a look at every ticket. */
export async function viewOf(mail: MailStore, whole?: { workspaceId: string | undefined }): Promise<MailView> {
  const [{ connection: c, reading: r, settings }, key, left] = await Promise.all([mail.box(), mail.key(), mail.leftOut(SHOWN)]);
  const { out, from } = mailStatus();
  return {
    ...(!c && r?.was ? { before: { address: r.was.address, until: stoppedAt(r) } } : {}),
    ...(c && whole ? { unsent: await unsentOf(whole.workspaceId) } : {}),
    connected: c && {
      address: c.address, user: c.user, imap: c.imap, smtp: c.smtp, since: r!.since, lastMailAt: r!.lastMailAt, problem: r!.problem, fresh: !r!.checkedAt && !r!.problem,
      ...(r!.todo.length ? { reading: { left: r!.todo.length, of: Math.max(r!.of ?? 0, r!.todo.length) } } : {}),
    },
    settings, key, installation: out ? { by: out, from } : null,
    leftOut: left.map((l) => ({ id: l.id, at: l.at, from: l.from.name || l.from.address || 'unknown', subject: l.subject, why: LEFT_OUT[l.leftOut!], again: !!l.place && !!c && l.leftOut !== 'bounce' })),
  };
}

/** For people who may change the settings of this desk. */
export async function withMail(request: NextRequest, run: (mail: MailStore, workspaceId: string | undefined) => Promise<Response>): Promise<Response> {
  const auth = await requirePerm(request, 'admin:settings');
  if ('error' in auth) return auth.error;
  const workspaceId = process.env.DATABASE_URL ? auth.user.workspaceId : undefined;
  try {
    return await run(await openMail(workspaceId), workspaceId);
  } catch (err) {
    console.error('[mail]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'That did not work. Nothing was changed.' }, { status: 500 });
  }
}

const ADDRESS = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;.]{2,}$/;
export const addressOf = (text: unknown): string | null => {
  const address = typeof text === 'string' ? text.trim().toLowerCase() : '';
  return address.length <= 254 && ADDRESS.test(address) ? address : null;
};

export const find = (address: string): Promise<Found> => findServers(address, reachable);

/** `days`: also what waits unanswered since then. `fresh`: only new mails, also where this mailbox was connected before. */
export interface ConnectInput { address?: unknown; user?: unknown; password?: unknown; imap?: Partial<Server>; smtp?: Partial<Server>; name?: unknown; days?: unknown; fresh?: unknown }
export type ConnectResult = { ok: true } | { ok: false; imap?: string; smtp?: string; error?: string };

const serverOf = (given: Partial<Server> | undefined, found: Server | null): Server | null => {
  const host = typeof given?.host === 'string' ? given.host.trim().toLowerCase() : '';
  if (!host) return found;
  const port = Number(given!.port);
  return /^[a-z0-9.:-]{1,253}$/.test(host) && Number.isInteger(port) && port > 0 && port < 65_536 ? { host, port, secure: given!.secure === true } : null;
};

/** Tries both directions and keeps the mailbox only when both work. */
export async function connectMailbox(mail: MailStore, workspaceId: string | undefined, input: ConnectInput): Promise<ConnectResult> {
  const address = addressOf(input.address);
  if (!address) return { ok: false, error: 'This is not a mail address.' };
  const password = typeof input.password === 'string' ? input.password : '';
  if (!password || password.length > 1_000) return { ok: false, error: 'The password is missing.' };
  const found = input.imap?.host && input.smtp?.host ? null : await find(address);
  if (found?.closed && !input.imap?.host) return { ok: false, error: found.closed };
  const [imap, smtp] = [serverOf(input.imap, found?.imap ?? null), serverOf(input.smtp, found?.smtp ?? null)];
  if (!imap || !smtp) return { ok: false, error: `The servers of ${address.split('@')[1]} could not be found. Enter them yourself.` };

  const user = (typeof input.user === 'string' && input.user.trim().slice(0, 254)) || address;
  // Google shows its app passwords in groups of four, and they are typed like that.
  const secret = imap.host === 'imap.gmail.com' ? password.replace(/\s+/g, '') : password;
  const connection: Connection = { address, user, imap, smtp, password: '' };
  const tried = await tryBoth(connection, secret, SLOW_MS);
  if (!tried.imap.ok || !tried.smtp.ok) return { ok: false, ...(tried.imap.ok ? {} : { imap: tried.imap.error }), ...(tried.smtp.ok ? {} : { smtp: tried.smtp.error }) };

  const before: Mailbox = await mail.box();
  const days = Math.min(Math.max(Math.floor(Number(input.days) || 0), 0), 90);
  const was = before.connection ? { address: before.connection.address, host: before.connection.imap.host } : before.reading?.was;
  const known = was?.address === address && !days && input.fresh !== true ? before.reading : null;
  // Another server numbers the same mails in its own way: there it goes by their dates.
  const moved = known && was!.host !== imap.host ? { since: stoppedAt(known), todo: [], folders: Object.fromEntries(Object.keys(tried.imap.folders).map((f) => [f, { validity: '', last: 0 }])) } : {};
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : '';
  if (name && name !== before.settings.name) await mail.saveSettings({ ...before.settings, name });
  await mail.connect(
    { ...connection, password: seal(secret), id: crypto.randomUUID() },
    // The same mailbox goes on where it stopped, with a new password or after it was away.
    known ? { ...known, ...moved, was: undefined, problem: undefined } : { since: new Date().toISOString(), ...(days ? { days } : {}), folders: tried.imap.folders, todo: [] },
  );
  await readers().wake(workspaceId);
  return { ok: true };
}

/** The password is forgotten. How far it was read is kept. */
export async function disconnectMailbox(mail: MailStore, workspaceId: string | undefined): Promise<void> {
  const { connection, reading } = await mail.box();
  if (connection) await mail.connect(null, { ...reading!, was: { address: connection.address, host: connection.imap.host } });
  await readers().wake(workspaceId);
}

export function settingsOf(before: MailSettings, input: Partial<Record<keyof MailSettings, unknown>>): MailSettings {
  const text = (value: unknown, otherwise: string, most: number) => (typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim().slice(0, most) : otherwise);
  return {
    name: text(input.name, before.name, 80).replace(/\s+/g, ' '), signature: text(input.signature, before.signature, 2_000), confirmation: text(input.confirmation, before.confirmation, 2_000),
    signAs: input.signAs === 'agent' || input.signAs === 'person' ? input.signAs : before.signAs,
  };
}
