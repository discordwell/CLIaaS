/** The desk on a terminal: 80 columns, few colours, each with one meaning. */

import chalk from 'chalk';
import { waitsSince } from '@/lib/desk';
import type { Actor, DeskEvent, DeskMessage, DeskRow, DeskThread, Proposal } from '@/lib/desk';
import { ago, eventText, since, statusWord } from './desk.js';
import { SELF } from './self.js';
import { editsText } from './mcp/text.js';

export const agentColor = chalk.hex('#5b74ff');
export const late = chalk.red;
export const waiting = chalk.yellow;
export const go = chalk.green;
export const dim = chalk.dim;
export const bold = chalk.bold;

/** In a pipe nothing is cut: somebody searches in it. */
export const width = (): number => (process.stdout.isTTY ? Math.min(Math.max(process.stdout.columns || 80, 40), 110) : Infinity);
const textWidth = (): number => Math.min(width(), 80);

/** Columns a string takes: CJK letters and emoji take two. */
export const cells = (s: string): number =>
  [...s].reduce((n, c) => n + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\u{1f300}-\u{1faff}]/u.test(c) ? 2 : /\p{M}/u.test(c) ? 0 : 1), 0);

function cut(s: string, to: number): string {
  if (cells(s) <= to) return s;
  let out = '';
  for (const c of s) {
    if (cells(out + c) >= to) break;
    out += c;
  }
  return `${out.trimEnd()}…`;
}

export const pad = (s: string, to: number): string => s + ' '.repeat(Math.max(0, to - cells(s)));

/** Customer text may carry escape codes; a terminal would obey them. */
// eslint-disable-next-line no-control-regex
export const clean = (s: string): string => s.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '').replace(/[\u202a-\u202e\u2066-\u2069]/g, '');

export function wrap(text: string, indent = '  '): string {
  const room = textWidth() - indent.length;
  return clean(text).trim().split('\n').map((line) => {
    if (cells(line) <= room) return `${indent}${line}`.trimEnd();
    const hang = /^(\s*(?:[-*]|\d+[.)])\s+)/.exec(line)?.[1].length ?? 0;
    const lines: string[] = [];
    let now = '';
    for (const word of line.split(' ')) {
      const next = now ? `${now} ${word}` : word;
      if (now && cells(next) > room) {
        lines.push(now);
        now = `${' '.repeat(hang)}${word}`;
      } else now = next;
    }
    return [...lines, now].map((l) => `${indent}${l}`).join('\n');
  }).join('\n');
}

export const nameOf = (a: Actor): string => (a.kind === 'agent' ? agentColor(clean(a.name)) : clean(a.name));

const priority = (t: DeskRow, to = 0): string => {
  const text = pad(t.priority === 'normal' ? '' : t.priority, to);
  return t.priority === 'low' ? dim(text) : late(text);
};

/** Number, priority, how long, subject, customer. `extra` stands behind, coloured by the caller. */
export function rowLines(rows: DeskRow[], extra?: (t: DeskRow) => string): string[] {
  const numbers = Math.max(...rows.map((t) => cells(t.number)), 0) + 1;
  const fixed = numbers + 22;
  // On a narrow screen the subject says more than the name.
  const narrow = width() < 64;
  const room = width() === Infinity ? Math.max(...rows.map((t) => cells(clean(t.subject))), 0) : width() - fixed - (narrow ? 0 : 18);
  return rows.map((t) => {
    const customer = narrow ? '' : `  ${cut(clean(t.requester.name), width() === Infinity ? 99 : 16)}`;
    return `  ${bold(pad(`#${t.number}`, numbers))}  ${priority(t, 6)}  ${dim(pad(since(waitsSince(t)), 10))}${narrow ? cut(clean(t.subject), room) : pad(cut(clean(t.subject), room), room)}${customer}${extra ? `\n${' '.repeat(fixed)}${extra(t)}` : ''}`;
  });
}

const when = (iso: string): string => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', ...(Date.now() - d.getTime() > 300 * 86_400_000 ? { year: 'numeric' } : {}) });
  return `${day} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
};

const right = (left: string, leftCells: number, r: string): string => {
  const gap = textWidth() - leftCells - cells(r);
  return gap < 2 ? `${left}\n${dim(r)}` : `${left}${' '.repeat(gap)}${dim(r)}`;
};

function messageLines(m: DeskMessage): string {
  const tail = m.kind === 'note' ? ', note' : m.approvedBy ? `, approved by ${m.approvedBy}` : '';
  const name = clean(m.from.name);
  const head = `${m.from.kind === 'customer' ? bold(name) : nameOf(m.from)}${m.kind === 'note' ? waiting(tail) : dim(tail)}`;
  return `${right(head, cells(name + tail), `${when(m.at)}, ${ago(m.at)}`)}\n${wrap(m.body)}`;
}

/** "Why" and the like in a column of their own, only before the first line. */
const labelled = (label: string, texts: string[], color = dim): string[] =>
  texts.map((text, i) => `  ${color(pad(i ? '' : label, 7))}${wrap(text, ' '.repeat(9)).trimStart()}`);

export function draftLines(p: Proposal): string {
  const then = editsText(p.edits);
  return [
    right(`${nameOf(p.actor)}${waiting(', draft')}`, cells(clean(p.actor.name)) + 7, `${p.confidence ? `${Math.round(p.confidence * 100)} % sure, ` : ''}${ago(p.at)}`),
    wrap(p.body),
    '',
    ...labelled('Why', p.reasons),
    ...labelled('From', p.sources.map((s) => (s.quote ? `${s.title}:\n"${s.quote}"` : s.title))),
    ...labelled('Doubt', p.doubt ? [p.doubt] : [], waiting),
    ...labelled('Then', then ? [then] : []),
  ].join('\n');
}

export const onIt = (t: DeskRow): string => (t.claim!.actor.name === 'You' ? 'You are on it' : `${nameOf(t.claim!.actor)} is on it`);

export function threadLines(thread: DeskThread): string {
  const { ticket: t, others } = thread;
  const draft = thread.proposals.find((p) => p.state === 'waiting');
  const events = thread.events.filter((e) => ['status', 'priority', 'assign', 'reject', 'handoff', 'delivery_failed', 'held_back', 'rated'].includes(e.type) && (e.why || e.type === 'delivery_failed' || e.type === 'rated'));
  const story = [
    ...thread.messages.map((m) => ({ at: m.at, text: messageLines(m) })),
    ...events.map((e) => ({ at: e.at, text: wrap(`${e.actor.name} ${eventText(e)}`, '· ').split('\n').map((l) => dim(l)).join('\n') })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return [
    `${bold(`#${t.number} ${clean(t.subject)}`)}`,
    [t.status === 'open' ? go('open') : statusWord(t.status), t.priority === 'normal' ? '' : priority(t), t.assignee ? `belongs to ${clean(t.assignee.name)}` : 'belongs to nobody', ...t.tags.map(clean)].filter(Boolean).join(dim(', ')),
    `${clean(t.requester.name)}${t.requester.email && t.requester.email !== t.requester.name ? dim(` <${clean(t.requester.email)}>`) : ''}${[t.requester.company, t.requester.plan].filter(Boolean).map((x) => dim(`, ${clean(x!)}`)).join('')}`,
    ...(t.claim ? [onIt(t)] : []),
    '',
    story.map((x) => x.text).join('\n\n'),
    ...(t.handoff ? ['', waiting(wrap(`Handed over by ${t.handoff.actor.name}: ${t.handoff.why}`, ''))] : []),
    ...(draft ? ['', draftLines(draft)] : []),
    ...(others.length ? ['', dim('Other tickets of this customer'), ...others.slice(0, 5).map((o) => `  #${o.number}  ${pad(statusWord(o.status), 8)}  ${clean(o.subject)}`)] : []),
  ].join('\n');
}

export const newsLine = (t: DeskRow, e: DeskEvent): string => {
  const time = new Date(e.at).toLocaleTimeString('en-GB');
  const color = e.type === 'approve' ? go : e.type === 'handoff' || e.type === 'propose' ? waiting : e.type === 'delivery_failed' ? late : (s: string) => s;
  return `${dim(time)}  ${bold(`#${t.number}`)}  ${nameOf(e.actor)} ${color(clean(eventText(e) ?? e.type))}${dim(`  ${cut(clean(t.subject), 40)}`)}`;
};

/** Command and what it does, in two columns. */
export const hints = (commands: Array<[string, string]>): string[] => {
  const list = commands.map(([c, about]): [string, string] => [c.replace(/^cliaas\b/, SELF), about]);
  const w = Math.max(...list.map(([c]) => c.length)) + 3;
  if (width() < 64) return list.flatMap(([command, about]) => [`  ${bold(command)}`, wrap(about, '    ').split('\n').map((l) => dim(l)).join('\n')]);
  return list.map(([command, about]) => `  ${bold(pad(command, w))}${dim(about)}`);
};
