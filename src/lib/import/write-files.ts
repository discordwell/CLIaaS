/**
 * An import into a desk of plain files: a folder of its own under `imports`, holding what is new or changed. The file
 * store reads the newest folder first, so taking an import out is taking its folder away.
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, writeSync } from 'fs';
import { join } from 'path';
import { localDesk, readLines, withLock } from '../desk/file-store';
import { openLocalStore } from '../desk/open';
import { SAMPLE_COMPANY } from '../desk/sample-id';
import { dataDir } from '../desk/paths';
import { newId } from '../desk/plan';
import type { Change, DeskEvent } from '../desk/types';
import { Builder } from './builder';
import { articleMark, builtOn, closedQuietly, compare, IMPORT_ACTOR, importName, isImportName, isNews, isWork, messageMark, prefixesOf, type About, type Importer, type Known } from './merge';
import { emptyOwn, OWN_FILES, settleOwn, type OwnKind } from './products/own';
import type { Rec } from './products/shape';
import { Report } from './report';
import { countsOf, emptyModel, type ImportModel, type ImportRecord, type Message, type Person, type Ticket, type UndoResult } from './types';

const FILE_OF = Object.fromEntries(Object.entries(OWN_FILES).map(([file, kind]) => [kind, file])) as Record<OwnKind, string>;

/** A folder as the readers would have found it. */
function readFolder(dir: string): ImportModel {
  const own = emptyOwn();
  for (const [file, kind] of Object.entries(OWN_FILES)) own[kind] = readLines<Rec>(join(dir, file)).filter((r) => r.id !== undefined);
  const build = new Builder(new Report());
  settleOwn(own, build);
  return build.finish().model;
}

function writeFolder(dir: string, model: ImportModel): void {
  mkdirSync(dir, { recursive: true });
  for (const [kind, file] of Object.entries(FILE_OF) as Array<[OwnKind, string]>) {
    const out = openSync(join(dir, file), 'w');
    let part = '';
    for (const record of model[kind]) {
      part += `${JSON.stringify(record)}\n`;
      if (part.length > 4_000_000) { writeSync(out, part); part = ''; }
    }
    writeSync(out, part);
    closeSync(out);
  }
}

const index = <T extends { id: string }>(lists: T[][]): Map<string, T> => {
  const all = new Map<string, T>();
  for (const list of lists) for (const x of list) if (!all.has(x.id)) all.set(x.id, x);
  return all;
};
const sameRecord = (a: object | undefined, b: object): boolean => !!a && Object.entries(b).every(([k, v]) => JSON.stringify((a as Rec)[k]) === JSON.stringify(v));

export function fileImporter(dir?: string): Importer {
  const home = dir ?? dataDir();
  const root = join(home, 'imports');
  const log = join(home, 'desk.jsonl');
  const mark = (name: string) => `import:${name}:`;

  const record = (name: string): ImportRecord | null => {
    try {
      return JSON.parse(readFileSync(join(root, name, 'manifest.json'), 'utf-8')) as ImportRecord;
    } catch {
      return null;
    }
  };
  const list = (): ImportRecord[] =>
    (existsSync(root) ? readdirSync(root) : []).filter(isImportName).sort().reverse().map(record).filter((r): r is ImportRecord => !!r);

  /** The newest change of each kind that somebody made on a ticket here. */
  const workedOn = (): Known['worked'] => {
    const worked: Known['worked'] = {};
    for (const line of readLines<Partial<Change>>(log)) {
      for (const e of line.events ?? []) if (isWork(e)) (worked[line.ticketId!] ??= {})[e.type] = e.at;
    }
    return worked;
  };

  const folders = (): ImportModel[] => localDesk(dir).base.map(readFolder);

  /** Of each ticket the newest folder that has it: there it is with all its messages. */
  const knownIn = (all: ImportModel[], prefixes: string[]): { known: Known; threads: Map<string, Message[]> } => {
    const mine = (id: string): boolean => prefixes.some((p) => id.startsWith(`${p}-`));
    const tickets = new Map<string, Ticket>();
    const threads = new Map<string, Message[]>();
    const known: Known = { tickets: [], people: [], messages: {}, articles: {}, worked: workedOn() };
    for (const folder of all) {
      const here = new Set<string>();
      for (const t of folder.tickets) if (mine(t.id) && !tickets.has(t.id)) { tickets.set(t.id, t); here.add(t.id); threads.set(t.id, []); }
      for (const m of folder.messages) {
        if (!here.has(m.ticketId)) continue;
        threads.get(m.ticketId)!.push(m);
        known.messages[m.id] = messageMark(m);
      }
      for (const a of folder.articles) if (mine(a.id)) known.articles[a.id] ??= articleMark(a);
    }
    known.tickets = [...tickets.values()];
    known.people = [...index(all.flatMap((f) => [f.customers, f.team])).values()].filter((p) => mine(p.id));
    return { known, threads };
  };

  return {
    async list() { return list(); },

    async known(prefixes) { return knownIn(folders(), prefixes).known; },

    async write(model: ImportModel, about: About): Promise<ImportRecord> {
      const began = Date.now();
      const at = new Date();
      const name = importName(about.from, at, list()[0]?.name);
      const before = folders();
      const { known, threads } = knownIn(before, prefixesOf(model));
      const news = compare(model, known, { decided: about.decisions?.statuses });
      const fresh = new Set(news.added.map((t) => t.id));
      const store = openLocalStore(dir);

      const out = emptyModel();
      const lines: string[] = [];
      const note = (ticketId: string, event: Omit<DeskEvent, 'id' | 'ticketId' | 'at' | 'actor'>, patch?: Change['patch']): void => {
        const change: Change = { id: `${mark(name)}${ticketId}`, ticketId, at: at.toISOString(), events: [{ id: newId(), ticketId, at: at.toISOString(), actor: IMPORT_ACTOR, ...event }], ...(patch ? { patch } : {}) };
        lines.push(JSON.stringify(change));
      };
      out.tickets.push(...news.added);
      out.messages.push(...model.messages.filter((m) => fresh.has(m.ticketId)));
      for (const t of news.added) if (t.quiet) note(t.id, closedQuietly(t, about.from));
      for (const { now, merged, fields, messages, reopens } of news.changed) {
        out.tickets.push(merged);
        const thread = new Map(threads.get(now.id)!.map((m) => [m.id, m]));
        for (const m of messages) thread.set(m.id, m);
        out.messages.push(...thread.values());
        if (fields.includes('status') && now.quiet) note(now.id, closedQuietly(now, about.from));
        else if (reopens) {
          const { status } = (await store.thread(now.id))!.ticket;
          if (status !== 'open') note(now.id, { type: 'status', from: status, to: 'open', why: `Wrote again in ${about.from}.` }, { status: 'open' });
        }
      }

      // People: whoever is new or changed, and whoever these tickets speak of, because a folder has to stand alone.
      const spoken = new Set<string>();
      for (const t of out.tickets) for (const id of [t.requester, t.assignee]) if (id) spoken.add(id);
      for (const m of out.messages) spoken.add(m.author);
      const requesters = new Set(out.tickets.map((t) => t.requester));
      const people = (kind: 'customers' | 'team'): Person[] => {
        const old = index(before.map((f) => f[kind]));
        const all = index([model[kind], ...before.map((f) => f[kind])]);
        const incoming = new Set(model[kind].map((p) => p.id));
        return [...all.values()].map((p) => ({ ...old.get(p.id), ...p })).filter((p) => spoken.has(p.id) || (incoming.has(p.id) && !sameRecord(old.get(p.id), p)));
      };
      out.team = people('team');
      out.customers = people('customers');
      const asCustomer = new Set(out.customers.map((p) => p.id));
      out.customers.push(...out.team.filter((p) => requesters.has(p.id) && !asCustomer.has(p.id)));
      const orgs = index([model.organizations, ...before.map((f) => f.organizations)]);
      const oldOrgs = index(before.map((f) => f.organizations));
      const mentioned = new Set([...out.customers, ...out.team].map((p) => p.orgId));
      out.organizations = [...orgs.values()].filter((o) => mentioned.has(o.id) || !sameRecord(oldOrgs.get(o.id), o));
      out.articles = model.articles.filter((a) => known.articles[a.id] !== articleMark(a));

      const done: ImportRecord = {
        name, from: about.from, at: at.toISOString(), by: about.by, files: about.files, added: news.added.length, updated: news.changed.length, unchanged: news.unchanged,
        counts: countsOf(out), problems: about.problems, decisions: about.decisions,
      };
      if (!isNews(news)) return { ...done, name: '', tookMs: Date.now() - began };

      const draft = join(home, `.import-${name}`);
      try {
        writeFolder(draft, out);
        done.tookMs = Date.now() - began;
        writeFileSync(join(draft, 'manifest.json'), JSON.stringify(done, null, 1));
        mkdirSync(root, { recursive: true });
        withLock(log, () => {
          renameSync(draft, join(root, name));
          if (lines.length) writeFileSync(log, `${lines.join('\n')}\n`, { flag: 'a' });
        });
      } finally {
        rmSync(draft, { recursive: true, force: true });
      }
      return done;
    },

    async undo(name, keepWorked = false): Promise<UndoResult> {
      const all = list();
      const mine = isImportName(name) ? all.find((r) => r.name === name) : undefined;
      if (!mine) return { ok: false, code: 'not_found', error: `There is no import called ${name}.` };
      const folder = join(root, name);
      const model = readFolder(folder);
      const own = new Set(model.tickets.map((t) => t.id));
      const later = all.find((r) => r.name > name && readLines<Ticket>(join(root, r.name, 'tickets.jsonl')).some((t) => own.has(t.id)));
      if (later) return builtOn(later);
      const store = openLocalStore(dir);
      const worked: string[] = [];
      const stay = new Set<string>();
      const play = mine.from === SAMPLE_COMPANY;
      if (!play) for (const t of model.tickets) {
        const thread = await store.thread(t.id);
        if (thread?.events.some((e) => e.at > mine.at && isWork(e)) || (thread?.proposals.length ?? 0) > 0) { worked.push(thread!.ticket.number); stay.add(t.id); }
      }
      if (worked.length && !keepWorked) {
        return { ok: false, code: 'worked_on', error: `${worked.length === 1 ? '1 ticket' : `${worked.length} tickets`} of this import ${worked.length === 1 ? 'has' : 'have'} been worked on.`, tickets: worked };
      }
      withLock(log, () => {
        if (worked.length) {
          const tickets = model.tickets.filter((t) => stay.has(t.id));
          const messages = model.messages.filter((m) => stay.has(m.ticketId));
          // Of the people and companies only those these tickets need.
          const needed = new Set([...tickets.flatMap((t) => [t.requester, t.assignee]), ...messages.map((m) => m.author)]);
          const [customers, team] = [model.customers.filter((p) => needed.has(p.id)), model.team.filter((p) => needed.has(p.id))];
          const companies = new Set([...customers, ...team].map((p) => p.orgId));
          const kept: ImportModel = { tickets, messages, customers, team, organizations: model.organizations.filter((o) => companies.has(o.id)), articles: [] };
          writeFolder(folder, kept);
          writeFileSync(join(folder, 'manifest.json'), JSON.stringify({ ...mine, added: stay.size, updated: 0, counts: countsOf(kept) }, null, 1));
        } else {
          rmSync(folder, { recursive: true, force: true });
        }
        if (!existsSync(log)) return;
        const text = readFileSync(log, 'utf-8');
        if (play) {
          const gone = new Set([...model.tickets, ...model.articles].map((x) => x.id));
          const about = (l: string) => { try { const c = JSON.parse(l); return c.ticketId ?? c.article?.id ?? c.articleGone; } catch { return undefined; } };
          writeFileSync(`${log}.new`, text.split('\n').filter((l) => !gone.has(about(l))).join('\n'));
          renameSync(`${log}.new`, log);
          return;
        }
        if (!text.includes(`"${mark(name)}`)) return;
        writeFileSync(`${log}.new`, text.split('\n').filter((l) => !l.startsWith(`{"id":"${mark(name)}`) || [...stay].some((id) => l.startsWith(`{"id":"${mark(name)}${id}"`))).join('\n'));
        renameSync(`${log}.new`, log);
      });
      return { ok: true, tickets: mine.added + mine.updated - worked.length, kept: worked };
    },
  };
}
