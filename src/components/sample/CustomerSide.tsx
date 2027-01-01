"use client";

/** The parts of the customer's pages that move: writing, waiting, looking for news. */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { DeskThread } from "@/lib/desk/types";
import { pass } from "./SampleBar";

const post = async (url: string, body: unknown): Promise<{ ok: boolean; error?: string; data: unknown }> => {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true });
    const data = (await r.json()) as { error?: string };
    return { ok: r.ok, error: data.error, data };
  } catch {
    return { ok: false, error: "No connection.", data: null };
  }
};

/** An agent looks at it now. Nobody waits for the answer here: the page hears of it like of any other change. */
const askAgent = (number: string) => void post("/api/desk/draft", { ref: number });

/** Shows what happens to this ticket as it happens, and remembers that the visitor has been here. */
export function Watch({ ticketId, since, read }: { ticketId: string; since: string; /** The number of a ticket that is answered now. */ read?: string }) {
  const router = useRouter();
  useEffect(() => {
    pass(since, "look");
    if (read) pass(since, `read:${read}`);
  }, [since, read]);
  useEffect(() => {
    const source = new EventSource("/api/desk/stream");
    source.onmessage = (event) => {
      const { rows, reset } = JSON.parse(event.data as string) as { rows: Array<{ id: string }>; reset?: boolean };
      if (reset || rows.some((r) => r.id === ticketId)) router.refresh();
    };
    // In case no agent came: then the page offers to call one.
    const later = setTimeout(() => router.refresh(), 6_000);
    return () => { source.close(); clearTimeout(later); };
  }, [ticketId, router]);
  return null;
}

export function When({ at }: { at: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    const date = new Date(at);
    const today = date.toDateString() === new Date().toDateString();
    setText(date.toLocaleString("en-GB", { ...(today ? {} : { day: "numeric", month: "short" }), hour: "2-digit", minute: "2-digit" }));
  }, [at]);
  return <time dateTime={at} className="ml-auto shrink-0 font-mono text-xs text-zinc-500">{text}</time>;
}

const field = "block w-full border border-zinc-400 bg-white px-3 py-2.5 text-base text-zinc-950 outline-none placeholder:text-zinc-500 focus:border-zinc-950";
const send = "bg-zinc-950 px-5 py-2.5 text-base font-medium text-white hover:bg-zinc-700 disabled:bg-zinc-400";

export function AskAgent({ number }: { number: string }) {
  return <button type="button" onClick={() => askAgent(number)} className="font-medium underline underline-offset-4">Let an agent answer</button>;
}

export function WriteBack({ number, name }: { number: string; name: string }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const done = await post(`/api/desk/tickets/${number}/customer`, { body: text });
    setBusy(false);
    setError(done.ok ? "" : done.error ?? "That did not work.");
    if (!done.ok) return;
    setText("");
    askAgent(number);
    router.refresh();
  }

  return (
    <form onSubmit={submit}>
      <textarea
        value={text} onChange={(e) => setText(e.target.value)} rows={3} required maxLength={10_000}
        aria-label={`Write back as ${name}`} placeholder={`Write back as ${name}`} className={field}
      />
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy || !text.trim()} className={`${send} mt-3`}>{busy ? "Sending" : "Send"}</button>
    </form>
  );
}

const EXAMPLES = [
  { name: "A question", subject: "Closed for two weeks", body: "We are on holiday for two weeks in August. How do I stop people from booking then?" },
  { name: "In German", subject: "Rechnungen", body: "Wo finde ich meine Rechnungen? Meine Buchhalterin braucht sie." },
  { name: "Money back", subject: "Refund", body: "I want a refund of 900 EUR. The program never worked for us." },
];

/** `jana@corner-cycles.example` */
const addressOf = (name: string, at: string): string =>
  `${name.toLowerCase().replace(/ß/g, "ss").normalize("NFD").replace(/[^a-z0-9 ]/g, "").trim().replace(/ +/g, ".") || "hello"}@${at}`;

export function WriteNew({ invented, at, known }: { /** Who it is when no name is given. */ invented: string; at: string; /** The name given last time. */ known: string }) {
  const router = useRouter();
  const [name, setName] = useState(known);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const first = useRef<HTMLInputElement>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const who = name.trim() || invented;
    const done = await post("/api/desk/tickets", { subject, body, requester: { name: who, email: addressOf(who, at) }, channel: "form" });
    if (!done.ok) {
      setBusy(false);
      setError(done.error ?? "That did not work.");
      return;
    }
    const { number } = (done.data as DeskThread).ticket;
    askAgent(number);
    router.push(`/try/customer/${number}`);
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block font-medium">Subject</span>
        <input ref={first} value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} className={field} />
      </label>
      <label className="block">
        <span className="mb-1.5 block font-medium">What is it about?</span>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={6} maxLength={10_000} className={field} />
      </label>
      <label className="block">
        <span className="mb-1.5 block font-medium">Your first name <span className="font-normal text-zinc-500">if you like</span></span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" placeholder={invented} className={field} />
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy || !subject.trim() || !body.trim()} className={send}>{busy ? "Sending" : "Send"}</button>
      <p className="flex flex-wrap gap-x-5 gap-y-2 pt-2 text-zinc-600">
        Or take one:
        {EXAMPLES.map((e) => (
          <button key={e.name} type="button" onClick={() => { setSubject(e.subject); setBody(e.body); }} className="text-zinc-950 underline decoration-zinc-400 underline-offset-4 hover:decoration-zinc-950">
            {e.name}
          </button>
        ))}
      </p>
    </form>
  );
}
