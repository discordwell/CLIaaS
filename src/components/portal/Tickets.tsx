"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/ago";
import { STATUS, call } from "./call";
import SignIn from "./SignIn";

interface Line { id: string; subject: string; status: string; updatedAt: string; requester?: string }
interface Answer { tickets: Line[]; total: number }

const PER_PAGE = 50;

export default function Tickets({ mails }: { mails: boolean }) {
  const [me, setMe] = useState<{ email: string; orgName?: string } | null | undefined>(undefined);
  const [scope, setScope] = useState<"mine" | "org">("mine");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [who, list] = await Promise.all([call<{ email: string; orgName?: string }>("/api/portal/me"), call<Answer>(`/api/portal/tickets?page=${page}&limit=${PER_PAGE}${scope === "org" ? "&scope=org" : ""}`)]);
      setMe(who);
      setAnswer(list);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [page, scope]);
  useEffect(() => { void load(); }, [load]);

  if (error) return <p>{error} <button className="link" onClick={load}>Try again</button></p>;
  if (me === undefined) return <p className="text-dim">Loading</p>;
  if (!me) return <SignIn mails={mails} />;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1>Your tickets</h1><p className="text-dim">{me.email}</p></div>
        <Link className="btn btn-main" href="/portal/tickets/new">Write to us</Link>
      </div>
      {me.orgName && (
        <div className="tabs" role="group" aria-label="Whose">
          <button aria-pressed={scope === "mine"} onClick={() => { setScope("mine"); setPage(1); }}>Yours</button>
          <button aria-pressed={scope === "org"} onClick={() => { setScope("org"); setPage(1); }}>All of {me.orgName}</button>
        </div>
      )}
      {!answer?.tickets.length ? <p className="mt-6 text-dim">Nothing yet.</p> : (
        <ul className="list items mt-5">
          {answer.tickets.map((t) => (
            <li key={t.id}>
              <Link href={`/portal/tickets/${encodeURIComponent(t.id)}`} className="flex items-baseline gap-4 py-2.5">
                <span className="min-w-0 flex-1 truncate text-ink">{t.subject}</span>
                <span className={t.status === "pending" ? "text-wait" : "text-dim"}>{STATUS[t.status] ?? t.status}</span>
                <span className="mono w-20 text-right text-dim">{ago(t.updatedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {answer && answer.total > PER_PAGE && (
        <div className="mt-4 flex items-center gap-2">
          {page > 1 && <button className="btn" onClick={() => setPage(page - 1)}>Newer</button>}
          {page * PER_PAGE < answer.total && <button className="btn" onClick={() => setPage(page + 1)}>Older</button>}
        </div>
      )}
    </>
  );
}
