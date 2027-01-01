"use client";

import { memo } from "react";
import type { Actor, DeskEvent, DeskMessage, DeskThread, Outgoing, Proposal } from "@/lib/desk/types";
import { Beside, Resend } from "@/components/mail/Parts";
import { Attached } from "@/components/Attached";
import { isUnhappy } from "@/lib/portal/rating-words";
import { Body } from "./Body";
import type { InboxModel } from "./model";
import { dayOf, did, isMe, nameFor, time, wentText } from "./words";

/** Older messages than these are one line each. */
const WHOLE = 3;
/** More folded lines than this are behind a button. */
const FOLDED = 7;

type Entry =
  | { kind: "message"; at: string; id: string; message: DeskMessage; sent?: Proposal }
  | { kind: "history"; at: string; id: string; actor: Actor; text: string; why?: string; bad?: boolean; /** A customer said how we did: nobody should read over it. */ rated?: boolean; draft?: Proposal; /** Of an answer that did not arrive, as long as nobody sent it again. */ unsent?: string };

/** Messages and what happened between them, in one order. Steps taken together are one line. */
function entriesOf(thread: DeskThread, me: Actor): Entry[] {
  const { messages, events, proposals, ticket } = thread;
  const byMessage = new Map<string, Proposal>();
  for (const e of events) if (e.messageId && e.proposalId) byMessage.set(e.messageId, proposals.find((p) => p.id === e.proposalId)!);
  const entries: Entry[] = messages.map((message) => ({ kind: "message", at: message.at, id: message.id, message, sent: byMessage.get(message.id) }));

  const steps: DeskEvent[][] = [];
  for (const [i, e] of events.entries()) {
    // First the word, a moment later why: that is said once.
    if (e.type === "rated" && events.slice(i + 1).some((later) => later.type === "rated" && later.to === e.to)) continue;
    const last = steps.at(-1)?.[0];
    if (last && last.at === e.at && last.actor.name === e.actor.name && e.type !== "delivery_failed") steps.at(-1)!.push(e);
    else steps.push([e]);
  }
  for (const step of steps) {
    const answered = step.some((e) => e.type === "reply" || e.type === "approve");
    const said = step.filter((e) => {
      if (e.type === "created") return e.actor.kind === "person";
      if (e.type === "approve") return e.to === "edited";
      // An answer always leaves the ticket waiting for the customer.
      if (e.type === "status" && answered && e.to === "pending") return false;
      return true;
    });
    const words = said.map((e) => did(e, me)).filter((w): w is string => w !== null);
    if (!words.length) continue;
    const [first] = step;
    const open = ticket.handoff && first.type === "handoff" && first.at === ticket.handoff.at;
    entries.push({
      kind: "history", at: first.at, id: first.id, actor: first.actor, text: words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : words[0],
      why: open ? undefined : said.find((e) => e.why)?.why, bad: first.type === "delivery_failed" || first.type === "held_back", rated: first.type === "rated" && (isUnhappy(first.to) || !!first.why),
      unsent: first.type === "delivery_failed" && events.findLast((e) => e.messageId === first.messageId && (e.type === "resent" || e.type === "delivery_failed"))?.id === first.id ? first.messageId : undefined,
      draft: first.type === "reject" ? proposals.find((p) => p.id === first.proposalId) : undefined,
    });
  }
  const order = { message: 0, history: 1 };
  return entries.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : order[a.kind] - order[b.kind]));
}

interface LogProps { m: InboxModel; thread: DeskThread; now: number; unfolded: ReadonlySet<string>; outgoing: Outgoing | null; /** This person can still take it back. */ mine: boolean }

export const Log = memo(function Log({ m, thread, now, unfolded, outgoing, mine }: LogProps) {
  const { me } = m.desk;
  const entries = entriesOf(thread, me);
  const messages = entries.filter((e) => e.kind === "message");
  const lastAsked = messages.findLastIndex((e) => e.message.from.kind === "customer");
  const all = unfolded.has("*");
  const said = messages.filter((e) => e.message.kind !== "system");
  const whole = new Set(said.slice(said.length <= WHOLE + 1 ? 0 : -WHOLE).map((e) => e.id));
  if (lastAsked >= 0) whole.add(messages[lastAsked].id);
  const firstWhole = entries.findIndex((e) => e.kind === "message" && whole.has(e.id));
  const hidden = all || firstWhole <= FOLDED ? 0 : firstWhole - FOLDED + 1;

  const shown = entries.slice(hidden);
  const canGo = !m.desk.readOnly && !m.desk.sample && thread.sends && thread.sends.via !== "here" ? thread.sends.via : false;
  return (
    <div className="log">
      {hidden > 0 && <div className="e h"><time /><div><button className="more" onClick={() => m.unfold("*")}>{hidden} older <kbd>O</kbd></button></div></div>}
      {shown.map((e, i) => {
        const day = dayOf(e.at, now);
        const head = (i === 0 || dayOf(shown[i - 1].at, now) !== day) && <div className="day">{day}</div>;
        return (
          <div key={e.id}>
            {head}
            {e.kind === "history" ? <History m={m} ticket={thread.ticket.id} e={e} open={unfolded.has(e.id)} />
              : !all && e.message.kind !== "system" && !whole.has(e.id) && !unfolded.has(e.id) ? <Folded m={m} message={e.message} />
                : <Message m={m} message={e.message} sent={e.sent} now={now} why={unfolded.has(`why-${e.id}`)} asked={messages[lastAsked]?.id === e.id} canGo={canGo} />}
          </div>
        );
      })}
      {outgoing && (
        <div className="e going">
          <time>{time(outgoing.at)}</time>
          <div>
            <h3>{outgoing.action.type === "approve" ? "The draft" : isMe(outgoing.actor, me) ? "Your reply" : `The reply of ${outgoing.actor.name}`} <small>goes out in a moment</small> {mine && <button className="undo" onClick={() => m.undo()}>Undo<kbd>Z</kbd></button>}</h3>
            <Body text={outgoing.body} />
          </div>
        </div>
      )}
    </div>
  );
});

function Folded({ m, message }: { m: InboxModel; message: DeskMessage }) {
  return (
    <button className={`e old${message.kind === "note" ? " note" : ""}`} aria-expanded={false} onClick={() => m.unfold(message.id)}>
      <time>{time(message.at)}</time>
      <span><b className={message.from.kind === "agent" ? "ag" : ""}>{nameFor(message.from, m.desk.me)}</b> {message.body.replace(/\s+/g, " ").slice(0, 200)}</span>
    </button>
  );
}

function Message({ m, message, sent, now, why, asked, canGo }: { m: InboxModel; message: DeskMessage; sent?: Proposal; now: number; why: boolean; asked: boolean; /** Something is connected now that could carry it. */ canGo: false | "email" | "helpdesk" }) {
  const { me } = m.desk;
  const { from, kind } = message;
  const agent = from.kind === "agent";
  const went = wentText(message.delivery, message.at, now, m.desk.sample);
  if (kind === "system") return <div className="e h"><time dateTime={message.at}>{time(message.at)}</time><div>{message.body}</div></div>;
  return (
    <div className={`e${kind === "note" ? " note" : ""}`} data-asked={asked || undefined}>
      <time dateTime={message.at}>{time(message.at)}</time>
      <div>
        <h3 className={agent ? "ag" : ""}>
          {nameFor(from, me)}
          {kind === "note" && <small>note, only your team sees it</small>}
          {agent && kind === "reply" && (
            <small>{message.approvedBy ? `approved by ${message.approvedBy === me.name ? "you" : message.approvedBy}` : "sent by itself"}{sent && `, ${Math.round(sent.confidence * 100)}% sure`}</small>
          )}
          {went && <small className={message.delivery!.via === "here" ? "" : "late"}>{went}</small>}
          {went && message.delivery!.via === "here" && canGo && <Resend ticket={message.ticketId} messageId={message.id} words={canGo === "email" ? "send by mail" : "send it now"} />}
          {sent && (sent.reasons.length > 0 || sent.sources.length > 0) && <button className="more" aria-expanded={why} onClick={() => m.unfold(`why-${message.id}`)}>why</button>}
        </h3>
        <Body text={message.body} />
        {message.attachments?.map((a, i) => <Attached key={i} {...a} missing={message.mail && "too large, it is in your mailbox"} />)}
        {message.mail && <Beside mail={message.mail} />}
        {why && sent && <Reasons m={m} draft={sent} />}
      </div>
    </div>
  );
}

function History({ m, ticket, e, open }: { m: InboxModel; ticket: string; e: Extract<Entry, { kind: "history" }>; open: boolean }) {
  const { me } = m.desk;
  return (
    <div className={`e h${e.bad ? " bad" : e.rated ? " rated" : ""}`}>
      <time dateTime={e.at}>{time(e.at)}</time>
      <div>
        <span className={e.actor.kind === "agent" ? "ag" : isMe(e.actor, me) ? "me" : ""}>{nameFor(e.actor, me)}</span> {e.text}{e.why ? `: ${e.why}` : ""}
        {e.unsent && !m.desk.readOnly && <> <Resend ticket={ticket} messageId={e.unsent} /></>}
        {e.draft && <> <button className="more" aria-expanded={open} onClick={() => m.unfold(e.id)}>{open ? "hide it" : "show it"}</button></>}
        {open && e.draft && <div className="was"><Body text={e.draft.body} /></div>}
      </div>
    </div>
  );
}

/** Why the agent answers like this: what it found, then the sentences it rests on. */
export function Reasons({ m, draft }: { m: InboxModel; draft: Proposal }) {
  if (!draft.reasons.length && !draft.sources.length) return null;
  return (
    <ul className="why">
      {draft.reasons.map((r, i) => <li key={i}><span className="m">{i + 1}</span><span>{r}</span></li>)}
      {draft.sources.map((s) => (
        <li key={s.id}>
          <span className="m">“</span>
          <span>{s.quote && <q>{s.quote}</q>} <button className="m src" onClick={() => void m.read(s)}>{s.title}</button></span>
        </li>
      ))}
    </ul>
  );
}
