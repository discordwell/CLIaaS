"use client";

import { useEffect, useState } from "react";
import { ago } from "@/lib/ago";
import type { CustomerTicket } from "@/lib/portal/ticket";
import { RATINGS } from "@/lib/portal/rating-words";
import { STATUS, call, portalUrl, withFiles } from "./call";
import { ChooseFiles, SentFiles } from "./Files";

const LOOK_EVERY_MS = 15_000;

export default function Ticket({ desk, company, ticketKey, first, justSent, mails }: {
  desk: string; company: string | null; ticketKey: string; first: CustomerTicket; justSent: boolean; mails: boolean;
}) {
  const [ticket, setTicket] = useState(first);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `t/${ticketKey}`;

  useEffect(() => {
    const look = () => { if (!document.hidden) void call<CustomerTicket>(desk, path).then((t) => t && setTicket(t), () => undefined); };
    const timer = setInterval(look, LOOK_EVERY_MS);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [desk, path]);

  const send = async (body: unknown): Promise<boolean> => {
    setBusy(true);
    setError("");
    const done = await call<CustomerTicket>(desk, path, body).catch((err: Error) => { setError(err.message); return null; });
    if (done) setTicket(done);
    setBusy(false);
    return !!done;
  };

  const last = ticket.messages.at(-1);
  const answered = ticket.messages.some((m) => m.from !== "you");
  const solved = ticket.status === "solved" || ticket.status === "closed";
  const who = (m: CustomerTicket["messages"][number]) =>
    m.from === "you" ? "You" : [m.name, `${m.from === "agent" ? "software agent" : ""}${company ? `${m.from === "agent" ? " at " : ""}${company}` : ""}`].filter(Boolean).join(", ");

  return (
    <>
      {justSent && !answered && <Sent mails={mails} />}
      <h1>{ticket.subject}</h1>
      <p className={ticket.status === "pending" ? "text-wait" : "text-dim"}><span className="mono">#{ticket.number}</span> {last?.from === "you" && !solved ? "we have your message" : STATUS[ticket.status] ?? ticket.status}</p>
      <ol className="mt-5 grid gap-6">
        {ticket.messages.map((m) => (
          <li key={m.id}>
            <p className="text-[13px]"><b className="font-semibold text-ink">{who(m)}</b> <span className="text-dim" suppressHydrationWarning>{ago(m.at)}</span></p>
            <p className="mt-0.5 max-w-[66ch] whitespace-pre-wrap text-[15px] leading-[1.55] [overflow-wrap:anywhere]">{m.body}</p>
            <SentFiles files={m.files} at={(id) => portalUrl(desk, `${path}/files/${id}`)} />
          </li>
        ))}
      </ol>
      <form className="mt-8 grid max-w-[66ch] gap-2.5 border-t border-ink pt-4" onSubmit={async (e) => { e.preventDefault(); if (await send(withFiles({ message: text }, files))) { setText(""); setFiles([]); } }}>
        <label className="field"><span>{solved ? "Not solved after all? Write again and it is open." : "Write back"}</span><textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} required={!files.length} maxLength={20_000} /></label>
        <ChooseFiles files={files} set={setFiles} />
        {error && <p className="bad" role="alert">{error}</p>}
        <div><button className="btn btn-main" disabled={busy || (!text.trim() && !files.length)}>{busy ? "Sending" : "Send"}</button></div>
      </form>
      {answered && <Rate given={ticket.rating} send={send} />}
    </>
  );
}

function Sent({ mails }: { mails: boolean }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(window.location.href.split("?")[0]), []);
  return (
    <div className="mb-8 border-y border-ink py-4" role="status">
      <h2>We have your message</h2>
      <p className="mt-1 text-dim">{mails ? "We answer by e-mail and on this page." : "The answer appears on this page."} This link is yours alone: keep it to come back.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className="input mono min-w-0 flex-1 basis-64" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Link to your ticket" />
        <button className="btn btn-main" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => null); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
      </div>
    </div>
  );
}

function Rate({ given, send }: { given: number | null; send: (body: unknown) => Promise<boolean> }) {
  const [comment, setComment] = useState("");
  const [thanked, setThanked] = useState(false);
  const say = async () => { if (await send({ rating: given, comment })) setThanked(true); };
  return (
    <section>
      <h2>How did we do?</h2>
      <div className="flex flex-wrap gap-2" role="group" aria-label="From bad to very good">
        {RATINGS.map((word, i) => <button key={word} className={`btn ${given === i + 1 ? "btn-main" : ""}`} aria-pressed={given === i + 1} onClick={() => void send({ rating: i + 1, ...(comment.trim() ? { comment } : {}) })}>{word}</button>)}
      </div>
      {given && !thanked && (
        <form className="mt-3 flex max-w-[66ch] flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void say(); }}>
          <input className="input min-w-0 flex-1 basis-64" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Thank you. What could have been better?" aria-label="What could have been better?" maxLength={5_000} />
          <button className="btn" disabled={!comment.trim()}>Send</button>
        </form>
      )}
      {thanked && <p className="mt-3 text-dim" role="status">Thank you.</p>}
    </section>
  );
}
