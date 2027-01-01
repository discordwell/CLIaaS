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
import type { Change, DeskEvent, EventType } from '../desk/types';
import { Builder } from './builder';
import { IMPORT_ACTOR, importName, isImportName, isWork, keptHere, messageMark, samePeople, sameTags, ticketNews, WORKED, type About, type Importer, type WorkedField } from './merge';
import { emptyOwn, OWN_FILES, settleOwn, type OwnKind } from './products/own';
import type { Rec } from './products/shape';
import { Report } from './report';
import { countsOf, emptyModel, type ImportModel, type ImportRecord, type Message, type Person, type UndoResult } from './types';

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
  const changesOf = (events: DeskEvent[]): Partial<Record<EventType, string>> => {
    const last: Partial<Record<EventType, string>> = {};
    for (const e of events) if (isWork(e)) last[e.type] = e.at;
    return last;
  };

  return {
    async list() { return list(); },

    async write(model: ImportModel, about: About): Promise<ImportRecord> {
      const began = Date.now();
      const at = new Date();
      const name = importName(about.from, at, (n) => existsSync(join(root, n)));
      const folders = localDesk(dir).base.map(readFolder);
      const same = samePeople(...folders, model);
      const known = index(folders.map((f) => f.tickets));
      const wanted = new Set(model.tickets.map((t) => t.id));
      /** Of each known ticket the messages in the folder it is read from. */
      const knownMessages = new Map<string, Map<string, Message>>();
      for (const f of folders) {
        const here = new Set(f.tickets.filter((t) => wanted.has(t.id) && !knownMessages.has(t.id)).map((t) => t.id));
        for (const id of here) knownMessages.set(id, new Map());
        for (const m of f.messages) if (here.has(m.ticketId)) knownMessages.get(m.ticketId)!.set(m.id, m);
      }
      const messages = new Map<string, Message[]>();
      for (const m of model.messages) {
        const thread = messages.get(m.ticketId);
        if (thread) thread.push(m);
        else messages.set(m.ticketId, [m]);
      }

      const out = emptyModel();
      const store = openLocalStore(dir);
      const lines: string[] = [];
      let [added, updated, unchanged] = [0, 0, 0];
      for (const t of model.tickets) {
        const before = known.get(t.id);
        const mails = messages.get(t.id) ?? [];
        if (!before) {
          added++;
          out.tickets.push(t);
          out.messages.push(...mails);
          continue;
        }
        const old = knownMessages.get(t.id)!;
        const newMails = mails.filter((m) => { const o = old.get(m.id); return !o || messageMark(o) !== messageMark(m); });
        const { merged, changed } = ticketNews(before, t, same);
        if (!changed.length && !newMails.length) { unchanged++; continue; }
        updated++;
        out.tickets.push(merged);
        for (const m of newMails) old.set(m.id, m);
        out.messages.push(...old.values());

        const thread = changed.length ? await store.thread(t.id) : null;
        const last = thread ? changesOf(thread.events) : {};
        const fields = (Object.keys(WORKED) as WorkedField[]).filter((f) => changed.includes(f) && last[WORKED[f]]);
        const kept = keptHere(changed, t.updatedAt, last);
        const taken = fields.filter((f) => !kept.has(f));
        if (!thread || !taken.length) continue;
        // Somebody changed this here, but the helpdesk moved on since: say so in the history.
        const person = (id?: string | null) => { const p = id && [...model.team, ...model.customers].find((x) => x.id === id); return p ? { kind: 'person' as const, name: p.name, id: p.id } : null; };
        const change: Change = { id: `${mark(name)}${t.id}`, ticketId: t.id, at: at.toISOString(), events: [], patch: {} };
        for (const f of taken) {
          const [from, to] = f === 'assignee' ? [thread.ticket.assignee?.name ?? null, person(t.assignee)?.name ?? null] : f === 'tags' ? [thread.ticket.tags.join(', '), t.tags!.join(', ')] : [thread.ticket[f], t[f]!];
          if (f === 'assignee') change.patch!.assignee = person(t.assignee);
          else if (f === 'tags') { if (sameTags(thread.ticket.tags, t.tags)) continue; change.patch!.tags = t.tags; }
          else if (f === 'status') change.patch!.status = t.status;
          else change.patch!.priority = t.priority;
          change.events.push({ id: newId(), ticketId: t.id, at: change.at, actor: IMPORT_ACTOR, type: WORKED[f], from, to, why: `Newer in ${about.from}.`, ...(f === 'assignee' ? { was: thread.ticket.assignee } : {}) });
        }
        if (change.events.length) lines.push(JSON.stringify(change));
      }

      // People: whoever is new or changed, and whoever these tickets speak of, because a folder has to stand alone.
      const spoken = new Set<string>();
      for (const t of out.tickets) for (const id of [t.requester, t.assignee]) if (id) spoken.add(id);
      for (const m of out.messages) spoken.add(m.author);
      const requesters = new Set(out.tickets.map((t) => t.requester));
      const people = (kind: 'customers' | 'team'): Person[] => {
        const old = index(folders.map((f) => f[kind]));
        const all = index([model[kind], ...folders.map((f) => f[kind])]);
        const incoming = new Set(model[kind].map((p) => p.id));
        return [...all.values()].map((p) => ({ ...old.get(p.id), ...p })).filter((p) => spoken.has(p.id) || (incoming.has(p.id) && !sameRecord(old.get(p.id), p)));
      };
      out.team = people('team');
      out.customers = people('customers');
      const asCustomer = new Set(out.customers.map((p) => p.id));
      out.customers.push(...out.team.filter((p) => requesters.has(p.id) && !asCustomer.has(p.id)));
      const orgs = index([model.organizations, ...folders.map((f) => f.organizations)]);
      const oldOrgs = index(folders.map((f) => f.organizations));
      const mentioned = new Set([...out.customers, ...out.team].map((p) => p.orgId));
      out.organizations = [...orgs.values()].filter((o) => mentioned.has(o.id) || !sameRecord(oldOrgs.get(o.id), o));
      const oldArticles = index(folders.map((f) => f.articles));
      out.articles = model.articles.filter((a) => !sameRecord(oldArticles.get(a.id), a));

      const newPeople = [...out.customers, ...out.team].some((p) => !folders.some((f) => f.customers.some((c) => c.id === p.id) || f.team.some((c) => c.id === p.id)));
      const done: ImportRecord = {
        name, from: about.from, at: at.toISOString(), by: about.by, files: about.files, added, updated, unchanged, counts: countsOf(out), problems: about.problems,
      };
      if (!added && !updated && !out.articles.length && !newPeople) return { ...done, name: '', tookMs: Date.now() - began };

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
      const later = all.find((r) => r.name > name && r.from === mine.from && r.updated + r.unchanged > 0);
      if (later) return { ok: false, code: 'built_on', error: `The import ${later.name} brought news for the same tickets. Take that one out first.` };
      const folder = join(root, name);
      const store = openLocalStore(dir);
      const model = readFolder(folder);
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
          const kept = { ...model, tickets: model.tickets.filter((t) => stay.has(t.id)), messages: model.messages.filter((m) => stay.has(m.ticketId)) };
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
