"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/ago";
import { STATUS, call } from "./call";
import { forgetAll, kept, type Kept } from "./remembered";

interface Line { number: string; subject: string; status: string; updatedAt: string; key?: string; requester?: string }
interface Answer { email: string; company?: string; tickets: Line[]; total: number }

const PER_PAGE = 50;

/** By a mailed link a customer sees all their tickets; without one, those written from this browser. */
export default function Mine({ desk, signedIn, mails }: { desk: string; signedIn: boolean; mails: boolean }) {
  const [here, setHere] = useState<Kept[]>([]);
  useEffect(() => setHere(kept(desk)), [desk]);
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1>Your tickets</h1>
        <Link className="btn btn-main" href={`/portal/${desk}/write`}>Write to us</Link>
      </div>
      {signedIn && <All desk={desk} />}
      {!signedIn && here.length > 0 && (
        <section className="!mt-5">
          <h2>Written from this browser</h2>
          <ul className="list items">
            {here.map((t) => <li key={t.key}><Link href={`/portal/${desk}/t/${t.key}`} className="flex items-baseline gap-4 py-2.5"><span className="min-w-0 flex-1 truncate text-ink">{t.subject}</span><span className="mono text-dim">#{t.number}</span></Link></li>)}
          </ul>
          <p className="hint mt-2">Not your own computer? <button className="link" onClick={() => { forgetAll(desk); setHere([]); }}>Forget them here</button></p>
        </section>
      )}
      {!signedIn && (mails ? <ByMail desk={desk} /> : (
        <p className="mt-6 max-w-[60ch] text-dim">{here.length ? "Others you" : "You"} find by the link you got when you wrote. Lost it? Write to us again and say what it was about.</p>
      ))}
    </>
  );
}

function All({ desk }: { desk: string }) {
  const [scope, setScope] = useState<"mine" | "org">("mine");
  const [page, setPage] = useState(1);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    setError("");
    void call<Answer>(desk, `tickets?page=${page}&limit=${PER_PAGE}${scope === "org" ? "&scope=org" : ""}`).then((a) => (a ? setAnswer(a) : window.location.reload()), (err: Error) => setError(err.message));
  }, [desk, page, scope]);
  useEffect(load, [load]);

  if (error) return <p className="mt-5">{error} <button className="link" onClick={load}>Try again</button></p>;
  if (!answer) return <p className="mt-5 text-dim">Loading</p>;
  return (
    <>
      <form action={`/api/portal/auth/signout?desk=${desk}`} method="POST"><p className="text-dim">{answer.email} <button className="link ml-2">Sign out</button></p></form>
      {answer.company && (
        <div className="tabs" role="group" aria-label="Whose">
          <button aria-pressed={scope === "mine"} onClick={() => { setScope("mine"); setPage(1); }}>Yours</button>
          <button aria-pressed={scope === "org"} onClick={() => { setScope("org"); setPage(1); }}>All of {answer.company}</button>
        </div>
      )}
      {!answer.tickets.length ? <p className="mt-6 text-dim">Nothing yet.</p> : (
        <ul className="list items mt-5">
          {answer.tickets.map((t) => {
            const line = (
              <>
                <span className="min-w-0 flex-1 truncate text-ink">{t.subject}{t.requester && <span className="text-dim"> {t.requester}</span>}</span>
                <span className={t.status === "pending" ? "text-wait" : "text-dim"}>{STATUS[t.status] ?? t.status}</span>
                <span className="mono w-20 text-right text-dim">{ago(t.updatedAt)}</span>
              </>
            );
            return <li key={t.number}>{t.key ? <Link href={`/portal/${desk}/t/${t.key}`} className="flex items-baseline gap-4 py-2.5">{line}</Link> : <div className="flex items-baseline gap-4 py-2.5">{line}</div>}</li>;
          })}
        </ul>
      )}
      {answer.total > PER_PAGE && (
        <div className="mt-4 flex items-center gap-2">
          {page > 1 && <button className="btn" onClick={() => setPage(page - 1)}>Newer</button>}
          {page * PER_PAGE < answer.total && <button className="btn" onClick={() => setPage(page + 1)}>Older</button>}
        </div>
      )}
    </>
  );
}

function ByMail({ desk }: { desk: string }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [error, setError] = useState("");
  const send = async () => {
    setState("busy");
    setError("");
    try {
      await call(desk, "auth", { email: email.trim() });
      setState("sent");
    } catch (err) {
      setError((err as Error).message);
      setState("");
    }
  };
  if (state === "sent") return <p className="mt-6">If {email} has written to us, a link is on its way. It holds for a few minutes.</p>;
  return (
    <section className="!mt-6">
      <h2>All your tickets</h2>
      <p className="max-w-[56ch] text-dim">Give the address with which you wrote to us. You get a link by mail, no password.</p>
      <form className="mt-3 flex max-w-[460px] flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input className="input !w-auto min-w-0 flex-1 basis-56" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" aria-label="Your e-mail" required autoComplete="email" autoCapitalize="none" />
        <button className="btn btn-main" disabled={state === "busy"}>Send the link</button>
      </form>
      {error && <p className="bad mt-3" role="alert">{error}</p>}
    </section>
  );
}
