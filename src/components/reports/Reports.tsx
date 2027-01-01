"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import Page, { Empty } from "@/components/Page";
import { ago, span } from "@/lib/ago";
import { isUnhappy, ratingWord } from "@/lib/portal/rating-words";
import type { DeskNumbers } from "@/app/api/desk/stats/route";
import Columns from "./Columns";

const PERIODS: Array<[number, string]> = [[1, "Today"], [7, "7 days"], [30, "30 days"], [90, "90 days"]];

const percent = (part: number, whole: number): string => `${Math.round((part / whole) * 100)} %`;

export default function Reports({ start }: { start: number }) {
  const [days, setDays] = useState(start);
  const [stats, setStats] = useState<DeskNumbers | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  const load = useCallback(async (wanted: number, signal?: AbortSignal) => {
    setState("loading");
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    try {
      const res = await fetch(`/api/desk/stats?days=${wanted}&tz=${encodeURIComponent(zone)}`, { signal });
      if (!res.ok) throw new Error();
      setStats((await res.json()) as DeskNumbers);
      setState("ready");
    } catch {
      if (!signal?.aborted) setState("failed");
    }
  }, []);
  useEffect(() => {
    const stop = new AbortController();
    void load(days, stop.signal);
    return () => stop.abort();
  }, [days, load]);

  const choose = (wanted: number) => {
    setDays(wanted);
    window.history.replaceState(null, "", `/reports?days=${wanted}`);
  };

  return (
    <Page title="Reports">
      <div className="tabs" role="group" aria-label="Period">
        {PERIODS.map(([n, name]) => <button key={n} aria-pressed={n === days} onClick={() => choose(n)}>{name}</button>)}
      </div>
      {state === "failed" ? (
        <Empty title="The numbers could not be loaded" action={<button className="btn" onClick={() => load(days)}>Try again</button>} />
      ) : !stats ? (
        <p className="mt-6 text-dim">Counting</p>
      ) : !stats.now.tickets ? (
        <Empty title="Nothing to count yet" action={<Link className="btn" href="/import">Import tickets</Link>}>
          When tickets come in and are answered, this page says how many, by whom, and how long people waited.
        </Empty>
      ) : (
        <div className={state === "loading" ? "opacity-50" : undefined} aria-busy={state === "loading"}><Numbers stats={stats} /></div>
      )}
    </Page>
  );
}

function Figure({ name, value, hint, tone = "text-ink" }: { name: string; value: string; hint?: React.ReactNode; tone?: string }) {
  return (
    <div>
      <dt className="text-[13px] text-dim">{name}</dt>
      <dd className={`mt-0.5 text-[26px] font-semibold leading-8 tracking-[-0.02em] ${tone}`}>{value}</dd>
      {hint && <dd className="text-[13px] leading-[18px] text-dim">{hint}</dd>}
    </div>
  );
}

function Numbers({ stats: s }: { stats: DeskNumbers }) {
  const decided = s.drafts.asWritten + s.drafts.edited + s.drafts.rejected;
  return (
    <>
      <dl className={`mt-6 grid grid-cols-2 gap-x-8 gap-y-6 ${s.ratings.count ? "sm:grid-cols-6" : "sm:grid-cols-5"}`}>
        <Figure name="Came in" value={s.came.toLocaleString("en")} hint={s.came === 1 ? "ticket" : "tickets"} />
        <Figure name="Answered" value={s.replies.toLocaleString("en")} hint={s.replies ? `replies on ${s.answered.toLocaleString("en")} ${s.answered === 1 ? "ticket" : "tickets"}` : "replies"} />
        <Figure name="Usual wait" value={s.wait.median === null ? "none" : span(s.wait.median)} hint={s.wait.ninety === null ? "nobody was answered" : `9 of 10 within ${span(s.wait.ninety)}`} />
        <Figure name="In time" value={s.wait.count ? percent(s.wait.inTime, s.wait.count) : "none"} hint={<Link className="link" href="/settings/reply-times">{s.wait.count ? `of ${s.wait.count.toLocaleString("en")} answers` : "reply times"}</Link>} />
        <Figure name="Late now" value={s.now.late.toLocaleString("en")} tone={s.now.late ? "text-late" : "text-ink"} hint={`of ${s.now.needsReply.toLocaleString("en")} that need a reply`} />
        {s.ratings.average !== null && <Figure name="Rated" value={s.ratings.average.toFixed(1)} hint={`of 5, by ${s.ratings.count.toLocaleString("en")} ${s.ratings.count === 1 ? "customer" : "customers"}`} />}
      </dl>

      <section>
        {s.came || s.replies ? <Columns steps={s.steps} /> : <p className="text-dim">Nothing came in and nothing went out in this time.</p>}
      </section>

      {s.ratings.said.length > 0 && (
        <section>
          <h2>What customers said about our answers</h2>
          <ul className="list items">
            {s.ratings.said.map((r) => (
              <li key={`${r.number} ${r.at}`}>
                <Link href={`/tickets/${encodeURIComponent(r.number)}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-2">
                  <span className="truncate"><span className="text-ink">{r.who}</span> <span className="text-dim">{r.subject}</span></span>
                  <span className="mono text-dim">{ago(r.at)}</span>
                  <span className="col-span-2 [overflow-wrap:anywhere]"><span className={isUnhappy(r.rating) ? "text-late" : r.rating > 3 ? "text-go" : "text-wait"}>{ratingWord(r.rating)}</span>{r.comment && <>: {r.comment}</>}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {s.who.length > 0 && (
        <section>
          <h2>Who answered</h2>
          <div className="overflow-x-auto">
            <table className="grid-table">
              <thead><tr><th className="w-full">Name</th><th className="num">Replies</th><th className="num max-sm:hidden">Tickets</th><th className="num">Usual wait</th><th className="num">Drafts sent</th></tr></thead>
              <tbody>
                {s.who.map((w) => (
                  <tr key={`${w.actor.kind} ${w.actor.name}`}>
                    <td className={w.actor.kind === "agent" ? "text-agent" : "text-ink"}>{w.actor.name}</td>
                    <td className="num">{w.replies}</td><td className="num max-sm:hidden">{w.tickets}</td>
                    <td className="num whitespace-nowrap">{w.wait === null ? "" : span(w.wait)}</td>
                    <td className="num">{w.asWritten + w.edited || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint mt-2">Drafts sent: for an agent, its drafts that a person sent. For a person, the drafts they sent for an agent.</p>
        </section>
      )}

      {(decided > 0 || s.drafts.waiting > 0) && (
        <section>
          <h2>What became of the agents’ drafts</h2>
          {decided > 0 ? <Drafts drafts={s.drafts} of={decided} /> : <p className="text-dim">None was decided in this time. {s.drafts.waiting} wait for a person.</p>}
          {s.rejected.length > 0 && (
            <ul className="list items !mt-4">
              {s.rejected.map((r) => (
                <li key={`${r.number} ${r.at}`}>
                  <Link href={`/tickets/${encodeURIComponent(r.number)}`} className="flex flex-wrap items-baseline gap-x-4 py-2">
                    <span className="min-w-0 max-w-full truncate text-ink sm:w-[42%]">{r.subject}</span>
                    <span className="min-w-0 flex-1 text-dim">{r.why ? `Rejected: ${r.why}` : "Rejected without a reason"}</span>
                    <span className="mono text-dim">{ago(r.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {s.now.latest.length > 0 && (
        <section>
          <h2>Late now</h2>
          <ul className="list items">
            {s.now.latest.map((t) => (
              <li key={t.number}>
                <Link href={`/tickets/${encodeURIComponent(t.number)}`} className="flex items-baseline gap-4 py-2">
                  <span className="min-w-0 flex-1 truncate"><span className="text-ink">{t.subject}</span> <span className="text-dim">{t.who}</span></span>
                  <span className="hidden w-32 truncate text-dim sm:block">{t.assignee ?? "nobody has it"}</span>
                  <span className="mono w-24 text-right text-late">{span(t.over)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {s.now.late > s.now.latest.length && <p className="mt-2"><Link className="link text-dim" href="/tickets">All {s.now.late} in the inbox</Link></p>}
        </section>
      )}

      {s.tags.length > 0 && (
        <section>
          <h2>What it was about</h2>
          <ul className="max-w-[560px]">
            {s.tags.map((t) => (
              <li key={t.tag} className="grid grid-cols-[132px_minmax(0,1fr)] items-center gap-3 py-[3px]">
                <span className="truncate">{t.tag}</span>
                <span className="flex items-center gap-2"><i className="block h-3 bg-faint" style={{ width: `${(t.count / s.tags[0].count) * 86}%` }} /><span className="mono text-dim">{t.count}</span></span>
              </li>
            ))}
          </ul>
          <p className="hint mt-2">Tags of the tickets that came in.</p>
        </section>
      )}
    </>
  );
}

function Drafts({ drafts, of }: { drafts: DeskNumbers["drafts"]; of: number }) {
  const parts: Array<[string, number, string]> = [
    ["sent as written", drafts.asWritten, "bg-go"], ["changed, then sent", drafts.edited, "bg-wait"], ["rejected", drafts.rejected, "bg-late"],
  ];
  return (
    <>
      <div className="flex h-3 max-w-[560px] gap-[2px]" aria-hidden>{parts.filter(([, n]) => n).map(([name, n, color]) => <i key={name} className={`block ${color}`} style={{ flexGrow: n }} />)}</div>
      <p className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        {parts.map(([name, n, color]) => <span key={name} className="flex items-center gap-2"><i className={`block size-2.5 ${color}`} /><span className="mono text-ink">{n}</span> {name} <span className="text-dim">{percent(n, of)}</span></span>)}
        {drafts.waiting > 0 && <span className="text-dim">{drafts.waiting} still wait</span>}
      </p>
    </>
  );
}
