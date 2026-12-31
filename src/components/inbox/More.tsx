"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import EngineeringLinksPanel from "@/components/EngineeringLinksPanel";
import RelatedObjectsPanel from "@/components/RelatedObjectsPanel";
import SideConversationPanel from "@/components/SideConversationPanel";
import type { MergeHistoryEntry } from "@/lib/data-provider/types";
import type { DeskThread } from "@/lib/desk/types";
import { many, nameFor, shortDate, STATUS_WORD, time } from "./words";
import "./more.css";

async function call<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const answer = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(answer.error ?? "That did not work.");
  return answer;
}

/** The rarer things to do with a ticket. */
export default function More({ id, database, objects }: { id: string; /** Merging, splitting and side conversations need one. */ database: boolean; /** Custom objects are switched on. */ objects: boolean }) {
  const [thread, setThread] = useState<DeskThread | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => call<DeskThread>(`/api/desk/tickets/${encodeURIComponent(id)}`).then(setThread, (e: Error) => setError(e.message)), [id]);
  useEffect(() => void load(), [load]);

  if (!thread) return <div className="ib-more"><Link href="/tickets">Back to the tickets</Link><h1>{error}</h1></div>;
  const { ticket } = thread;
  return (
    <div className="ib-more">
      <Link href={`/tickets/${encodeURIComponent(id)}`}>Back to the ticket</Link>
      <h1>{ticket.subject}</h1>
      <p className="facts">#{ticket.number}, {ticket.requester.name}, {STATUS_WORD[ticket.status].toLowerCase()}</p>
      {database && <Merge thread={thread} onDone={load} />}
      {database && <Split thread={thread} />}
      {database && <SideConversationPanel ticketId={ticket.id} />}
      <EngineeringLinksPanel ticketId={ticket.id} ticketSubject={ticket.subject} />
      {objects && <RelatedObjectsPanel entityType="ticket" entityId={ticket.id} />}
    </div>
  );
}

function Merge({ thread, onDone }: { thread: DeskThread; onDone: () => void }) {
  const { ticket, others } = thread;
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  const [number, setNumber] = useState("");
  const [said, setSaid] = useState("");
  const [history, setHistory] = useState<MergeHistoryEntry[]>([]);
  const loadHistory = useCallback(() => call<{ history: MergeHistoryEntry[] }>(`/api/tickets/${ticket.id}/merge-history`).then((r) => setHistory(r.history), () => {}), [ticket.id]);
  useEffect(() => void loadHistory(), [loadHistory]);

  const toggle = (id: string, label: string) => setChosen((c) => { const next = new Map(c); if (!next.delete(id)) next.set(id, label); return next; });
  const attempt = (run: () => Promise<string>) => run().then((text) => { setSaid(text); setChosen(new Map()); onDone(); void loadHistory(); }, (e: Error) => setSaid(e.message));
  const listed = others.map((o) => [o.id, `#${o.number} ${o.subject}`] as const);
  const extra = [...chosen].filter(([id]) => !others.some((o) => o.id === id));
  return (
    <section>
      <h2>Merge into this ticket</h2>
      <p>The messages of the other tickets move here, and those tickets are closed.</p>
      {[...listed, ...extra].map(([id, label]) => <label key={id} className="pick"><input type="checkbox" checked={chosen.has(id)} onChange={() => toggle(id, label)} />{label}</label>)}
      <form onSubmit={(e) => { e.preventDefault(); void call<DeskThread>(`/api/desk/tickets/${encodeURIComponent(number.replace("#", "").trim())}`).then(({ ticket: t }) => { if (t.id === ticket.id) throw new Error("That is this ticket."); if (!chosen.has(t.id)) toggle(t.id, `#${t.number} ${t.subject}`); setNumber(""); setSaid(""); }).catch((err: Error) => setSaid(err.message)); }}>
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="Number of another ticket" aria-label="Number of another ticket" />
        <button disabled={!number.trim()}>Add</button>
      </form>
      <button className="go" disabled={!chosen.size} onClick={() => void attempt(async () => { await call("/api/tickets/merge", { primaryTicketId: ticket.id, mergedTicketIds: [...chosen.keys()] }); return `${many(chosen.size, "ticket")} merged into this one.`; })}>
        {chosen.size ? `Merge ${many(chosen.size, "ticket")} into #${ticket.number}` : "Merge"}
      </button>
      {said && <p role="status">{said}</p>}
      {history.filter((h) => h.type === "merge" && h.primaryTicketId === ticket.id && !h.undone).map((h) => (
        <p key={h.id}>{many(h.movedMessageIds.length, "message")} came from another ticket on {shortDate(h.createdAt)}. <button className="link" onClick={() => void attempt(async () => { await call("/api/tickets/merge/undo", { mergeLogId: h.id }); return "Taken apart again."; })}>Take apart</button></p>
      ))}
    </section>
  );
}

function Split({ thread }: { thread: DeskThread }) {
  const { ticket, messages } = thread;
  const router = useRouter();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [subject, setSubject] = useState("");
  const [said, setSaid] = useState("");
  const told = messages.filter((x) => x.kind !== "system");
  if (told.length < 2) return null;
  const split = () => call<{ newTicketId: string }>(`/api/tickets/${ticket.id}/split`, { messageIds: [...chosen], newSubject: subject.trim() || undefined })
    .then((r) => router.push(`/tickets/${r.newTicketId}`), (e: Error) => setSaid(e.message));
  return (
    <section>
      <h2>Split off a new ticket</h2>
      <p>Choose the messages that are about something else.</p>
      {told.map((x) => (
        <label key={x.id} className="pick">
          <input type="checkbox" checked={chosen.has(x.id)} onChange={() => setChosen((c) => { const next = new Set(c); if (!next.delete(x.id)) next.add(x.id); return next; })} />
          <span><b>{nameFor(x.from, { kind: "person", name: "" })}</b> {shortDate(x.at)} {time(x.at)} {x.body.replace(/\s+/g, " ").slice(0, 120)}</span>
        </label>
      ))}
      <form onSubmit={(e) => { e.preventDefault(); void split(); }}>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject of the new ticket" aria-label="Subject of the new ticket" />
        <button className="go" disabled={!chosen.size || chosen.size === told.length}>{chosen.size ? `Split off ${many(chosen.size, "message")}` : "Split off"}</button>
      </form>
      {said && <p role="status">{said}</p>}
    </section>
  );
}
