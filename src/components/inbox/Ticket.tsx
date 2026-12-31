"use client";

import { useLayoutEffect, useRef } from "react";
import { dueFor } from "@/lib/desk/due";
import type { DeskRow, DeskThread, Proposal } from "@/lib/desk/types";
import { Body } from "./Body";
import { Composer } from "./Composer";
import { Log, Reasons } from "./Log";
import { Notice } from "./Notice";
import { ANSWER_MYSELF, draftOf, type InboxModel } from "./model";
import { viewName, VIEWS } from "./views";
import { CHANNEL_WORD, count, firstName, isMe, many, sendsTo, spanWords, STATUS_WORD, ticksOf, time } from "./words";

export default function Ticket({ m }: { m: InboxModel }) {
  if (m.selected.size > 1 && (m.opened || !m.narrow)) return <Several m={m} />;
  const row = m.desk.row(m.cur);
  if (!row) return <Nothing m={m} />;
  return <One key={row.id} m={m} row={row} />;
}

function Head({ m, row }: { m: InboxModel; row: DeskRow }) {
  const due = dueFor(row, m.now);
  const claim = row.claim && Date.parse(row.claim.until) > m.now && !isMe(row.claim.actor, m.desk.me) ? row.claim.actor : null;
  const { togo } = m.layout();
  return (
    <header className="th">
      <div className="back">
        <button onClick={() => m.back()}>Back</button>
        {m.view !== "all" && m.view !== "solved" && !m.query && <span className="m">{count(togo)} to go</span>}
        <button className="cu" onClick={() => m.toggleSide()}>{row.requester.name}</button>
      </div>
      <h1 title={row.subject}>{row.subject}</h1>
      <div className="m facts">
        <span>#{row.number}</span>
        <span>{CHANNEL_WORD[row.channel] ?? row.channel}</span>
        {due ? (
          <span className={due.state}>
            waits {spanWords(due.waited)}{due.state !== "late" ? `, due in ${spanWords(due.left)}` : due.waited < 24 * 60 ? `, ${spanWords(-due.left)} late` : ", late"}
          </span>
        ) : <span>{STATUS_WORD[row.status].toLowerCase()}</span>}
        {claim && <span className={claim.kind === "agent" ? "ag" : "soon"}>{claim.name} is writing here</span>}
      </div>
      <button className="foldline" onClick={() => m.toggleSide()} aria-label="Show the customer">{row.requester.name}<kbd>]</kbd></button>
      <div className="say" role="status"><Notice m={m} /></div>
    </header>
  );
}

function One({ m, row }: { m: InboxModel; row: DeskRow }) {
  const thread = m.desk.thread(row.id);
  const outgoing = m.desk.outgoingFor(row.id);
  const draft = row.proposal && !outgoing ? draftOf(thread) : undefined;
  const handoff = !outgoing && !draft ? row.handoff : null;
  const agent = row.claim && row.claim.actor.kind === "agent" && Date.parse(row.claim.until) > m.now ? row.claim.actor : null;
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef({ loaded: false, messages: 0, end: true });

  // Opens at the question and the draft; new messages keep somebody who is at the end there.
  useLayoutEffect(() => {
    const el = box.current!;
    const before = seen.current;
    const messages = thread?.messages.length ?? 0;
    if (!before.loaded || (before.messages !== messages && before.end)) {
      const asked = el.querySelector<HTMLElement>("[data-asked]");
      const bottom = el.scrollHeight - el.clientHeight;
      el.scrollTop = asked ? Math.min(bottom, asked.offsetTop - 34) : bottom;
    }
    seen.current = { loaded: !!thread, messages, end: isAtEnd(el) };
  }, [thread, m.mode, m.unfolded]);

  return (
    <section className="tick" aria-label={`Ticket ${row.number}`}>
      <Head m={m} row={row} />
      <div
        className="scroll ib-scroll" ref={box} tabIndex={0} data-place="ticket" aria-label="Conversation"
        onScroll={(e) => { seen.current.end = isAtEnd(e.currentTarget); }}
      >
        {thread
          ? <Log m={m} thread={thread} now={Math.floor(m.now / 60_000) * 60_000} unfolded={m.unfolded} outgoing={outgoing} />
          : <div className="log"><div className="e wait"><time>{time(row.lastAt)}</time><div><h3>{row.lastFrom === "us" ? "" : row.requester.name}</h3><p>{row.snippet}</p></div></div></div>}
        {(agent || m.asking.has(row.id)) && !draft && (
          <div className="e live"><time>now</time><div><span className="ag">{agent?.name ?? "An agent"}</span> is working on this<i /></div></div>
        )}
        {draft && thread && m.mode !== "edit" && (m.mode === "read" || m.mode === "reject") && <Draft m={m} thread={thread} draft={draft} row={row} />}
        {handoff && m.mode === "read" && (
          <div className="prop body">
            <div className="ph"><time>{time(handoff.at)}</time><h2><span>{handoff.actor.name}</span> hands over to you</h2></div>
            <div className="draft"><Body text={handoff.why} /></div>
          </div>
        )}
      </div>
      <button className={`below${(draft || handoff) && (m.mode === "read" || m.mode === "reject") ? " prop" : ""}`} tabIndex={-1} onClick={() => box.current!.scrollBy({ top: box.current!.clientHeight * 0.8 })}>more<kbd>Space</kbd></button>
      <Foot m={m} row={row} thread={thread} draft={draft} held={handoff !== null} />
    </section>
  );
}

/** Also marks it on the element: below a draft that goes on, it says so. Nobody shall approve half a text. */
function isAtEnd(el: HTMLElement): boolean {
  const left = el.scrollHeight - el.scrollTop - el.clientHeight;
  el.toggleAttribute("data-more", left > 12);
  return left < 60;
}

function Sure({ confidence }: { confidence: number }) {
  const percent = Math.round(confidence * 100);
  return (
    <span className="m sure"><i aria-hidden>{Array.from({ length: 10 }, (_, i) => <u key={i} className={i < Math.round(percent / 10) ? "on" : ""} />)}</i>{percent}% sure</span>
  );
}

/** Black on purpose: the one thing on the screen that waits for a decision. */
function Draft({ m, thread, draft, row }: { m: InboxModel; thread: DeskThread; draft: Proposal; row: DeskRow }) {
  const later = thread.messages.findLast((x) => x.from.kind === "customer" && x.at > draft.at);
  return (
    <div className="prop body">
      <div className="ph"><time>{time(draft.at)}</time><h2><span>{draft.actor.name}</span> wants to send this</h2><Sure confidence={draft.confidence} /></div>
      {draft.doubt && <p className="doubt">Not sure about: {draft.doubt}</p>}
      {later && <p className="doubt">{firstName(row.requester.name)} wrote again after this draft.</p>}
      <div className="draft"><Body text={draft.body} /></div>
      <Reasons m={m} draft={draft} />
    </div>
  );
}

/** What happens beside the reply, each to be taken away, and where the reply goes. */
export function Then({ m, thread, draft }: { m: InboxModel; thread: DeskThread; draft?: Proposal }) {
  const ticks = ticksOf(draft?.edits);
  return (
    <div className={`then${m.mode === "edit" ? "" : " prop"}`}>
      {ticks.map((t) => (
        <label key={t.key}><input type="checkbox" checked={!m.ticksOff.has(t.key)} onChange={() => m.tick(t.key)} /><span className="m" aria-hidden />{t.label}</label>
      ))}
      <span className="m way">{sendsTo(thread.sends)}</span>
    </div>
  );
}

function Foot({ m, row, thread, draft, held }: { m: InboxModel; row: DeskRow; thread?: DeskThread; draft?: Proposal; held: boolean }) {
  const { mode } = m;
  if (mode === "reply" || mode === "note" || mode === "edit") {
    const waiting = mode === "edit" ? null : draft ? `${draft.actor.name}’s draft` : held ? `${row.handoff!.actor.name}’s question` : null;
    return (
      <>
        {waiting && <button className="kept" onClick={() => m.stopWriting()}><span>{waiting} is still here</span><kbd>Esc</kbd></button>}
        <Composer key={mode} m={m} row={row} thread={thread} kind={mode} draft={draft} />
      </>
    );
  }
  if (draft && thread) {
    if (mode === "reject") return <Reject m={m} draft={draft} />;
    return (
      <>
        <Then m={m} thread={thread} draft={draft} />
        <div className="act prop">
          <button className="yes" onClick={() => m.approve()}>Approve and send<kbd>A</kbd></button>
          <button onClick={() => m.write("edit")}>Edit<kbd>E</kbd></button>
          <button onClick={() => m.write("reject")}>Reject<kbd>Del</kbd></button>
          <button className="r" onClick={() => m.write("reply")}>Write my own<kbd>R</kbd></button>
        </div>
      </>
    );
  }
  if (held) {
    return (
      <div className="act prop first">
        <button onClick={() => m.write("reply")}>Write a reply<kbd>R</kbd></button>
        <button onClick={() => m.write("note")}>Note<kbd>N</kbd></button>
        <button onClick={(e) => m.open("assign", e.currentTarget.getBoundingClientRect())}>Give to someone<kbd>I</kbd></button>
      </div>
    );
  }
  const solved = row.status === "solved" || row.status === "closed";
  return (
    <div className="idle">
      <button onClick={() => m.write("reply")}>{m.desk.memory.unsent(row.id) === "reply" ? "Go on writing" : "Reply"}<kbd>R</kbd></button>
      <button onClick={() => m.write("note")}>Note<kbd>N</kbd></button>
      {!solved && <button onClick={() => void m.askAgent()} disabled={m.asking.has(row.id)}>Ask an agent<kbd>D</kbd></button>}
      <button className="r" onClick={(e) => m.open("status", e.currentTarget.getBoundingClientRect())}>{STATUS_WORD[row.status]}<kbd>S</kbd></button>
    </div>
  );
}

const WHY_NOT = ["Wrong answer", "Wrong tone", "Something is missing", ANSWER_MYSELF];

function Reject({ m, draft }: { m: InboxModel; draft: Proposal }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <form className="act prop no" onSubmit={(e) => { e.preventDefault(); m.reject(input.current!.value); }}>
      <input
        ref={input} data-place="composer" aria-label="Why not?" placeholder={`Why not? ${draft.actor.name} can read it`} autoComplete="off"
        onKeyDown={(e) => {
          if (e.key === "Escape") m.leaveText();
          else if (/^[1-4]$/.test(e.key) && !e.currentTarget.value) { e.preventDefault(); m.reject(WHY_NOT[Number(e.key) - 1]); }
        }}
      />
      <div>
        {WHY_NOT.map((why, i) => <button key={why} type="button" onClick={() => m.reject(why)}>{why}<kbd>{i + 1}</kbd></button>)}
        <button className="hid">Reject<kbd>Enter</kbd></button>
        <button className="r" type="button" onClick={() => m.stopWriting()}>Back<kbd>Esc</kbd></button>
      </div>
    </form>
  );
}

/** Several tickets are selected: their drafts one below the other, to be approved together. */
function Several({ m }: { m: InboxModel }) {
  const drafts = m.selectedDrafts();
  const rest = [...m.selected].filter((id) => !m.desk.row(id)?.proposal);
  const ready = drafts.every((id) => draftOf(m.desk.thread(id)));
  const least = drafts.map((id) => m.desk.row(id)!).sort((a, b) => a.proposal!.confidence - b.proposal!.confidence)[0];
  return (
    <section className="tick" aria-label="Selected tickets">
      <header className="th">
        <div className="back"><button onClick={() => m.back()}>Back</button></div>
        <h1>{many(m.selected.size, "ticket")} selected</h1>
        <div className="m facts">
          <span>{drafts.length ? many(drafts.length, "draft") : "no drafts"}</span>
          {least && drafts.length > 1 && <span>least sure: {least.requester.name}, {Math.round(least.proposal!.confidence * 100)}%</span>}
        </div>
      </header>
      <div className="scroll ib-scroll" tabIndex={0} data-place="ticket" aria-label="Drafts">
        {drafts.map((id) => {
          const row = m.desk.row(id)!;
          const thread = m.desk.thread(id);
          const draft = draftOf(thread);
          const asked = thread?.messages.findLast((x) => x.from.kind === "customer");
          return (
            <article key={id} className="one">
              <div className="e"><time>#{row.number}</time><div><h3>{row.requester.name} <small>{row.subject}</small></h3><Body text={asked?.body ?? row.snippet} /></div></div>
              {thread && draft && <Draft m={m} thread={thread} draft={draft} row={row} />}
              {draft && ticksOf(draft.edits).length > 0 && <div className="then prop fixed">{ticksOf(draft.edits).map((t) => <span key={t.key}>{t.label}</span>)}</div>}
            </article>
          );
        })}
        {rest.length > 0 && (
          <div className="rest">
            {drafts.length > 0 && <h2>{many(rest.length, "ticket")} without a draft</h2>}
            {rest.slice(0, 60).map((id) => { const row = m.desk.row(id); return row && <div key={id} className="e h"><time>#{row.number}</time><div>{row.requester.name}, {row.subject}</div></div>; })}
            {rest.length > 60 && <div className="e h"><time /><div>and {rest.length - 60} more</div></div>}
          </div>
        )}
      </div>
      <div className={`act${drafts.length ? " prop" : ""} first`}>
        {drafts.length > 0 && <button className="yes" disabled={!ready} onClick={() => m.approve()}>Approve and send {drafts.length}<kbd>A</kbd></button>}
        <button className="only-phone" onClick={() => m.open("status")}>Status</button>
        <button className="only-phone" onClick={() => m.open("assign")}>Assign</button>
        <button className="r" onClick={() => m.select(new Set())}>Clear<kbd>Esc</kbd></button>
      </div>
    </section>
  );
}

/** No ticket is open: the view is empty, finished, or the address was wrong. */
function Nothing({ m }: { m: InboxModel }) {
  const { done, togo, ids } = m.layout();
  const counts = m.counts();
  const next = (["reply", "approval", "mine"] as const).find((v) => v !== m.view && counts[v] > 0);
  const tally = new Map<string, number>();
  for (const d of done) tally.set(d.what, (tally.get(d.what) ?? 0) + 1);
  const view = VIEWS.find((v) => v.id === m.view)!;
  return (
    <section className="tick" aria-label="No ticket open">
      <header className="th only"><div className="back"><button onClick={() => m.back()}>Back</button></div></header>
      <div className="none">
        {m.missing ? <h1>There is no ticket {m.missing}</h1>
          : m.query && !ids.length ? <h1>Nothing found</h1>
            : done.length && !togo ? <><h1>{m.view === "approval" ? "Nothing left to approve" : "All done"}</h1><p>{[...tally].map(([what, n]) => `${n} ${what}`).join(", ")}.</p></>
              : togo ? <p>Choose a ticket.</p>
                : <h1>{view.empty}</h1>}
        {!togo && !m.query && !m.missing && next && <button className="yes" onClick={() => m.goView(next)}>{viewName(next)} ({count(counts[next])})<kbd>{VIEWS.findIndex((v) => v.id === next) + 1}</kbd></button>}
        {m.missing && <button className="yes" onClick={() => m.goView("all")}>All tickets<kbd>8</kbd></button>}
      </div>
    </section>
  );
}
