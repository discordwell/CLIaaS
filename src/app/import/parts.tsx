'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { Replies } from '@/lib/import/replies';
import { FIELDS, type Case, type Counts, type Decisions, type Field, type Problem, type Table, type TableChoice, type TableKind, type Teammate } from '@/lib/import/types';
import { STATUSES, type Status } from '@/lib/desk/types';
import { HELPDESKS } from './helpdesks';
import type { News, PreviewTicket, Summary } from './worker';
import { Attached } from '@/components/Attached';

export const number = (n: number): string => n.toLocaleString('en-US');
export const plural = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;
const STATUS_NAME: Record<string, string> = { open: 'Open', pending: 'Waiting for customer', on_hold: 'On hold', solved: 'Solved', closed: 'Closed' };

export function Numbers({ counts }: { counts: Counts }) {
  const all: Array<[number, string, string]> = [
    [counts.tickets, 'ticket', 'tickets'], [counts.messages, 'message', 'messages'], [counts.customers, 'customer', 'customers'], [counts.organizations, 'company', 'companies'], [counts.team, 'teammate', 'teammates'], [counts.articles, 'article', 'articles'],
  ];
  return (
    <dl className="mt-5 grid grid-cols-3 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-9">
      {all.filter(([n], i) => n > 0 || i < 3).map(([n, one, many]) => (
        <div key={one} className="flex flex-col-reverse">
          <dt className="text-dim">{n === 1 ? one : many}</dt>
          <dd className="mono !text-[22px] font-semibold leading-7 text-ink sm:!text-[26px] sm:leading-8">{number(n)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** That a list has no conversations is the first thing to know about it. */
export function OnlyTheList({ summary }: { summary: Summary }) {
  const silent = summary.problems.find((p) => p.kind === 'no_messages');
  if (!silent) return null;
  const from = HELPDESKS.find((h) => silent.values?.[0][0] === h.name);
  const file = summary.cases.no_messages[0]?.where?.replace(/ line \d+$/, '');
  return (
    <p className="mt-4 max-w-[68ch] border-l-2 border-wait pl-3 text-ink">
      <span className="font-semibold">{silent.count === summary.counts.tickets ? 'This is only the list.' : `${file ?? 'One of the files'} is only the list of ${plural(silent.count, 'ticket')}.`}</span> They come in with subject and customer, without what was written.
      {from && <> {from.whole} <a href={from.url} target="_blank" rel="noreferrer" className="link">Help page</a></>}
    </p>
  );
}

/** What was decided in an earlier import and is set again. */
export function AsLastTime({ summary, before }: { summary: Summary; before: Decisions }) {
  const words = (summary.problems.find((p) => p.kind === 'unknown_status')?.values ?? []).flatMap(([word]) => (before.statuses?.[word] ? [`“${word}” is ${STATUS_NAME[before.statuses[word]]}`] : []));
  const people = summary.people.filter((p) => before.team?.[p.id] !== undefined && before.team[p.id] !== p.team).map((p) => `${p.name} is ${before.team![p.id] ? 'a teammate' : 'a customer'}`);
  const lists = summary.tables.filter((t) => before.tables?.[t.key]).map((t) => `columns${t.zone ? ` and time zone (${t.zone})` : ''} of ${t.file.split('/').pop()}`);
  const all = [...words, ...people, ...lists];
  if (!all.length) return null;
  return <p className="mt-4 max-w-[68ch] text-dim">Set as in your last import: {all.slice(0, 5).join(', ')}{all.length > 5 ? ` and ${all.length - 5} more` : ''}.</p>;
}

/** Against what is here already. Nothing to say at the first import. */
export function WhatIsNew({ news: n }: { news: News }) {
  if (!n.unchanged && !n.changed) return null;
  const all = n.added + n.changed + n.unchanged;
  const nothing = !n.added && !n.changed;
  return (
    <div className={`mt-4 border-l-2 pl-3 ${nothing ? 'border-go' : 'border-ink'}`}>
      <p className="max-w-[68ch] text-[16px] text-ink">
        {nothing
          ? <><span className="font-semibold">{all === 1 ? 'This ticket is' : `All ${number(all)} tickets are`} here already.</span> {n.people ? `New are only ${plural(n.people, 'customer')}.` : n.articles ? `New are only ${plural(n.articles, 'article')}.` : 'Nothing new.'}</>
          : <><span className="font-semibold">{[n.changed && `${number(n.changed)} changed`, n.added && `${number(n.added)} new`].filter(Boolean).join(', ')}.</span>{n.unchanged > 0 && ` The other ${number(n.unchanged)} are here already and stay as they are.`}</>}
      </p>
      {n.kept > 0 && <p className="mt-1">{n.kept === 1 ? 'One of them was' : `${number(n.kept)} of them were`} changed here as well. What you did stays.</p>}
      {n.changes.length > 0 && (
        <details className="mt-1.5">
          <summary className="link inline cursor-pointer list-none text-ink [&::-webkit-details-marker]:hidden">Show what changes</summary>
          <Cases cases={n.changes} count={n.changes.length} what="What changes" />
        </details>
      )}
    </div>
  );
}

const SOURCE_NAME: Record<string, string> = { zendesk: 'Zendesk', freshdesk: 'Freshdesk', intercom: 'Intercom', helpscout: 'Help Scout' };
export const through = (replies: Replies, sources: string[]): string[] => replies.through.filter((h) => sources.includes(h)).map((h) => SOURCE_NAME[h] ?? h);

export function ReplySentence({ replies, sources }: { replies: Replies; sources: string[] }) {
  const connected = through(replies, sources);
  if (connected.length) return <>A reply you write later goes out through {connected.join(' and ')}, which is connected to this desk.</>;
  if (replies.mail) return <>A reply you write later goes to the customer by e-mail.</>;
  return <>A reply you write later stays here until e-mail is connected: <Link href="/settings/email" className="link">Settings, E-mail</Link>.</>;
}

/** The first thing somebody is afraid of: ten thousand customers getting mail. */
export function Mails({ replies, sources, sample }: { replies: Replies; sources: string[]; sample: boolean }) {
  return (
    <p className="max-w-[72ch] max-sm:mt-4">
      <span className="font-semibold text-ink">Importing mails nobody.</span> No rule, webhook or agent starts. {!sample && <ReplySentence replies={replies} sources={sources} />}
      {!sample && replies.agentsSend && ' Agents may send by themselves at this desk, but not on tickets that had waited for more than two weeks.'}
    </p>
  );
}

const LEVELS: Array<{ level: Problem['level']; title: string; mark: string }> = [
  { level: 'lost', title: 'Does not come in', mark: 'text-late' },
  { level: 'changed', title: 'Comes in mended', mark: 'text-wait' },
  { level: 'info', title: 'Good to know', mark: 'text-dim' },
];

export function Problems({ problems, cases, empty, statuses, disabled, onStatus, onMore, onCsv }: {
  problems: Problem[]; cases: Record<string, Case[]>; empty: boolean; statuses: Record<string, Status>; disabled: boolean;
  onStatus: (word: string, status: Status) => void; onMore: (kind: string, upTo: number) => void; onCsv: () => void;
}) {
  if (!problems.length) return empty ? null : <section><p className="text-go">Nothing is wrong with this export.</p></section>;
  const all = problems.reduce((n, p) => n + p.count, 0);
  return (
    <section>
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2>What to know about this export</h2>
        <button type="button" onClick={onCsv} className="link">Save all {number(all)} as CSV</button>
      </div>
      {LEVELS.map(({ level, title, mark }) => {
        const mine = problems.filter((p) => p.level === level);
        return mine.length > 0 && (
          <div key={level} className="mt-4">
            <h3 className={`text-[13px] font-medium ${mark}`}>{title}</h3>
            <ul className="list mt-1">
              {mine.map((p) => (
                <li key={p.kind}>
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-baseline gap-3 py-2 hover:bg-wash [&::-webkit-details-marker]:hidden">
                      <span aria-hidden className="mono w-3 shrink-0 text-dim group-open:rotate-90">›</span>
                      <span className="min-w-0 flex-1"><span className="text-ink">{p.title}.</span> <span className="text-dim">{p.done}</span></span>
                      <span className="link shrink-0 text-dim group-open:hidden">Show</span><span className="link hidden shrink-0 text-dim group-open:inline">Hide</span>
                    </summary>
                    <div className="pb-3 sm:pl-6"><Cases cases={cases[p.kind] ?? []} count={p.count} what="What it says" done={p.done} onMore={(upTo) => onMore(p.kind, upTo)} /></div>
                  </details>
                  {p.kind === 'unknown_status' && <Words problem={p} statuses={statuses} disabled={disabled} onStatus={onStatus} />}
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

const MORE = 200;

/** One line for each: which ticket, where in the file, what it says, what is done. */
function Cases({ cases, count, what, done, onMore }: { cases: Case[]; count: number; what: string; done?: string; onMore?: (upTo: number) => void }) {
  const [open, setOpen] = useState(50);
  const shown = cases.slice(0, open);
  const [tickets, places, ends] = [shown.some((c) => c.ticket), shown.some((c) => c.where), shown.some((c) => c.done && c.done !== done)];
  const left = count - shown.length;
  return (
    <div className="mt-1.5">
      <div className="max-h-[26rem] overflow-auto">
        <table className="grid-table">
          <thead><tr>{tickets && <th>Ticket</th>}<th className="w-full">{what}</th>{ends && <th>What is done</th>}{places && <th className="max-sm:hidden">Where</th>}</tr></thead>
          <tbody>
            {shown.map((c, i) => (
              <tr key={i}>
                {tickets && <td className="mono whitespace-nowrap">{c.ticket && `#${c.ticket}`}</td>}
                <td dir="auto" className="text-ink [overflow-wrap:anywhere]">{c.text}{c.where && <span dir="ltr" className="mono block text-dim sm:hidden">{c.where}</span>}</td>
                {ends && <td className="min-w-40 sm:whitespace-nowrap">{c.done}</td>}
                {places && <td className="mono whitespace-nowrap text-dim max-sm:hidden">{c.where}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {left > 0 && (cases.length > open || onMore) && (
        <button type="button" onClick={() => { setOpen(open + MORE); onMore?.(open + MORE); }} className="link mt-2">Show {number(Math.min(MORE, left))} more of {number(left)}</button>
      )}
    </div>
  );
}

/** What a word of theirs means here only a person can know. */
function Words({ problem: p, statuses, disabled, onStatus }: { problem: Problem; statuses: Record<string, Status>; disabled: boolean; onStatus: (word: string, status: Status) => void }) {
  return (
    <ul className="space-y-1.5 pb-3 sm:pl-6">
      {p.values?.map(([word, n]) => (
        <li key={word}>
          <label className="flex flex-wrap items-center gap-2">
            <span className="mono text-ink">{word}</span><span className="text-dim">{number(n)}</span> comes in as
            <select disabled={disabled} value={statuses[word] ?? 'open'} onChange={(e) => onStatus(word, e.target.value as Status)} className="input !h-[30px] !w-auto">
              {STATUSES.map((s) => <option key={s} value={s}>{STATUS_NAME[s]}</option>)}
            </select>
          </label>
        </li>
      ))}
    </ul>
  );
}

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });

/** The first tickets as the inbox will show them, to see at a glance whether the text and the names are right. */
export function Preview({ tickets, total, title }: { tickets: PreviewTicket[]; total: number; title?: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!tickets.length) return null;
  const shown = tickets.find((t) => t.id === picked) ?? tickets[0];
  return (
    <section>
      <h2>{title ?? 'The tickets'}{total > tickets.length && <span className="font-normal text-dim"> the first {tickets.length} of {number(total)}</span>}</h2>
      <div className="grid border-y border-ink md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ul className="max-h-[34rem] overflow-y-auto border-hair max-md:max-h-72 max-md:border-b md:border-r">
          {tickets.map((t) => (
            <li key={t.id}>
              <button type="button" aria-pressed={t.id === shown.id} onClick={() => setPicked(t.id)} className={`block w-full border-b border-hair px-3 py-2 text-left ${t.id === shown.id ? 'bg-wash' : 'hover:bg-wash'}`}>
                <span className="flex items-baseline justify-between gap-3"><span className="truncate" dir="auto">{t.requester}</span><span className="mono shrink-0 text-dim">{when(t.at)}</span></span>
                <span className="block truncate font-medium text-ink" dir="auto">{t.subject}</span>
                <span className="block truncate text-dim" dir="auto">{t.snippet || 'No text in this export'}</span>
              </button>
            </li>
          ))}
        </ul>
        <article className="max-h-[34rem] overflow-y-auto px-4 py-3">
          <h3 className="text-[16px] font-semibold text-ink" dir="auto">{shown.subject}</h3>
          <p className="mono mt-0.5 text-dim">#{shown.number} · {STATUS_NAME[shown.status]} · {shown.priority} · {shown.assignee ?? 'nobody has it'}</p>
          {shown.messages.map((m) => (
            <div key={m.id} className={`mt-4 border-l-2 pl-3 ${m.type === 'note' ? 'border-wait' : m.staff ? 'border-ink' : 'border-hair'}`}>
              <p className="flex items-baseline justify-between gap-3"><span className="font-medium text-ink" dir="auto">{m.from}{m.type === 'note' && <span className="font-normal text-wait"> internal note</span>}</span><span className="mono shrink-0 text-dim">{when(m.createdAt)}</span></p>
              <p className="mt-0.5 whitespace-pre-wrap [overflow-wrap:anywhere]" dir="auto">{m.body}</p>
              {m.attachments?.map((a, i) => <Attached key={i} {...a} />)}
            </div>
          ))}
          {shown.more > 0 && <p className="mt-4 text-dim">and {plural(shown.more, 'more message', 'more messages')}</p>}
        </article>
      </div>
    </section>
  );
}

export function People({ people, team, disabled, onChange }: { people: Teammate[]; team: Record<string, boolean>; disabled: boolean; onChange: (team: Record<string, boolean>) => void }) {
  const [all, setAll] = useState(false);
  if (!people.length) return null;
  const shown = all ? people : people.slice(0, 12);
  return (
    <section>
      <h2>Who works with you?</h2>
      <p className="!mt-0.5 text-dim">Teammates can have tickets. Everybody else comes in as a customer.</p>
      <ul className="list sm:columns-2 sm:gap-x-10">
        {shown.map((p) => (
          <li key={p.id} className="break-inside-avoid !border-0">
            <label className="flex cursor-pointer items-baseline gap-3 py-1.5">
              <input type="checkbox" disabled={disabled} checked={team[p.id] ?? p.team} onChange={(e) => onChange({ ...team, [p.id]: e.target.checked })} className="check translate-y-0.5" />
              <span className="min-w-0"><span className="font-medium text-ink">{p.name}</span> <span className="mono break-all text-dim">{p.email}</span><span className="block text-[13px] text-dim">{p.why}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {people.length > shown.length && <button type="button" onClick={() => setAll(true)} className="link mt-2">Show all {people.length}</button>}
    </section>
  );
}

const FIELD_NAME: Record<Field, string> = {
  id: 'Ticket number', number: 'Shown number', subject: 'Subject', body: 'Message', status: 'Status', priority: 'Priority', requesterName: 'Customer name', requesterEmail: 'Customer e-mail', company: 'Company', assignee: 'Assigned to', assigneeEmail: 'Assigned to, e-mail',
  tags: 'Tags', createdAt: 'Created', updatedAt: 'Last changed', channel: 'Channel', author: 'Author of the message', authorEmail: 'Author, e-mail', messageAt: 'Date of the message', messageId: 'Message number', direction: 'In or out', private: 'Internal note?', personId: 'Customer number', phone: 'Phone', plan: 'Plan', category: 'Category',
};
const KIND_NAME: Record<TableKind, string> = { tickets: 'tickets', customers: 'customers', articles: 'help articles' };

/** What each column of a spreadsheet is, and what its dates mean. */
export function Columns({ table, disabled, onChange }: { table: Table; disabled: boolean; onChange: (change: TableChoice) => void }) {
  const set = (i: number, field: Field | null) => onChange({ columns: table.columns.map((c, j) => (j === i ? field : c === field ? null : c)) });
  const select = 'input !inline-block !h-[30px] !w-auto max-w-full !font-normal';
  return (
    <section>
      <h2 className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="break-all">{table.file}</span><span className="font-normal text-text">is a list of</span>
        <select disabled={disabled} aria-label="Kind of list" value={table.kind} onChange={(e) => onChange({ kind: e.target.value as TableKind })} className={select}>
          {(Object.keys(KIND_NAME) as TableKind[]).map((k) => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
        </select>
        {table.zone && (
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1.5 font-normal text-text">Its dates are in the time of
            <select disabled={disabled} value={table.zone} onChange={(e) => onChange({ zone: e.target.value })} className={select}>
              {[...new Set([table.zone, Intl.DateTimeFormat().resolvedOptions().timeZone, 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((z) => <option key={z}>{z}</option>)}
            </select>
          </label>
        )}
        {table.dayFirst !== undefined && (
          <label className="flex items-center gap-2 font-normal text-text">03/04 is
            <select disabled={disabled} value={String(table.dayFirst)} onChange={(e) => onChange({ dayFirst: e.target.value === 'true' })} className={select}>
              <option value="true">3 April</option><option value="false">March 4</option>
            </select>
          </label>
        )}
      </h2>
      <div className="overflow-x-auto border-y border-ink">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              {table.headers.map((h, i) => (
                <th key={i} className="border-r border-hair px-3 py-2 align-top font-normal last:border-r-0">
                  <span className="mono block max-w-48 truncate text-dim">{h || `Column ${i + 1}`}</span>
                  <select
                    disabled={disabled} aria-label={`Column ${h}`} value={table.columns[i] ?? ''} onChange={(e) => set(i, (e.target.value || null) as Field | null)}
                    className={`input mt-1 !h-[30px] !w-40 !px-1.5 ${table.columns[i] ? '!border-ink font-medium' : '!text-dim'}`}
                  >
                    <option value="">Leave out</option>
                    {FIELDS.map((f) => <option key={f} value={f}>{FIELD_NAME[f]}</option>)}
                  </select>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.sample.slice(0, 4).map((row, r) => (
              <tr key={r} className="border-t border-hair">
                {table.headers.map((_, i) => <td key={i} dir="auto" className={`max-w-48 truncate border-r border-hair px-3 py-1.5 last:border-r-0 ${table.columns[i] ? '' : 'text-dim'}`}>{row[i]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
