'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Imported } from '@/app/api/import/route';
import Page from '@/components/Page';
import type { Source } from '@/lib/import/archive';
import { decidedBefore } from '@/lib/import/merge';
import type { Replies } from '@/lib/import/replies';
import type { Choice, Decisions, ImportRecord, Progress, ReadOptions, UndoResult } from '@/lib/import/types';
import { HELPDESKS } from './helpdesks';
import { AsLastTime, Columns, Mails, Numbers, OnlyTheList, People, Preview, Problems, ReplySentence, WhatIsNew, number, plural, through } from './parts';
import type { Ask, Chosen, Summary, Tell } from './worker';

type Step =
  | { at: 'start'; error?: string }
  | { at: 'reading'; progress: Progress | null }
  | { at: 'read' }
  | { at: 'sending'; done: number; writing: boolean }
  | { at: 'done'; done: Imported };

const DAY = 86_400_000;
const SINCE: Array<[string, number]> = [['Any time', 0], ['Last 30 days', 30], ['Last 6 months', 183], ['Last 12 months', 365], ['Last 2 years', 730]];
const SILENCE: Record<number, string> = { 91: '3 months', 183: '6 months', 365: 'a year', 730: '2 years' };
const daysAgo = (days: number): string | undefined => (days ? new Date(Date.now() - days * DAY).toISOString() : undefined);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
const moment = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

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
      <button type="submit" className="btn btn-main">{children}</button>
    </form>
  );
}

/** `sample`: somebody at the sample desk, with or without a desk of their own. They can see what would come in. */
export default function Import({ sample, replies }: { sample: 'home' | 'visitor' | null; replies: Replies }) {
  const [step, setStep] = useState<Step>({ at: 'start' });
  const [summary, setSummary] = useState<Summary | null>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [choice, setChoice] = useState<Choice>({});
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [files, setFiles] = useState<Source[]>([]);
  const [options, setOptions] = useState<ReadOptions>({});
  const [before, setBefore] = useState<Decisions>({});
  const worker = useRef<Worker | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const stop = useCallback(() => { worker.current?.terminate(); worker.current = null; }, []);
  useEffect(() => stop, [stop]);

  const ask = useCallback((message: Ask) => {
    if (!worker.current) {
      worker.current = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      worker.current.onmessage = ({ data }: MessageEvent<Tell>) => {
        switch (data.type) {
          case 'progress': return setStep({ at: 'reading', progress: data.progress });
          case 'read': setSummary(data.summary); return setStep({ at: 'read' });
          case 'chosen': return setChosen(data.chosen);
          case 'cases': return setSummary((s) => s && { ...s, cases: { ...s.cases, [data.kind]: data.cases } });
          case 'csv': return save(data.csv, 'import-problems.csv');
          case 'sending': return setStep({ at: 'sending', done: data.done, writing: false });
          case 'writing': return setStep({ at: 'sending', done: 1, writing: true });
          case 'done': window.scrollTo(0, 0); return setStep({ at: 'done', done: data.done });
          case 'failed': setError(data.error); setStep((s) => (s.at === 'sending' ? { at: 'read' } : { at: 'start', error: data.error }));
        }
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
    ask({ type: 'read', files: from, options: how, compare: !sample });
  };
  const again = (change: ReadOptions) => read(files, { ...options, ...change });

  const open = async (found: Source[]) => {
    if (!found.length) return;
    stop();
    setSummary(null);
    setChosen(null);
    // What was decided for the last export from there holds for this one.
    const decided = sample ? {} : decidedBefore(await earlierImports());
    setBefore(decided);
    setChoice({ team: decided.team });
    read(found, { zone: Intl.DateTimeFormat().resolvedOptions().timeZone, statuses: decided.statuses, tables: decided.tables });
  };
  const restart = () => { stop(); setSummary(null); setChosen(null); setChoice({}); setStep({ at: 'start' }); };

  useEffect(() => { if (summary) ask({ type: 'choose', choice }); // eslint-disable-next-line react-hooks/exhaustive-deps -- more cases of a problem are no new choice
  }, [summary?.counts, choice, ask]);

  const busy = step.at === 'sending';
  const reviewing = (step.at === 'read' || busy) && summary;
  return (
    <div
      className="min-h-full"
      onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
      onDragLeave={(e) => { if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void dropped(e.dataTransfer.items).then(open); }}
    >
      <input ref={picker} type="file" multiple hidden onChange={(e) => { void open([...(e.target.files ?? [])].map((f) => ({ name: f.name, blob: f }))); e.target.value = ''; }} />
      <Page
        title="Import" {...(sample ? {} : { back: { href: '/settings', name: 'Settings' } })}
        actions={(reviewing || step.at === 'done') && <button type="button" disabled={busy} onClick={restart} className="btn">{step.at === 'done' ? 'Import another file' : 'Another file'}</button>}
      >
        {step.at === 'start' && (
          <>
            {step.error && <p role="alert" className="bad mt-4">{step.error}</p>}
            <button
              type="button" onClick={() => picker.current?.click()}
              className={`mt-5 flex w-full flex-col items-center justify-center gap-4 border border-dashed px-6 py-14 text-center sm:py-20 ${over ? 'border-ink bg-wash' : 'border-faint hover:border-ink'}`}
            >
              <span className="text-[18px] font-semibold text-ink">Drop your export here</span>
              <span className="btn btn-main">Choose files</span>
              <span className="max-w-md text-dim">Zendesk, Freshdesk, Intercom, Help Scout, Gorgias, Front, or any CSV or Excel file. Zipped is fine.</span>
            </button>
            <p className="mt-3 max-w-[68ch] text-dim">The file is read here in your browser, and you see what is in it before anything comes in. Importing mails nobody.</p>

            {!sample && <Earlier />}

            <section>
              <h2>Where to get the export</h2>
              <dl className="list">
                {HELPDESKS.map((h) => (
                  <div key={h.name} className="grid gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[8rem_1fr_auto]">
                    <dt className="font-medium text-ink">{h.name}</dt>
                    <dd>{h.how}</dd>
                    <dd><a href={h.url} target="_blank" rel="noreferrer" className="link">Help page</a></dd>
                  </div>
                ))}
              </dl>
              {!sample && <p className="mt-4 text-dim">Still working in the other helpdesk? <Link href="/settings/connections" className="link text-ink">Connect it</Link> to keep both in step.</p>}
            </section>
          </>
        )}

        {step.at === 'reading' && (
          <div className="mt-6" role="status">
            <Bar done={step.progress?.done ?? 0} />
            <div className="mono mt-3 flex items-baseline justify-between gap-6">
              <span className="min-w-0 truncate text-dim">{step.progress?.file ?? files[0]?.name}</span>
              <span className="shrink-0">{plural(step.progress?.tickets ?? 0, 'ticket')}, {plural(step.progress?.messages ?? 0, 'message')}</span>
            </div>
            <button type="button" onClick={restart} className="btn mt-5">Stop</button>
          </div>
        )}

        {reviewing && (
          <>
            <p className="mt-1 min-w-0">
              {summary.from && <span className="font-semibold text-ink">{summary.from}</span>}
              {summary.oldest && summary.newest && <span>, {day(summary.oldest)} to {day(summary.newest)}</span>}
              <span className="mono block truncate text-dim">{files.map((f) => f.name).slice(0, 4).join(', ')}{files.length > 4 ? ` and ${files.length - 4} more` : ''}</span>
            </p>
            {summary.nothing ? <p role="alert" className="mt-5 max-w-[68ch] border-l-2 border-late pl-3 text-[16px] text-ink">{summary.nothing}{summary.tables.some((t) => t.lacks) && ' If one of them is the subject, say so below.'}</p> : (
              <>
                <Numbers counts={chosen?.counts ?? summary.counts} />
                <OnlyTheList summary={summary} />
                <AsLastTime summary={summary} before={before} />
                {chosen?.news && <WhatIsNew news={chosen.news} />}
                {summary.counts.tickets > 0 && <div className="mt-5 flex flex-wrap items-center gap-3"><Part summary={summary} choice={choice} disabled={busy} onChange={setChoice} /></div>}
                <div className="max-sm:contents sm:mt-4 sm:flex sm:items-center sm:gap-10 sm:border-y sm:border-ink sm:py-4">
                  <Mails replies={replies} sources={summary.sources} sample={!!sample} />
                  <div className="z-10 max-sm:sticky max-sm:bottom-0 max-sm:-mx-4 max-sm:mt-4 max-sm:border-y max-sm:border-ink max-sm:bg-paper max-sm:px-4 max-sm:py-3 sm:ml-auto sm:shrink-0">
                    <Go sample={sample} step={step} chosen={chosen} onGo={() => { setError(null); ask({ type: 'send', choice }); }} />
                  </div>
                </div>
                {busy && <div className="mt-3"><Bar done={step.writing ? 1 : step.done * 0.9} /></div>}
                {error && <p role="alert" className="bad mt-3">{error}</p>}
              </>
            )}

            {summary.tables.map((t) => <Columns key={t.file} table={t} disabled={busy} onChange={(change) => again({ tables: { ...options.tables, [t.key]: { kind: t.kind, columns: t.columns, zone: t.zone ?? options.tables?.[t.key]?.zone, dayFirst: t.dayFirst ?? options.tables?.[t.key]?.dayFirst, ...change } } })} />)}
            <Problems
              problems={summary.problems} cases={summary.cases} empty={!!summary.nothing} statuses={options.statuses ?? {}} disabled={busy}
              onStatus={(word, status) => again({ statuses: { ...options.statuses, [word]: status } })} onMore={(kind, upTo) => ask({ type: 'cases', kind, upTo })} onCsv={() => ask({ type: 'csv' })}
            />
            <Preview tickets={chosen?.preview ?? []} title={chosen?.news?.unchanged ? 'What is new' : undefined} total={chosen?.news?.unchanged ? chosen.news.added + chosen.news.changed : chosen?.counts.tickets ?? 0} />
            <People people={summary.people} team={choice.team ?? {}} disabled={busy} onChange={(team) => setChoice({ ...choice, team })} />
          </>
        )}

        {step.at === 'done' && (
          <>
            <Done done={step.done} replies={replies} sources={summary?.sources ?? []} problems={summary?.problems.length ? () => ask({ type: 'csv' }) : undefined} />
            <Earlier />
          </>
        )}
      </Page>
    </div>
  );
}

function save(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

async function earlierImports(): Promise<ImportRecord[]> {
  const response = await fetch('/api/import').catch(() => null);
  return response?.ok ? ((await response.json()) as { imports: ImportRecord[] }).imports : [];
}

function Bar({ done }: { done: number }) {
  return <div className="h-1.5 w-full bg-wash" role="progressbar" aria-valuenow={Math.round(done * 100)}><div className="h-full bg-go transition-[width] duration-200" style={{ width: `${Math.max(2, done * 100)}%` }} /></div>;
}

/** Which of the tickets, and what becomes of those nobody has written on for a long time. */
function Part({ summary, choice, disabled, onChange }: { summary: Summary; choice: Choice; disabled: boolean; onChange: (choice: Choice) => void }) {
  const silent = summary.silent.filter(([, n]) => n > 0);
  return (
    <>
      <div role="radiogroup" aria-label="Which tickets" className="flex border border-ink">
        {[false, true].map((onlyOpen) => (
          <button
            key={String(onlyOpen)} type="button" role="radio" aria-checked={!!choice.onlyOpen === onlyOpen} disabled={disabled} onClick={() => onChange({ ...choice, onlyOpen })}
            className={`h-[32px] whitespace-nowrap px-3 text-[13.5px] max-sm:h-[38px] ${!!choice.onlyOpen === onlyOpen ? 'bg-ink font-semibold text-paper' : ''}`}
          >{onlyOpen ? `Only unfinished (${number(summary.open)})` : 'All tickets'}</button>
        ))}
      </div>
      <select aria-label="Active since" disabled={disabled} className="input !w-auto" onChange={(e) => onChange({ ...choice, since: daysAgo(Number(e.target.value)) })}>
        {SINCE.map(([label, days]) => <option key={days} value={days}>{label}</option>)}
      </select>
      {silent.length > 0 && (
        <select aria-label="Unfinished tickets nobody wrote on for long" disabled={disabled} className="input !w-auto max-w-full" onChange={(e) => onChange({ ...choice, quiet: daysAgo(Number(e.target.value)) })}>
          <option value={0}>Old unfinished tickets stay open</option>
          {silent.map(([days, n]) => <option key={days} value={days}>Close those silent for {SILENCE[days]} ({number(n)})</option>)}
        </select>
      )}
    </>
  );
}

/** The button, or why there is none. */
function Go({ sample, step, chosen, onGo }: { sample: 'home' | 'visitor' | null; step: Step; chosen: Chosen | null; onGo: () => void }) {
  const busy = step.at === 'sending';
  if (sample) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span>This is the sample desk.</span>
        {sample === 'home' ? <Leave to="/import">Import into my own</Leave> : <><Leave to="/sign-up">Sign up to import</Leave><a href="https://github.com/discordwell/CLIaaS" className="link">or run it yourself</a></>}
      </div>
    );
  }
  const { counts, news } = chosen ?? {};
  if (news && !busy && counts && counts.tickets + counts.customers + counts.articles > 0 && news.added + news.changed + news.people + news.articles === 0) {
    return <Link href="/tickets" className="btn btn-main max-sm:w-full">Open the inbox</Link>;
  }
  const what = !counts ? '' : news?.unchanged && news.added + news.changed ? !news.changed ? plural(news.added, 'new ticket') : !news.added ? plural(news.changed, 'changed ticket') : `${number(news.changed)} changed and ${number(news.added)} new`
    : news && counts.tickets && !news.added && !news.changed ? plural(news.people || news.articles, news.people ? 'new person' : 'article', news.people ? 'new people' : 'articles')
      : counts.tickets ? plural(counts.tickets, 'ticket') : counts.customers ? plural(counts.customers, 'customer') : counts.articles ? plural(counts.articles, 'article') : '';
  return (
    <button type="button" disabled={busy || !what} onClick={onGo} className="btn btn-main max-sm:w-full sm:!h-[38px] sm:!px-5 sm:!text-[15px]">
      {busy ? (step.writing ? 'Writing' : 'Sending') : !chosen ? 'Counting' : what ? `Import ${what}` : 'No ticket fits'}
    </button>
  );
}

/** After an import: what is in, what waits, what to do next. */
function Done({ done: { import: r, waiting, old = 0, invited = 0 }, replies, sources, problems }: { done: Imported; replies: Replies; sources: string[]; problems?: () => void }) {
  const { counts } = r;
  const fresh = (waiting ?? 0) - old;
  const title = !r.name ? 'Nothing new came in' : r.added + r.updated
    ? [r.added && `${plural(r.added, r.updated ? 'new ticket' : 'ticket')} ${r.added === 1 ? 'is' : 'are'} in`, r.updated && `${r.added ? `${number(r.updated)} changed ${r.updated === 1 ? 'one is' : 'ones are'}` : plural(r.updated, 'ticket is', 'tickets are')} up to date`].filter(Boolean).join(', ')
    : `${counts.customers ? plural(counts.customers, 'customer') : plural(counts.articles, 'article')} ${counts.customers + counts.articles === 1 ? 'is' : 'are'} in`;
  const along = [[counts.messages, 'message', 'messages'], [counts.customers, 'customer', 'customers'], [counts.organizations, 'company', 'companies'], [counts.articles, 'article', 'articles']] as const;
  const step = 'grid gap-x-6 gap-y-0.5 py-2.5 sm:grid-cols-[13rem_1fr]';
  return (
    <div role="status" className="mt-4">
      <p className="text-[20px] font-semibold leading-7 text-ink">{title}.</p>
      <p className="mt-1 max-w-[68ch]">
        {r.name && r.added > 0 && `With ${along.filter(([n]) => n > 0).map(([n, one, more]) => plural(n, one, more)).join(', ')}. `}Nobody was mailed, and no rule or webhook ran.
      </p>
      <div className="mt-4"><Link href="/tickets" className="btn btn-main">Open the inbox</Link></div>
      <section>
        <h2>Next</h2>
        <dl className="list">
          {waiting !== undefined && (
            <div className={step}>
              <dt className="font-medium text-ink">{waiting ? `${plural(waiting, 'ticket waits', 'tickets wait')} for a reply` : 'No ticket waits for a reply'}</dt>
              <dd>{!old ? (waiting ? 'The most urgent comes first.' : '') : `${fresh ? `${number(fresh)} of them not for long: start there. The other ${number(old)}` : old === 1 ? 'It' : 'All of them'} had waited for more than two weeks when they came in. They stand at the end of the list and do not count as late.`}</dd>
            </div>
          )}
          {invited > 0 && (
            <div className={step}><dt><Link href="/settings/team" className="link font-medium text-ink">Let the team in</Link></dt><dd>{invited === 1 ? 'One teammate has' : `${number(invited)} teammates have`} not come in yet. Their tickets are theirs already; each needs the link that you pass on.</dd></div>
          )}
          <div className={step}>
            <dt>{replies.mail || through(replies, sources).length ? <span className="font-medium text-ink">Replies go out</span> : <Link href="/settings/email" className="link font-medium text-ink">Connect e-mail</Link>}</dt>
            <dd><ReplySentence replies={replies} sources={sources} /></dd>
          </div>
          {problems && <div className={step}><dt><button type="button" onClick={problems} className="link font-medium text-ink">Save the list of problems</button></dt><dd>Everything that did not come in or was mended, ticket by ticket, as CSV.</dd></div>}
        </dl>
      </section>
    </div>
  );
}

/** What was imported before, and the way back. */
function Earlier() {
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [asking, setAsking] = useState<string | null>(null);
  const [sure, setSure] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const [refused, setRefused] = useState<{ name: string; result: Extract<UndoResult, { ok: false }> } | null>(null);
  const load = useCallback(async () => setImports(await earlierImports()), []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const takeOut = async (r: ImportRecord, keep: boolean) => {
    setAsking(r.name);
    setSaid('');
    const response = await fetch(`/api/import/${r.name}${keep ? '?keep=worked' : ''}`, { method: 'DELETE' }).catch(() => null);
    const result = ((await response?.json().catch(() => null)) ?? { ok: false, code: 'not_found', error: 'That did not work. Nothing was changed.' }) as UndoResult;
    setAsking(null);
    setSure(null);
    setRefused(result.ok ? null : { name: r.name, result: { ...result, error: result.error ?? 'That did not work. Nothing was changed.' } });
    if (!result.ok) return;
    const kept = result.kept.length ? ` ${plural(result.kept.length, 'ticket', 'tickets')} you worked on stayed: ${numbers(result.kept)}.` : '';
    const gone = Math.max(0, r.added - result.kept.length);
    setSaid(`${[
      r.added > 0 && `${plural(gone, 'ticket is', 'tickets are')} out again, with the customers and companies that no other ticket needs.`,
      r.updated > 0 && `${plural(r.updated, 'ticket is', 'tickets are')} as before that import.`, !r.added && !r.updated && 'That import is out again.',
    ].filter(Boolean).join(' ')}${kept}`);
    await load();
  };

  if (!imports.length && !said) return null;
  return (
    <section>
      <h2>Earlier imports</h2>
      {said && <p role="status" className="!mt-1 text-go">{said}</p>}
      <ul className="list">
        {imports.map((r) => (
          <li key={r.name} className="py-2.5">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-0.5">
              <span className="font-medium text-ink">{r.from}</span>
              <span>{[r.added && plural(r.added, 'new ticket'), r.updated && `${number(r.updated)} changed`, !r.added && !r.updated && plural(r.counts.customers, 'customer')].filter(Boolean).join(', ')}</span>
              <span className="text-dim">{moment(r.at)}, {r.by}</span>
              <button type="button" disabled={asking === r.name} onClick={() => (sure === r.name ? void takeOut(r, false) : setSure(r.name))} onBlur={() => setSure(null)} className={`link ml-auto disabled:text-dim ${sure === r.name ? 'font-medium !text-late' : ''}`}>
                {asking === r.name ? 'One moment' : sure === r.name ? `Yes, ${goes(r)}` : r.added || !r.updated ? 'Take out' : 'Take back'}
              </button>
            </div>
            {r.files.length > 0 && <p className="mono truncate text-dim" title={r.files.join(', ')}>{r.files.slice(0, 3).join(', ')}{r.files.length > 3 ? ` and ${r.files.length - 3} more` : ''}</p>}
            {refused?.name === r.name && (
              <div role="alert" className="mt-2 border-l-2 border-wait pl-3">
                <p>{refused.result.later ? `A later import changed some of these tickets again: ${refused.result.later.from}, ${moment(refused.result.later.at)}. Take that one out first.` : refused.result.error}{refused.result.tickets && ` ${numbers(refused.result.tickets)}`}</p>
                {refused.result.code === 'worked_on' && (
                  <p className="mt-1.5 flex gap-4">
                    <button type="button" onClick={() => void takeOut(r, true)} className="link font-medium text-ink">{refused.result.tickets?.length === 1 ? 'Keep it' : 'Keep them'}, take out the other {number(r.added + r.updated - (refused.result.tickets?.length ?? 0))}</button>
                    <button type="button" onClick={() => setRefused(null)} className="link">Leave everything</button>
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

const numbers = (all: string[]): string => `#${all.slice(0, 8).join(', #')}${all.length > 8 ? ` and ${number(all.length - 8)} more` : ''}`;

/** What taking it out does: new tickets go, changed ones become what they were. */
const goes = ({ added, updated }: ImportRecord): string =>
  [added && `take out ${plural(added, 'ticket')}`, updated && (added ? `put ${number(updated)} back as they were` : `put ${plural(updated, 'ticket')} back as ${updated === 1 ? 'it was' : 'they were'}`)].filter(Boolean).join(' and ') || 'take this import out';
