"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/ago";
import { STATUS, call } from "./call";
import SignIn from "./SignIn";

interface Message { id: string; body: string; isCustomer: boolean; createdAt: string }
interface Answer { ticket: { id: string; subject: string; status: string }; messages: Message[] }

export default function Ticket({ id, mails }: { id: string; mails: boolean }) {
  const [answer, setAnswer] = useState<Answer | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState("");
  const url = `/api/portal/tickets/${encodeURIComponent(id)}`;

  const load = useCallback(() => call<Answer>(url).then(setAnswer, (err: Error) => setError(err.message)), [url]);
  useEffect(() => void load(), [load]);

  const reply = async () => {
    setBusy(true);
    setFailed("");
    try {
      if (await call(url, { message: text })) { setText(""); await load(); }
      else setFailed("You were signed out. Copy your text, then sign in again.");
    } catch (err) {
      setFailed((err as Error).message);
    }
    setBusy(false);
  };

  if (error) return <><h1>{error}</h1><p className="mt-2"><Link className="link" href="/portal">Your tickets</Link></p></>;
  if (answer === undefined) return <p className="text-dim">Loading</p>;
  if (!answer) return <SignIn mails={mails} />;
  const { ticket, messages } = answer;
  const solved = ticket.status === "solved" || ticket.status === "closed";
  return (
    <>
      <Link href="/portal" className="link text-[13px] text-dim">Your tickets</Link>
      <h1 className="mt-1">{ticket.subject}</h1>
      <p className={ticket.status === "pending" ? "text-wait" : "text-dim"}>{STATUS[ticket.status] ?? ticket.status}</p>
      <ol className="mt-5 grid gap-6">
        {messages.map((m) => (
          <li key={m.id}>
            <p className="text-[13px]"><b className="font-semibold text-ink">{m.isCustomer ? "You" : "Support"}</b> <span className="text-dim">{ago(m.createdAt)}</span></p>
            <p className="mt-0.5 max-w-[66ch] whitespace-pre-wrap text-[15px] leading-[1.55] [overflow-wrap:anywhere]">{m.body}</p>
          </li>
        ))}
      </ol>
      <form className="mt-8 grid max-w-[66ch] gap-2.5 border-t border-ink pt-4" onSubmit={(e) => { e.preventDefault(); void reply(); }}>
        <label className="field"><span>{solved ? "Not solved after all? Write again and it is open." : "Your answer"}</span><textarea className="input" rows={5} value={text} onChange={(e) => setText(e.target.value)} required /></label>
        {failed && <p className="bad" role="alert">{failed}</p>}
        <div className="flex flex-wrap items-center gap-4"><button className="btn btn-main" disabled={busy || !text.trim()}>{busy ? "Sending" : "Send"}</button>
          {solved && <Link className="link text-dim" href={`/portal/csat/${encodeURIComponent(ticket.id)}`}>Tell us how we did</Link>}</div>
      </form>
    </>
  );
}
