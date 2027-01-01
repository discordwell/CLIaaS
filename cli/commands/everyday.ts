/** What somebody does at the desk every day. */

import type { Command } from 'commander';
import { spawnSync } from 'child_process';
import { fstatSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { PRIORITIES, STATUSES, cameOld, waitsSince } from '@/lib/desk';
import type { ActResult, Action, DeskRow, DeskThread, Edits, Priority, Status } from '@/lib/desk';
import {
  Unknown, articleCalled, changeText, openHere, overviewOf, personCalled, placeOf, rankArticles, shortId, takeNext, threadOf, type DeskClient,
} from '../desk.js';
import { output } from '../output.js';
import { SELF } from '../self.js';
import { bold, clean, dim, go, hints, late, nameOf, onIt, rowLines, threadLines, waiting, wrap } from '../text.js';

const print = (lines: Array<string | false | undefined>) => console.log(lines.filter((l) => typeof l === 'string').join('\n'));
const list = (value: string, before: string[] = []) => [...before, ...value.split(',').map((t) => t.trim()).filter(Boolean)];

/** A refusal ends the command with exit code 1. */
export function must(result: ActResult): Extract<ActResult, { ok: true }> {
  if (result.ok) return result;
  throw new Unknown(result.newer?.length ? `${result.error}\n\n${result.newer.map((m) => `${m.from.name}:\n${wrap(m.body)}`).join('\n')}` : result.error);
}

/** The text of the person's editor, or null when they left it empty. */
export function edit(text: string, below = ''): string | null {
  const dir = mkdtempSync(join(tmpdir(), 'cliaas-'));
  const file = join(dir, 'reply.md');
  const line = '--- everything below this line is left out ---';
  try {
    writeFileSync(file, `${text}\n${below ? `\n${line}\n${below}\n` : ''}`, { mode: 0o600 });
    const editor = process.env.VISUAL || process.env.EDITOR || (process.platform === 'win32' ? 'notepad' : 'vi');
    const { status, error } = spawnSync(`${editor} "${file}"`, { shell: true, stdio: 'inherit' });
    if (error || status !== 0) throw new Unknown(`The editor (${editor}) ended with an error. Set EDITOR to another one. Nothing was changed.`);
    return readFileSync(file, 'utf-8').split(line)[0].trim() || null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** An agent's shell leaves a socket open here that never says anything: that one gets a moment, a real pipe all the time it needs. */
async function readStdin(asked: boolean): Promise<string> {
  const { stdin } = process;
  const quiet = !asked && fstatSync(0).isSocket() ? setTimeout(() => stdin.destroy(), 1_500) : undefined;
  let text = '';
  try {
    for await (const chunk of stdin) {
      clearTimeout(quiet);
      text += chunk;
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ERR_STREAM_PREMATURE_CLOSE') throw err;
  }
  return text;
}

/** The words after the ticket, else what comes through the pipe, else the editor. */
async function written(words: string[], thread: DeskThread | null): Promise<string> {
  const given = words.join(' ').trim();
  if (given && given !== '-') return given;
  if (!process.stdin.isTTY) {
    const piped = await readStdin(given === '-');
    if (piped.trim()) return piped.trim();
    throw new Unknown('There is no text. Write it behind the ticket number, or send it through a pipe.');
  }
  const last = thread?.messages.filter((m) => m.kind === 'reply').pop();
  const text = edit('', last && `${last.from.name}:\n${last.body}`);
  if (!text) throw new Unknown('The text is empty, nothing was done.');
  return text;
}

const status = (value: string): Status => {
  const s = value.toLowerCase().replace(/[ -]/g, '_') as Status;
  if (!STATUSES.includes(s)) throw new Unknown(`There is no status "${value}". There are: ${STATUSES.join(', ')}.`);
  return s;
};
const priority = (value: string): Priority => {
  if (!PRIORITIES.includes(value as Priority)) throw new Unknown(`There is no priority "${value}". There are: ${PRIORITIES.join(', ')}.`);
  return value as Priority;
};

async function step(ref: string, action: Action, say: (done: Extract<ActResult, { ok: true }>) => string, desk?: DeskClient): Promise<void> {
  const done = must(await (desk ?? await openHere()).act(ref, action));
  output(done, () => console.log(say(done)));
}

const changes = (done: Extract<ActResult, { ok: true }>): string => done.events.length
  ? `#${done.ticket.number}: ${done.events.map(changeText).join(', ')}.`
  : `#${done.ticket.number} is like that already.`;

/** The web page of a desk on a server: there people decide, because the key of a command line counts as an agent. */
const page = (number?: string): string => `${process.env.CLIAAS_API_URL!.replace(/\/+$/, '')}/tickets${number ? `/${number}` : ''}`;

/** Where the words went. An honest "nowhere" is better than "sent". */
function saidReply(done: Extract<ActResult, { ok: true }>, desk: DeskClient): string {
  const n = `#${done.ticket.number}`;
  if (done.did === 'propose') return `${waiting('Not sent.')} ${process.env.CLIAAS_API_URL ? 'An API key counts as an agent' : `You are ${desk.me.name}, an agent here`}, so ${n} has a draft now and a person decides${process.env.CLIAAS_API_URL ? `: ${page(done.ticket.number)}` : ''}.`;
  const way = done.delivery;
  if (way?.ok === false) return `${late('Not delivered:')} ${way.error}. The reply is stored on ${n}.`;
  const as = desk.me.id ? ` as ${desk.me.name}` : '';
  const where = way?.via === 'email' ? `Sent to ${way.to}${as}.` : way?.via === 'helpdesk' ? `Sent through ${way.to}${as}.`
    : `Stored${as}. No e-mail and no helpdesk is connected, so nothing left this desk.`;
  return `${go(where)} ${n} is ${done.ticket.status}.`;
}

/** Which desk this is, and under whose name. */
const at = ({ me }: DeskClient, place: string): string =>
  dim(`${place}${me.name === 'You' ? '' : `. You are ${me.name}${me.kind === 'agent' ? ', an agent' : ''}`}`);

export async function showDesk(): Promise<void> {
  const desk = await openHere();
  const [rows, place] = await Promise.all([desk.rows(), placeOf(desk)]);
  const o = overviewOf(rows);
  const agent = desk.me.kind === 'agent';
  const summary = {
    desk: place, me: desk.me,
    needReply: o.toAnswer.length, drafts: o.drafts.length, handedOver: o.handedOver.length, pending: o.pending, onHold: o.onHold, done: o.solved, all: o.all,
    atWork: o.inHand.map((t) => ({ who: t.claim!.actor, ticket: t.number, until: t.claim!.until })), first: o.free.slice(0, 5),
  };
  output(summary, () => {
    if (!o.all) {
      print([at(desk, place), '', 'This desk is empty.', '', ...hints([
        ['cliaas demo', 'a sample company with 46 tickets, to try things out'],
        ['cliaas import FILE', 'your tickets: Zendesk, Freshdesk, Intercom, Help Scout or CSV'],
        ['cliaas new', 'a single ticket'],
      ])]);
      return;
    }
    const count = (n: number, text: string, color = (s: string) => s) => `  ${n ? bold(color(String(n).padStart(4))) : dim('   0')}  ${text}`;
    const longest = o.toAnswer.reduce<DeskRow | null>((a, b) => (!a || waitsSince(b) < waitsSince(a) ? b : a), null);
    print([
      at(desk, place), '',
      count(o.toAnswer.length, `need a reply${longest ? dim(`, the longest since ${new Date(waitsSince(longest)).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`) : ''}${o.toAnswer.some(cameOld) ? dim(`, ${o.toAnswer.filter(cameOld).length} came in old with an import`) : ''}`),
      count(o.drafts.length, 'drafts to approve', waiting),
      count(o.handedOver.length, 'handed over by an agent', waiting),
      count(o.pending + o.onHold, `wait for the customer or for something else, ${o.solved} are done`),
      ...(o.inHand.length ? ['', 'At work now', ...o.inHand.slice(0, 8).map((t) => `  ${nameOf(t.claim!.actor)}  ${bold(`#${t.number}`)} ${clean(t.subject)}`)] : []),
      ...(o.free.length ? ['', 'First in line', ...rowLines(o.free.slice(0, 5))] : []),
      '',
      ...hints([
        ...(o.drafts.length && (!agent || process.env.CLIAAS_API_URL) ? [[agent ? page() : 'cliaas approve', `decide on ${o.drafts.length === 1 ? 'the draft' : `the ${o.drafts.length} drafts`}`]] as Array<[string, string]> : []),
        ...(o.free.length ? [['cliaas next', `answer #${o.free[0].number}${agent ? '' : ' yourself'}`]] as Array<[string, string]> : []),
        ...(!o.drafts.length && o.handedOver.length ? [[`cliaas show ${o.handedOver[0].number}`, 'see what was handed over']] as Array<[string, string]> : []),
        ['cliaas inbox', 'the whole list'],
      ]),
    ]);
  });
}

interface Filters { status?: string; tag?: string; assignee?: string; mine?: boolean; limit?: string; all?: boolean }

async function filtered(desk: DeskClient, rows: DeskRow[], o: Filters): Promise<DeskRow[]> {
  const who = o.mine ? desk.me : o.assignee !== undefined ? await personCalled(desk, o.assignee) : undefined;
  const wanted = o.status && status(o.status);
  return rows.filter((t) => (!wanted || t.status === wanted)
    && (!o.tag || t.tags.some((x) => x.toLowerCase() === o.tag!.toLowerCase()))
    && (who === undefined || (who ? t.assignee?.kind === who.kind && t.assignee.name === who.name : !t.assignee)));
}

const number = (value: string | undefined, otherwise: number): number => {
  const n = value === undefined ? otherwise : Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Unknown(`--limit is a number, not "${value}".`);
  return n;
};

export function registerEverydayCommands(program: Command): void {
  const filters = (c: Command) => c.option('--status <status>', STATUSES.join(', ')).option('--tag <tag>').option('--assignee <name>', 'a name, "me" or "nobody"').option('--limit <n>', 'at most so many');

  filters(program.command('inbox').description('tickets that need somebody').option('--mine', 'only mine').option('--all', 'every ticket, done ones too'))
    .action(async (o: Filters) => {
      const desk = await openHere();
      const rows = await filtered(desk, await desk.rows(), o);
      const limit = number(o.limit, 40);
      if (o.all || o.status) {
        const sorted = [...rows].sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
        output(sorted.slice(0, limit), () => print([
          ...(rows.length ? rowLines(sorted.slice(0, limit)) : ['No ticket fits.']),
          rows.length > limit && dim(`  ${rows.length - limit} more: --limit ${rows.length}`),
        ]));
        return;
      }
      const v = overviewOf(rows);
      output({ needReply: v.toAnswer.slice(0, limit), drafts: v.drafts.slice(0, limit), handedOver: v.handedOver.slice(0, limit) }, () => {
        const part = (title: string, some: DeskRow[], extra?: (t: DeskRow) => string) =>
          (some.length ? [`${title} ${dim(String(some.length))}`, ...rowLines(some.slice(0, limit), extra), some.length > limit && dim(`  ${some.length - limit} more: --limit ${some.length}`), ''] : []);
        if (!v.toAnswer.length && !v.drafts.length && !v.handedOver.length) {
          print([o.all === undefined && rows.length ? `Nothing waits for you. ${SELF} inbox --all lists every ticket.` : 'No ticket fits.']);
          return;
        }
        print([
          ...part('Need a reply', v.toAnswer.filter((t) => !t.claim)),
          ...part('Somebody is on it', v.toAnswer.filter((t) => t.claim), onIt),
          ...part('Drafts to approve', v.drafts, (t) => `${nameOf(t.proposal!.actor)}${dim(`, ${Math.round(t.proposal!.confidence * 100)} % sure`)}`),
          ...part('Handed over', v.handedOver),
        ].slice(0, -1));
      });
    });

  program.command('show <ticket>').description('one ticket with its whole conversation')
    .action(async (ref: string) => {
      const desk = await openHere();
      const thread = await threadOf(desk, ref);
      output(thread, () => {
        const n = thread.ticket.number;
        const agent = desk.me.kind === 'agent';
        print([threadLines(thread), '', ...hints(!thread.ticket.proposal
          ? [[`cliaas reply ${n} "..."`, agent ? 'becomes a draft that a person decides on' : thread.sends?.via === 'here' ? 'is stored, nothing is connected that sends it' : `goes to ${thread.sends?.to}`]]
          : !agent ? [[`cliaas approve ${n}`, 'send the draft'], [`cliaas reject ${n} "why"`, 'or not']]
            : process.env.CLIAAS_API_URL ? [[page(n), 'here a person decides on the draft']] : [])]);
      });
    });

  program.command('next').description('take the ticket that comes first and show it').option('--tag <tag>', 'only with this tag')
    .action(async (o: { tag?: string }) => {
      const desk = await openHere();
      const thread = await takeNext(desk, o);
      if (!thread) {
        const v = overviewOf(await desk.rows());
        output(null, () => print([v.drafts.length ? `Nobody waits for a reply. ${v.drafts.length} drafts wait for a person: ${process.env.CLIAAS_API_URL ? page() : `${SELF} approve`}` : 'Nobody waits for a reply.']));
        return;
      }
      const n = thread.ticket.number;
      output(thread, () => print([threadLines(thread), '', ...hints([
        [`cliaas reply ${n} "..."`, 'answer, without a text your editor opens'], [`cliaas solve ${n}`, 'nothing to answer'], [`cliaas release ${n}`, 'leave it to somebody else'],
      ])]));
    });

  program.command('reply <ticket> [text...]').description('answer the customer').option('--solve', 'and it is solved').option('--status <status>', 'otherwise it is pending then').option('--tag <tags>', 'and tag it', list)
    .action(async (ref: string, words: string[], o: { solve?: boolean; status?: string; tag?: string[] }) => {
      const desk = await openHere();
      const thread = await threadOf(desk, ref);
      const edits: Edits = { ...(o.solve ? { status: 'solved' } : o.status ? { status: status(o.status) } : {}), ...(o.tag ? { addTags: o.tag } : {}) };
      const seen = thread.messages[thread.messages.length - 1]?.id;
      await step(ref, { type: 'reply', body: await written(words, thread), edits, ...(seen ? { seen } : {}) }, (done) => saidReply(done, desk), desk);
    });

  program.command('note <ticket> [text...]').description('write a note the customer never sees')
    .action(async (ref: string, words: string[]) => {
      const desk = await openHere();
      await threadOf(desk, ref);
      await step(ref, { type: 'note', body: await written(words, null) }, (done) => `Note stored on #${done.ticket.number}.`, desk);
    });

  program.command('assign <ticket> <name>').description('give it to somebody: a name, "me" or "nobody"').option('--why <text>')
    .action(async (ref: string, name: string, o: { why?: string }) => {
      const desk = await openHere();
      await step(ref, { type: 'set', assignee: await personCalled(desk, name), why: o.why }, changes, desk);
    });

  program.command('solve <ticket>').description('nothing left to do').option('--why <text>')
    .action((ref: string, o: { why?: string }) => step(ref, { type: 'set', status: 'solved', why: o.why }, changes));

  program.command('tag <ticket> <tags...>').description('add tags').option('--remove <tags>', 'take these off', list)
    .action((ref: string, tags: string[], o: { remove?: string[] }) => step(ref, { type: 'set', addTags: tags.flatMap((t) => list(t)), removeTags: o.remove }, changes));

  program.command('set <ticket>').description('change status, priority or tags').option('--status <status>', STATUSES.join(', ')).option('--priority <priority>', PRIORITIES.join(', ')).option('--untag <tags>', 'take tags off', list).option('--why <text>')
    .action((ref: string, o: { status?: string; priority?: string; untag?: string[]; why?: string }) => {
      if (!o.status && !o.priority && !o.untag) throw new Unknown('Say what: --status, --priority or --untag.');
      return step(ref, { type: 'set', ...(o.status ? { status: status(o.status) } : {}), ...(o.priority ? { priority: priority(o.priority) } : {}), removeTags: o.untag, why: o.why }, changes);
    });

  program.command('reject <ticket> [why...]').description('a draft is not sent; the agent reads why')
    .action((ref: string, why: string[]) => step(ref, { type: 'reject', why: why.join(' ') || undefined }, (done) => `Rejected. #${done.ticket.number} needs a reply again.`));

  program.command('undo <ticket>').description('take back your last change or handover (not a reply)')
    .action((ref: string) => step(ref, { type: 'undo' }, (done) => `Taken back. ${changes(done)}`));

  program.command('release <ticket>').description('leave a ticket you took to somebody else')
    .action((ref: string) => step(ref, { type: 'release' }, (done) => (done.ticket.claim ? `${done.ticket.claim.actor.name} holds #${done.ticket.number}, not you. Nothing changed.`
      : done.events.length ? `#${done.ticket.number} is free again.` : `Nobody had #${done.ticket.number} in hand.`)));

  program.command('handover <ticket> <why...>').description('a person has to take over (for agents)').option('--to <name>', 'who, where that is known')
    .action(async (ref: string, why: string[], o: { to?: string }) => {
      const desk = await openHere();
      const to = o.to ? await personCalled(desk, o.to) : null;
      await step(ref, { type: 'handoff', why: why.join(' '), ...(to ? { to } : {}) }, (done) => `#${done.ticket.number} is with ${to ? to.name : 'the people'} now.`, desk);
    });

  program.command('new <subject> [text...]').description('open a ticket for a customer').requiredOption('--from <customer>', 'name or e-mail').option('--priority <priority>', PRIORITIES.join(', ')).option('--tag <tags>', 'tags', list)
    .action(async (subject: string, words: string[], o: { from: string; priority?: string; tag?: string[] }) => {
      const desk = await openHere();
      const made = await desk.create({
        subject, body: await written(words, null), requester: o.from.includes('@') ? { email: o.from } : { name: o.from }, tags: o.tag, ...(o.priority ? { priority: priority(o.priority) } : {}),
      });
      output(made, () => console.log(`#${made.ticket.number} is open.`));
    });

  filters(program.command('find <words...>').description('tickets in which all these words occur'))
    .action(async (words: string[], o: Filters) => {
      const desk = await openHere();
      const rows = await filtered(desk, await desk.search(words.join(' ')), o);
      const limit = number(o.limit, 20);
      output(rows.slice(0, limit), () => print([
        ...(rows.length ? rowLines(rows.slice(0, limit)) : ['No ticket has all of these words.']),
        rows.length > limit && dim(`  ${rows.length - limit} more: --limit ${rows.length}`),
      ]));
      if (!rows.length) process.exitCode = 1;
    });

  program.command('articles [words...]').description('search the knowledge base; with an id, read one')
    .action(async (words: string[]) => {
      const all = await (await openHere()).articles();
      const one = words.length === 1 && articleCalled(all, words[0]);
      if (one) return output(one, () => print([bold(clean(one.title)), dim(one.category), '', wrap(one.body, '')]));
      const found = words.length ? rankArticles(all, [[words.join(' '), 1]]).slice(0, 10) : all;
      const w = Math.max(...found.map((a) => shortId(a.id).length), 0) + 2;
      output(found, () => print(found.length ? found.map((a) => `  ${bold(shortId(a.id).padEnd(w))}${clean(a.title)}`) : [all.length ? 'No article fits.' : 'This desk has no articles.']));
      if (!found.length) process.exitCode = 1;
    });

  program.command('policy [mode] [confidence]').description('may agents send? propose, or send 0.9')
    .action(async (mode: string | undefined, confidence: string | undefined) => {
      const desk = await openHere();
      if (mode) {
        if (desk.me.kind === 'agent') throw new Unknown('A person decides this, not an agent.');
        const least = confidence === undefined ? (await desk.policy()).minConfidence : Number(confidence.replace('%', '')) / (confidence.includes('%') || Number(confidence) > 1 ? 100 : 1);
        if ((mode !== 'propose' && mode !== 'send') || !(least >= 0 && least <= 1)) throw new Unknown(`Say "${SELF} policy propose" or "${SELF} policy send 0.9".`);
        await desk.setPolicy({ mode, minConfidence: least });
      }
      const policy = await desk.policy();
      output(policy, () => console.log(policy.mode === 'propose'
        ? 'A person approves every reply an agent writes.'
        : `Agents send replies they are at least ${Math.round(policy.minConfidence * 100)} % sure of. The rest waits for a person.`));
    });
}

