'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Source } from '@/lib/import/archive';
import type { Choice, ImportRecord, Progress, ReadOptions, UndoResult } from '@/lib/import/types';
import { Columns, Numbers, People, Preview, Problems, number, plural } from './parts';
import type { Ask, Chosen, Summary, Tell } from './worker';

/** Where the export is found in each helpdesk today. */
const HELPDESKS: Array<{ name: string; how: string; url: string }> = [
  { name: 'Zendesk', how: 'Admin Center > Account > Tools > Reports > Export, as JSON. A view as CSV works too, without the conversations.', url: 'https://support.zendesk.com/hc/en-us/articles/4408886165402' },
  { name: 'Freshdesk', how: 'Admin > Account > Account details > Export data.', url: 'https://support.freshdesk.com/support/solutions/articles/225487' },
  { name: 'Intercom', how: 'Settings > Data > Imports & exports > Export data, for whole conversations.', url: 'https://www.intercom.com/help/en/articles/7029721-export-conversations-data-to-cloud-storage' },
  { name: 'Help Scout', how: 'Reports > Export gives the list. Whole conversations come from its API.', url: 'https://docs.helpscout.com/article/849-export-reporting-data' },
  { name: 'Gorgias', how: 'Open a view, tick the tickets, then ⋮ > Export tickets.', url: 'https://docs.gorgias.com/en-US/export-tickets-404844' },
  { name: 'Front', how: 'Analytics > a report > ⋮ > Export data > Messages.', url: 'https://help.front.com/en/articles/2093' },
];

type Step =
  | { at: 'start'; error?: string }
  | { at: 'reading'; progress: Progress | null }
  | { at: 'read' }
  | { at: 'sending'; done: number; writing: boolean }
  | { at: 'done'; record: ImportRecord };

const DAY = 86_400_000;
const SINCE: Array<[string, number]> = [['Any time', 0], ['Last 30 days', 30], ['Last 6 months', 183], ['Last 12 months', 365], ['Last 2 years', 730]];
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Everything in a dropped folder as well. */
async function dropped(items: DataTransferItemList): Promise<Source[]> {
  const found: Source[] = [];
  const walk = async (entry: FileSystemEntry, path: string): Promise<void> => {
    if (entry.isFile) {
      found.push({ name: path + entry.name, blob: await new Promise<File>((done, fail) => (entry as FileSystemFileEntry).file(done, fail)) });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((done, fail) => reader.readEntries(done, fail));
      if (!some.length) return;
      for (const e of some) await walk(e, `${path}${entry.name}/`);
    }
  };
  // The list is gone after the first wait.
  const given = [...items].filter((i) => i.kind === 'file').map((i) => ({ entry: i.webkitGetAsEntry(), file: i.getAsFile() }));
  for (const { entry, file } of given) {
    if (entry) await walk(entry, '');
    else if (file) found.push({ name: file.name, blob: file });
  }
  return found.filter((f) => !/(^|\/)(\.DS_Store|Thumbs\.db)$/.test(f.name));
}

/** Out of the sample desk; its cookie would otherwise come along. */
function Leave({ to, children }: { to: string; children: string }) {
  return (
    <form method="post" action="/try/leave" className="contents">
      <input type="hidden" name="to" value={to} />
      <button type="submit" className="bg-zinc-950 px-5 py-2.5 font-bold text-white hover:bg-zinc-700">{children}</button>
    </form>
  );
}

/** `sample`: somebody at the sample desk, with or without a desk of their own. They can see what would come in. */
export default function Import({ sample }: { sample: 'home' | 'visitor' | null }) {
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<Source[]>([]);
  const [options, setOptions] = useState<ReadOptions>({});
  const worker = useRef<Worker | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const stop = useCallback(() => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => stop, [stop]);

  const ask = useCallback((message: Ask) => {
    if (!worker.current) {
      worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.current.onmessage = ({ data }: MessageEvent<Tell>) => {
        if (data.type === 'progress') setStep({ at: 'reading', progress: data.progress });
        else if (data.type === 'read') { setSummary(data.summary); setStep({ at: 'read' }); }
        else if (data.type === 'chosen') setChosen(data.chosen);
        else if (data.type === 'sending') setStep({ at: 'sending', done: data.done, writing: false });
        else if (data.type === 'writing') setStep({ at: 'sending', done: 1, writing: true });
        else if (data.type === 'done') {
          // Straight to work, unless there is something to say.
          if (data.record.added + data.record.updated > 0) window.location.assign('/tickets');
          else setStep({ at: 'done', record: data.record });
        } else { setError(data.error); setStep((s) => (s.at === 'sending' ? { at: 'read' } : { at: 'start', error: data.error })); }
      };
      worker.current.onerror = () => { stop(); setStep({ at: 'start', error: 'This file is too much for the browser. Use the terminal: cliaas import FILE' }); };
    }
    worker.current.postMessage(message);
  }, [stop]);

  const read = (from: Source[], how: ReadOptions) => {
    setFiles(from);
    setOptions(how);
    setError(null);
    setStep({ at: 'reading', progress: null });
    ask({ type: 'read', files: from, options: how });
  };
  const again = (change: ReadOptions) => read(files, { ...options, ...change });

  const open = (found: Source[]) => {
    if (!found.length) return;
    stop();
    setSummary(null);
    setChosen(null);
    setChoice({});
    read(found, { zone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  };
  const restart = () => { stop(); setSummary(null); setChosen(null); setChoice({}); setStep({ at: 'start' }); };

  useEffect(() => { if (summary) ask({ type: 'choose', choice }); }, [summary, choice, ask]);

  const busy = step.at === 'sending';
  const tickets = chosen?.counts.tickets ?? 0;
  const something = chosen ? tickets + chosen.counts.customers + chosen.counts.articles : 0;
  const what = tickets ? plural(tickets, 'ticket') : chosen?.counts.customers ? plural(chosen.counts.customers, 'customer') : chosen?.counts.articles ? plural(chosen.counts.articles, 'article') : '';

  return (
    <div
      className="min-h-full bg-white text-zinc-950"
      onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void dropped(e.dataTransfer.items).then(open); }}
    >
      <input ref={picker} type="file" multiple hidden onChange={(e) => { open([...(e.target.files ?? [])].map((f) => ({ name: f.name, blob: f }))); e.target.value = ''; }} />
      <div className="mx-auto max-w-5xl px-4 pb-32 pt-16 sm:px-8 sm:pt-12">
        <h1 className="text-2xl font-bold">Import</h1>

        {(step.at === 'start' || step.at === 'done') && (
          <>
            {step.at === 'done' && (
              <p role="status" className="mt-6 border-l-4 border-emerald-600 pl-4 text-lg">
                Nothing new. {step.record.unchanged ? `${plural(step.record.unchanged, 'ticket is', 'tickets are')} here already, just as in the export.` : ''} <Link href="/tickets" className="font-bold underline underline-offset-4">Open the inbox</Link>
              </p>
            )}
            {step.at === 'start' && step.error && <p role="alert" className="mt-6 border-l-4 border-red-600 pl-4">{step.error}</p>}
            <button
              type="button" onClick={() => picker.current?.click()}
              className={`mt-6 flex w-full flex-col items-center justify-center gap-4 border-2 border-dashed px-6 py-16 text-center sm:py-24 ${over ? 'border-zinc-950 bg-zinc-100' : 'border-zinc-400 hover:border-zinc-950'}`}
            >
              <span className="text-xl font-bold sm:text-2xl">Drop your export here</span>
              <span className="bg-zinc-950 px-5 py-2.5 font-bold text-white">Choose files</span>
              <span className="max-w-md text-sm text-zinc-600">Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front, or any CSV or Excel file. Zipped is fine.</span>
            </button>
            <p className="mt-3 text-sm text-zinc-600">It is read here in your browser. Nothing is sent until you press Import.</p>

            {!sample && <Earlier key={step.at} />}

            <h2 className="mt-12 font-bold">Where to get the export</h2>
            <dl className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
              {HELPDESKS.map((h) => (
                <div key={h.name} className="grid gap-x-6 gap-y-1 py-3 sm:grid-cols-[8rem_1fr_auto]">
                  <dt className="font-bold">{h.name}</dt>
                  <dd className="text-zinc-700">{h.how}</dd>
                  <dd><a href={h.url} target="_blank" rel="noreferrer" className="underline underline-offset-4">Help page</a></dd>
                </div>
              ))}
            </dl>
            {!sample && <p className="mt-6 text-sm text-zinc-700">Still working in the other helpdesk? <Link href="/settings" className="font-bold underline underline-offset-4">Connect it</Link> to keep both in step.</p>}
          </>
        )}

        {step.at === 'reading' && (
          <div className="mt-6" role="status">
            <Bar done={step.progress?.done ?? 0} />
            <div className="mt-3 flex items-baseline justify-between gap-6 font-mono text-sm">
              <span className="min-w-0 truncate text-zinc-600">{step.progress?.file ?? files[0]?.name}</span>
              <span className="shrink-0">{plural(step.progress?.tickets ?? 0, 'ticket')}, {plural(step.progress?.messages ?? 0, 'message')}</span>
            </div>
            <button type="button" onClick={restart} className="mt-6 underline underline-offset-4">Stop</button>
          </div>
        )}

        {(step.at === 'read' || step.at === 'sending') && summary && (
          <>
            <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <p className="min-w-0 text-zinc-700">
                {summary.from ? <span className="font-bold text-zinc-950">{summary.from}</span> : 'Nothing recognised'}
                {summary.oldest && summary.newest && <span>, {day(summary.oldest)} to {day(summary.newest)}</span>}
                <span className="block truncate font-mono text-xs text-zinc-500">{files.map((f) => f.name).slice(0, 4).join(', ')}{files.length > 4 ? ` and ${files.length - 4} more` : ''}</span>
              </p>
              <button type="button" disabled={busy} onClick={restart} className="text-sm underline underline-offset-4">Another file</button>
            </div>

            <Numbers counts={chosen?.counts ?? summary.counts} />

            {something > 0 || summary.counts.tickets > 0 ? (
              <div className="sticky bottom-0 z-10 -mx-4 mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 border-y-2 border-zinc-950 bg-white px-4 py-4 sm:static sm:mx-0 sm:px-0">
                {summary.counts.tickets > 0 && (
                  <>
                    <div role="radiogroup" aria-label="Which tickets" className="flex border border-zinc-950 text-sm">
                      {[false, true].map((onlyOpen) => (
                        <button
                          key={String(onlyOpen)} type="button" role="radio" aria-checked={!!choice.onlyOpen === onlyOpen} disabled={busy} onClick={() => setChoice({ ...choice, onlyOpen })}
                          className={`px-3 py-2 ${!!choice.onlyOpen === onlyOpen ? 'bg-zinc-950 text-white' : 'bg-white'}`}
                        >{onlyOpen ? `Only open (${number(summary.open)})` : 'All tickets'}</button>
                      ))}
                    </div>
                    <select
                      aria-label="Active since" disabled={busy} className="border border-zinc-950 bg-white px-3 py-2 text-sm"
                      onChange={(e) => setChoice({ ...choice, since: Number(e.target.value) ? new Date(Date.now() - Number(e.target.value) * DAY).toISOString() : undefined })}
                    >
                      {SINCE.map(([label, days]) => <option key={days} value={days}>{label}</option>)}
                    </select>
                  </>
                )}
                {sample ? (
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:ml-auto">
                    <span>This is the sample desk.</span>
                    {sample === 'home' ? <Leave to="/import">Import into my own</Leave> : <><Leave to="/sign-up">Sign up to import</Leave><a href="https://github.com/discordwell/CLIaaS" className="underline underline-offset-4">or run it yourself</a></>}
                  </div>
                ) : (
                  <button
                    type="button" disabled={busy || !chosen || something === 0} onClick={() => ask({ type: 'send', choice })}
                    className="w-full bg-zinc-950 px-6 py-3 text-lg font-bold text-white hover:bg-zinc-700 disabled:bg-zinc-400 sm:ml-auto sm:w-auto"
                  >
                    {busy ? (step.writing ? 'Writing…' : 'Sending…') : something ? `Import ${what}` : 'No ticket fits'}
                  </button>
                )}
                {busy && <div className="basis-full"><Bar done={step.writing ? 1 : step.done * 0.9} /></div>}
              </div>
            ) : (
              <p className="mt-6 border-l-4 border-red-600 pl-4">There is nothing in here that this program can take in.</p>
            )}
            {error && <p role="alert" className="mt-4 border-l-4 border-red-600 pl-4">{error}</p>}

            {summary.tables.map((t) => <Columns key={t.file} table={t} disabled={busy} onChange={(change) => again({ tables: { ...options.tables, [t.file]: { ...options.tables?.[t.file], ...change } } })} />)}
            <Problems problems={summary.problems} options={options} disabled={busy} onChange={again} />
            <Preview tickets={chosen?.preview ?? []} total={tickets} />
            <People people={summary.people} team={choice.team ?? {}} disabled={busy} onChange={(team) => setChoice({ ...choice, team })} />
          </>
        )}
      </div>
    </div>
  );
}

function Bar({ done }: { done: number }) {
  return <div className="h-2 w-full bg-zinc-200" role="progressbar" aria-valuenow={Math.round(done * 100)}><div className="h-full bg-emerald-600 transition-[width] duration-200" style={{ width: `${Math.max(2, done * 100)}%` }} /></div>;
}

/** What was imported before, and the way back. */
function Earlier() {
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [refused, setRefused] = useState<{ name: string; result: Extract<UndoResult, { ok: false }> } | null>(null);
  const load = useCallback(async () => {
    const response = await fetch('/api/import');
    if (response.ok) setImports(((await response.json()) as { imports: ImportRecord[] }).imports);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const takeOut = async (name: string, keep: boolean) => {
    setAsking(name);
    const response = await fetch(`/api/import/${name}${keep ? '?keep=worked' : ''}`, { method: 'DELETE' });
    const result = (await response.json().catch(() => ({ ok: false, code: 'not_found', error: 'That did not work. Nothing was changed.' }))) as UndoResult;
    setAsking(null);
    setSure(null);
    setRefused(result.ok ? null : { name, result: { ...result, error: result.error ?? 'That did not work. Nothing was changed.' } });
    if (result.ok) await load();
  };

  if (!imports.length) return null;
  return (
    <section className="mt-12">
      <h2 className="font-bold">Earlier imports</h2>
      <ul className="mt-3 divide-y divide-zinc-200 border-y border-zinc-200 text-sm">
        {imports.map((r) => (
          <li key={r.name} className="py-3">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <span className="font-bold">{r.from}</span>
              <span>{[r.added && `${plural(r.added, 'new ticket')}`, r.updated && `${number(r.updated)} updated`, !r.added && !r.updated && plural(r.counts.customers, 'customer')].filter(Boolean).join(', ')}</span>
              <span className="text-zinc-600">{new Date(r.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}, {r.by}</span>
              <button type="button" disabled={asking === r.name} onClick={() => (sure === r.name ? void takeOut(r.name, false) : setSure(r.name))} onBlur={() => setSure(null)} className={`ml-auto underline underline-offset-4 disabled:text-zinc-400 ${sure === r.name ? 'font-bold text-red-700' : ''}`}>
                {asking === r.name ? 'Taking out…' : sure === r.name ? `Yes, take out ${r.added + r.updated ? plural(r.added + r.updated, 'ticket') : 'this import'}` : 'Take out'}
              </button>
            </div>
            {refused?.name === r.name && (
              <div role="alert" className="mt-2 border-l-4 border-amber-500 pl-3">
                <p>{refused.result.error}{refused.result.tickets && ` #${refused.result.tickets.slice(0, 8).join(', #')}${refused.result.tickets.length > 8 ? ' and more' : ''}`}</p>
                {refused.result.code === 'worked_on' && (
                  <p className="mt-2 flex gap-4">
                    <button type="button" onClick={() => void takeOut(r.name, true)} className="font-bold underline underline-offset-4">{refused.result.tickets?.length === 1 ? 'Keep it' : 'Keep them'}, take out the other {number(r.added + r.updated - (refused.result.tickets?.length ?? 0))}</button>
                    <button type="button" onClick={() => setRefused(null)} className="underline underline-offset-4">Leave it</button>
                  </p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
