'use client';

import { useState } from 'react';
import { FIELDS, type Counts, type Field, type Problem, type ReadOptions, type Table, type TableKind, type Teammate } from '@/lib/import/types';
import { STATUSES, type Status } from '@/lib/desk/types';
import type { PreviewTicket } from './worker';

export const number = (n: number): string => n.toLocaleString('en-US');
export const plural = (n: number, one: string, many = `${one}s`): string => `${number(n)} ${n === 1 ? one : many}`;
const STATUS_NAME: Record<string, string> = { open: 'Open', pending: 'Pending', on_hold: 'On hold', solved: 'Solved', closed: 'Closed' };

export function Numbers({ counts }: { counts: Counts }) {
  const all: Array<[number, string, string]> = [
    [counts.tickets, 'ticket', 'tickets'], [counts.messages, 'message', 'messages'], [counts.customers, 'customer', 'customers'], [counts.organizations, 'company', 'companies'], [counts.team, 'teammate', 'teammates'], [counts.articles, 'article', 'articles'],
  ];
  return (
    <dl className="mt-6 grid grid-cols-3 gap-y-4 sm:flex sm:flex-wrap sm:gap-x-10">
      {all.filter(([n], i) => n > 0 || i < 3).map(([n, one, many]) => (
        <div key={one} className="flex flex-col-reverse">
          <dt className="text-sm text-zinc-600">{n === 1 ? one : many}</dt>
          <dd className="font-mono text-2xl font-bold tabular-nums sm:text-3xl">{number(n)}</dd>
        </div>
      ))}
    </dl>
  );
}

const LEVELS: Array<{ level: Problem['level']; title: string; mark: string }> = [
  { level: 'lost', title: 'Does not come in', mark: 'border-red-600' },
  { level: 'changed', title: 'Comes in mended', mark: 'border-amber-500' },
  { level: 'info', title: 'Good to know', mark: 'border-zinc-300' },
];

export function Problems({ problems, options, disabled, onChange }: { problems: Problem[]; options: ReadOptions; disabled: boolean; onChange: (change: ReadOptions) => void }) {
  if (!problems.length) return <p className="mt-10 border-l-4 border-emerald-600 pl-4">Nothing is wrong with this export.</p>;
  return (
    <section className="mt-10 space-y-6">
      {LEVELS.map(({ level, title, mark }) => {
        const mine = problems.filter((p) => p.level === level);
        return mine.length > 0 && (
          <div key={level} className={`border-l-4 pl-4 ${mark}`}>
            <h2 className="font-bold">{title}</h2>
            <ul>
              {mine.map((p) => (
                <li key={p.kind} className="mt-1.5">
                  <details>
                    <summary className="cursor-pointer list-none marker:hidden hover:underline hover:underline-offset-4 [&::-webkit-details-marker]:hidden">{p.title}. <span className="text-zinc-600">{p.done}</span></summary>
                    {p.example && <p className="mb-2 mt-1 font-mono text-xs text-zinc-600 [overflow-wrap:anywhere]" dir="auto">{p.example}</p>}
                  </details>
                  <Decision problem={p} options={options} disabled={disabled} onChange={onChange} />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

const PICK = 'border border-zinc-400 bg-white px-2 py-1';

/** Where only a person can know: what a status means, which clock a date was read from. */
function Decision({ problem: p, options, disabled, onChange }: { problem: Problem; options: ReadOptions; disabled: boolean; onChange: (change: ReadOptions) => void }) {
  if (p.kind === 'unknown_status') {
    return (
      <ul className="mb-3 mt-2 space-y-2 text-sm">
        {p.values?.map(([value, n]) => (
          <li key={value}>
            <label className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{value}</span><span className="text-zinc-500">({number(n)})</span> comes in as
              <select disabled={disabled} value={options.statuses?.[value] ?? 'open'} onChange={(e) => onChange({ statuses: { ...options.statuses, [value]: e.target.value as Status } })} className={PICK}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_NAME[s]}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
    );
  }
  if (p.kind === 'no_zone') {
    return (
      <label className="mb-3 mt-2 flex items-center gap-2 text-sm">Time zone
        <select disabled={disabled} value={options.zone} onChange={(e) => onChange({ zone: e.target.value })} className={`max-w-60 ${PICK}`}>
          {[...new Set([options.zone ?? 'UTC', 'UTC', ...Intl.supportedValuesOf('timeZone')])].map((z) => <option key={z}>{z}</option>)}
        </select>
      </label>
    );
  }
  if (p.kind === 'day_or_month') {
    return (
      <label className="mb-3 mt-2 flex items-center gap-2 text-sm">03/04 is
        <select disabled={disabled} value={String(options.dayFirst ?? !options.zone?.startsWith('America/'))} onChange={(e) => onChange({ dayFirst: e.target.value === 'true' })} className={PICK}>
          <option value="true">3 April</option><option value="false">March 4</option>
        </select>
      </label>
    );
  }
  return null;
}

const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });

/** The first tickets as the inbox will show them, to see at a glance whether the text and the names are right. */
export function Preview({ tickets, total }: { tickets: PreviewTicket[]; total: number }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!tickets.length) return null;
  const shown = tickets.find((t) => t.id === picked) ?? tickets[0];
  return (
    <section className="mt-10">
      <h2 className="font-bold">{total > tickets.length ? `The first ${tickets.length} tickets` : 'The tickets'}</h2>
      <div className="mt-3 grid border-y border-zinc-950 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <ul className="max-h-[34rem] overflow-y-auto border-zinc-950 max-md:max-h-72 max-md:border-b md:border-r">
          {tickets.map((t) => (
            <li key={t.id}>
              <button type="button" aria-pressed={t.id === shown.id} onClick={() => setPicked(t.id)} className={`block w-full border-b border-zinc-200 px-3 py-2.5 text-left ${t.id === shown.id ? 'bg-zinc-100' : 'hover:bg-zinc-50'}`}>
                <span className="flex items-baseline justify-between gap-3 text-sm"><span className="truncate" dir="auto">{t.requester}</span><span className="shrink-0 font-mono text-xs text-zinc-500">{when(t.at)}</span></span>
                <span className="block truncate font-bold" dir="auto">{t.subject}</span>
                <span className="block truncate text-sm text-zinc-600" dir="auto">{t.snippet || 'No text in this export'}</span>
              </button>
            </li>
          ))}
        </ul>
        <article className="max-h-[34rem] overflow-y-auto px-4 py-4">
          <h3 className="text-lg font-bold" dir="auto">{shown.subject}</h3>
          <p className="mt-1 font-mono text-xs text-zinc-600">#{shown.number} · {STATUS_NAME[shown.status]} · {shown.priority} · {shown.assignee ?? 'nobody has it'}</p>
          {shown.messages.map((m) => (
            <div key={m.id} className={`mt-4 border-l-4 pl-3 ${m.type === 'note' ? 'border-amber-500' : m.staff ? 'border-zinc-950' : 'border-zinc-300'}`}>
              <p className="flex items-baseline justify-between gap-3 text-sm"><span className="font-bold" dir="auto">{m.from}{m.type === 'note' && <span className="font-normal text-amber-700"> internal note</span>}</span><span className="shrink-0 font-mono text-xs text-zinc-500">{when(m.createdAt)}</span></p>
              <p className="mt-1 whitespace-pre-wrap text-sm [overflow-wrap:anywhere]" dir="auto">{m.body}</p>
              {m.attachments?.map((a, i) => <p key={i} className="mt-1 truncate font-mono text-xs">{a.url ? <a href={a.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">{a.name}</a> : a.name}</p>)}
            </div>
          ))}
          {shown.more > 0 && <p className="mt-4 text-sm text-zinc-600">and {plural(shown.more, 'more message', 'more messages')}</p>}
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
    <section className="mt-10">
      <h2 className="font-bold">Who works with you?</h2>
      <p className="mt-1 text-sm text-zinc-700">Teammates can have tickets. Everybody else comes in as a customer.</p>
      <ul className="mt-3 border-y border-zinc-200 sm:columns-2 sm:gap-x-10">
        {shown.map((p) => (
          <li key={p.id} className="break-inside-avoid">
            <label className="flex cursor-pointer items-baseline gap-3 py-2">
              <input type="checkbox" disabled={disabled} checked={team[p.id] ?? p.team} onChange={(e) => onChange({ ...team, [p.id]: e.target.checked })} className="h-4 w-4 shrink-0 translate-y-0.5 accent-zinc-950" />
              <span className="min-w-0"><span className="font-bold">{p.name}</span> <span className="break-all font-mono text-xs text-zinc-600">{p.email}</span><span className="block text-xs text-zinc-500">{p.why}</span></span>
            </label>
          </li>
        ))}
      </ul>
      {people.length > shown.length && <button type="button" onClick={() => setAll(true)} className="mt-2 text-sm underline underline-offset-4">Show all {people.length}</button>}
    </section>
  );
}

const FIELD_NAME: Record<Field, string> = {
  id: 'Ticket number', number: 'Shown number', subject: 'Subject', body: 'Message', status: 'Status', priority: 'Priority', requesterName: 'Customer name', requesterEmail: 'Customer e-mail', company: 'Company', assignee: 'Assigned to', assigneeEmail: 'Assigned to, e-mail',
  tags: 'Tags', createdAt: 'Created', updatedAt: 'Last changed', channel: 'Channel', author: 'Author of the message', authorEmail: 'Author, e-mail', messageAt: 'Date of the message', messageId: 'Message number', direction: 'In or out', private: 'Internal note?', personId: 'Customer number', phone: 'Phone', plan: 'Plan', category: 'Category',
};
const KIND_NAME: Record<TableKind, string> = { tickets: 'tickets', customers: 'customers', articles: 'help articles' };

/** What each column of a spreadsheet is. */
export function Columns({ table, disabled, onChange }: { table: Table; disabled: boolean; onChange: (change: { kind?: TableKind; columns?: Array<Field | null> }) => void }) {
  const set = (i: number, field: Field | null) => onChange({ columns: table.columns.map((c, j) => (j === i ? field : c === field ? null : c)) });
  return (
    <section className="mt-10">
      <h2 className="flex flex-wrap items-center gap-2 font-bold">
        <span className="break-all">{table.file}</span><span className="font-normal">is a list of</span>
        <select disabled={disabled} aria-label="Kind of list" value={table.kind} onChange={(e) => onChange({ kind: e.target.value as TableKind })} className="border border-zinc-400 bg-white px-2 py-1 font-normal">
          {(Object.keys(KIND_NAME) as TableKind[]).map((k) => <option key={k} value={k}>{KIND_NAME[k]}</option>)}
        </select>
      </h2>
      <div className="mt-3 overflow-x-auto border-y border-zinc-950">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr>
              {table.headers.map((h, i) => (
                <th key={i} className="border-r border-zinc-200 px-3 py-2 align-top font-normal last:border-r-0">
                  <span className="block max-w-48 truncate font-mono text-xs text-zinc-500">{h || `Column ${i + 1}`}</span>
                  <select
                    disabled={disabled} aria-label={`Column ${h}`} value={table.columns[i] ?? ''} onChange={(e) => set(i, (e.target.value || null) as Field | null)}
                    className={`mt-1 w-40 border bg-white px-1.5 py-1 ${table.columns[i] ? 'border-zinc-950 font-bold' : 'border-zinc-300 text-zinc-500'}`}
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
              <tr key={r} className="border-t border-zinc-200">
                {table.headers.map((_, i) => <td key={i} dir="auto" className={`max-w-48 truncate border-r border-zinc-200 px-3 py-1.5 last:border-r-0 ${table.columns[i] ? '' : 'text-zinc-400'}`}>{row[i]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
