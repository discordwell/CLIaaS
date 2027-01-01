"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import type { DeskRow, DeskThread, Proposal } from "@/lib/desk/types";
import { Body } from "./Body";
import { Composer } from "./Composer";
import { Log, Reasons } from "./Log";
import { Notice } from "./Notice";
import Side from "./Side";
import { Way } from "./Way";
import { ANSWER_MYSELF, draftOf, type InboxModel } from "./model";
import { dueHere, viewName, VIEWS } from "./views";
import { CHANNEL_WORD, READ_ONLY, approveWord, count, firstName, isMe, many, span, spanWords, STATUS_WORD, staysHere, ticksOf, time } from "./words";

export default function Ticket({ m }: { m: InboxModel }) {
  // What has been painted can be seen. A page in the background paints nothing.
  useEffect(() => {
    const frame = requestAnimationFrame(() => m.sees());
    return () => cancelAnimationFrame(frame);
  });
  if (m.selected.size > 1 && (m.opened || !m.narrow)) return <Several m={m} />;
  const row = m.desk.row(m.cur);
  if (!row) return <Nothing m={m} />;
  return <One key={row.id} m={m} row={row} />;
}

function Head({ m, row }: { m: InboxModel; row: DeskRow }) {
  const due = dueHere(row, m.now);
  const claim = row.claim && Date.parse(row.claim.until) > m.now && !isMe(row.claim.actor, m.desk.me) ? row.claim.actor : null;
  return (
    <header className="th">
      <div className="back">
        <button onClick={() => m.back()}>Back</button>
        <span className="m">#{row.number}{due && <span className={due.state}>waits {span(due.waited)}</span>}</span>
        <button className="cu" onClick={() => m.toggleSide()}>{row.requester.name}</button>
      </div>
      <h1 title={row.subject}>{row.subject}</h1>
      <div className="m facts">
        <span>#{row.number}</span>
        <span>{CHANNEL_WORD[row.channel] ?? row.channel}</span>
        {due ? (
          <span className={due.state}>
            waits {spanWords(due.waited)}{due.state === "old" ? "" : due.state !== "late" ? `, due in ${spanWords(due.left)}` : due.waited < 24 * 60 ? `, ${spanWords(-due.left)} late` : ", late"}
          </span>
        ) : <span>{STATUS_WORD[row.status].toLowerCase()}</span>}
        {claim && <span className={`claim ${claim.kind === "agent" ? "ag" : "soon"}`}>{claim.name} is writing here</span>}
      </div>
      <button className="foldline" onClick={() => m.toggleSide()} aria-label="Show the customer">{row.requester.name}<kbd>]</kbd></button>
      <div className="say" role="status"><Notice m={m} /></div>
    </header>
  );
}

function One({ m, row }: { m: InboxModel; row: DeskRow }) {
  const thread = m.desk.thread(row.id);
  const { outgoing } = row;
  const draft = row.proposal && !outgoing ? draftOf(thread) : undefined;
  const handoff = !outgoing && !draft ? row.handoff : null;
  const agent = row.claim && row.claim.actor.kind === "agent" && Date.parse(row.claim.until) > m.now ? row.claim.actor : null;
  const writing = m.mode === "reply" || m.mode === "note" || m.mode === "edit";
  const box = useRef<HTMLDivElement>(null);
  const look = (el: HTMLElement) => {
    if (m.narrow && draft && isInSight(el.querySelector(".mat .text"), el)) m.reached();
    return isAtEnd(el);
  };
  const seen = useRef({ loaded: false, messages: 0, draft: "", height: 0, top: 0, stay: true });

  // Opens at the question, and stays there when a text field takes some of the room. What comes later keeps somebody who is at the end there.
  useLayoutEffect(() => {
    const el = box.current!;
    const before = seen.current;
    const messages = thread?.messages.length ?? 0;
    const came = before.messages !== messages || (draft !== undefined && before.draft !== draft.id);
    if (!before.loaded || (before.stay && (came || before.height !== el.clientHeight))) {
      const asked = el.querySelector<HTMLElement>("[data-asked]");
      const bottom = el.scrollHeight - el.clientHeight;
      el.scrollTop = asked ? Math.min(bottom, asked.offsetTop - 34) : bottom;
    }
    seen.current = { loaded: !!thread, messages, draft: draft?.id ?? "", height: el.clientHeight, top: el.scrollTop, stay: look(el) || before.stay };
  }, [thread, draft, m.mode, m.unfolded, m.narrow]);

  const about = draft && thread ? <Draft m={m} thread={thread} draft={draft} row={row} writing={writing} then={m.narrow && <Then m={m} draft={draft} />} />
    : handoff ? <Handoff m={m} row={row} handoff={handoff} writing={writing} /> : null;
  return (
    <section className={`tick${draft ? " wide" : ""}`} aria-label={`Ticket ${row.number}`}>
      <Head m={m} row={row} />
      <div
        className="scroll talk ib-scroll" ref={box} tabIndex={0} data-place="ticket" aria-label="Conversation"
        onScroll={(e) => { seen.current.stay = look(e.currentTarget) || Math.abs(e.currentTarget.scrollTop - seen.current.top) < 2; }}
      >
        {thread
          ? <Log m={m} thread={thread} now={Math.floor(m.now / 60_000) * 60_000} unfolded={m.unfolded} outgoing={outgoing} mine={!!m.desk.pendingFor(row.id)} />
          : <div className="log"><div className="e wait"><time>{time(row.lastAt)}</time><div><h3>{row.lastFrom === "us" ? "" : row.requester.name}</h3><p>{row.snippet}</p></div></div></div>}
        {(agent || m.asking.has(row.id)) && !draft && (
          <div className="e live"><time>now</time><div><span className="ag">{agent?.name ?? "An agent"}</span> is working on this<i /></div></div>
        )}
        {m.narrow && about}
      </div>
      <More box={box} />
      {m.narrow && handoff && !writing && (
        <button className="below prop" onClick={() => toMat(box.current!)}>Read what to decide</button>
      )}
      <div className={`decide${about ? writing ? " write" : " prop" : ""}`}>
        {!m.narrow && about}
        <Foot m={m} row={row} thread={thread} draft={draft} held={handoff !== null} readOn={() => toMat(box.current!)} />
      </div>
      <Side m={m} row={row} />
    </section>
  );
}

const More = ({ box }: { box: React.RefObject<HTMLDivElement | null> }) => (
  <button className="below" tabIndex={-1} onClick={() => box.current!.scrollBy({ top: box.current!.clientHeight * 0.8 })}>more<kbd>Space</kbd></button>
);

const isInSight = (part: Element | null, box: HTMLElement): boolean => part !== null && part.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 12;

/** To the draft; from there on down. */
function toMat(el: HTMLElement): void {
  const top = el.querySelector<HTMLElement>(".mat")!.offsetTop;
  el.scrollTo({ top: el.scrollTop < top - 4 ? top : el.scrollTop + el.clientHeight * 0.8, behavior: "smooth" });
}

/** Also marks it on the element: a text that goes on below says so. Nobody shall approve half of it. */
function isAtEnd(el: HTMLElement): boolean {
  const left = el.scrollHeight - el.scrollTop - el.clientHeight;
  el.toggleAttribute("data-more", left > 20);
  // On a phone the draft is in the conversation, perhaps below a long message.
  const draft = el.matches(".talk") ? el.querySelector(".draft") : null;
  el.toggleAttribute("data-unread", draft !== null && draft.getBoundingClientRect().top > el.getBoundingClientRect().bottom - 60);
  return left < 60;
}

function Sure({ confidence }: { confidence: number }) {
  if (!confidence) return null; // It was not asked, or did not say.
  const percent = Math.round(confidence * 100);
  return (
    <span className="m sure"><i aria-hidden>{Array.from({ length: 10 }, (_, i) => <u key={i} className={i < Math.round(percent / 10) ? "on" : ""} />)}</i>{percent}% sure</span>
  );
}

/** What an agent wrote and, beside or below it, why. It scrolls by itself, except on a phone, where the whole ticket does. */
function Paper({ children, beside, prop, phone }: { children: React.ReactNode; beside: React.ReactNode; prop: boolean; phone: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phone) return;
    const el = box.current!;
    const watch = new ResizeObserver(() => isAtEnd(el));
    for (const part of [el, ...el.children]) watch.observe(part);
    return () => watch.disconnect();
  }, [phone]);
  return (
    <>
      <div className={`mat${phone ? "" : " ib-scroll"}${prop ? " prop" : ""}`} ref={box} onScroll={phone ? undefined : (e) => isAtEnd(e.currentTarget)}>
        {children && <div className="text">{children}</div>}
        <div className="whys">{beside}</div>
      </div>
      {!phone && <More box={box} />}
    </>
  );
}

/** Black on purpose: the one thing on the screen that waits for a decision. While somebody writes, only the reasons stay. */
function Draft({ m, thread, draft, row, writing, then }: { m: InboxModel; thread: DeskThread; draft: Proposal; row: DeskRow; writing?: boolean; then?: React.ReactNode }) {
  const later = thread.messages.findLast((x) => x.from.kind === "customer" && x.at > draft.at);
  return (
    <Paper prop={!writing} phone={m.narrow} beside={
      <>
        <div className="ph"><h2>Why</h2><Sure confidence={draft.confidence} /></div>
        {draft.doubt && <p className="doubt">Not sure about: {draft.doubt}</p>}
        <Reasons m={m} draft={draft} />
      </>
    }>
      {!writing && (
        <>
          <div className="ph"><time>{time(draft.at)}</time><h2><span>{draft.actor.name}</span> wants to send this</h2><Way m={m} thread={thread} row={row} /><Sure confidence={draft.confidence} /></div>
          {later && <p className="doubt">{firstName(row.requester.name)} wrote again after this draft.</p>}
          <div className="draft"><Body text={draft.body} /></div>
          {then}
        </>
      )}
    </Paper>
  );
}

function Handoff({ m, row, handoff, writing }: { m: InboxModel; row: DeskRow; handoff: NonNullable<DeskRow["handoff"]>; writing: boolean }) {
  const other = row.assignee?.kind === "person" && !isMe(row.assignee, m.desk.me) ? row.assignee.name : null;
  return (
    <Paper prop={!writing} phone={m.narrow} beside={null}>
      <div className="ph"><time>{time(handoff.at)}</time><h2><span>{handoff.actor.name}</span> hands over to {other ?? "you"}</h2></div>
      <div className="draft"><Body text={handoff.why} /></div>
    </Paper>
  );
}

/** What happens beside the reply, each to be taken away. */
export function Then({ m, draft }: { m: InboxModel; draft: Proposal }) {
  const ticks = ticksOf(draft.edits);
  if (!ticks.length) return null;
  return (
    <div className="then">
      {ticks.map((t) => (
        <label key={t.key}><input type="checkbox" checked={!m.ticksOff.has(t.key)} onChange={() => m.tick(t.key)} /><span className="m" aria-hidden />{t.label}</label>
      ))}
    </div>
  );
}

function Foot({ m, row, thread, draft, held, readOn }: { m: InboxModel; row: DeskRow; thread?: DeskThread; draft?: Proposal; held: boolean; readOn: () => void }) {
  const { mode } = m;
  if (m.desk.readOnly) return <div className="idle"><p className="m">{READ_ONLY}</p></div>;
  if (mode === "reply" || mode === "note" || mode === "edit") {
    const waiting = mode !== "edit" && draft ? `${draft.actor.name}’s draft` : null;
    return (
      <div className="pen">
        {waiting && <button className="kept" onClick={() => m.stopWriting()}><span>{waiting} is still here</span><kbd>Esc</kbd></button>}
        <Composer key={mode} m={m} row={row} thread={thread} kind={mode} draft={draft} />
      </div>
    );
  }
  if (draft && thread) {
    if (mode === "reject") return <Reject m={m} draft={draft} />;
    return (
      <div className="act">
        {m.readsOn ? <button className="yes read" onClick={readOn}>Read the draft</button> : <button key={draft.id} className="yes soon" onClick={(e) => m.approve(e)}>{approveWord(thread.sends, m.desk.sample)}<kbd>A</kbd></button>}
        <button onClick={() => m.write("edit")}>Edit<kbd>E</kbd></button>
        <button onClick={() => m.write("reject")}>Reject<kbd>Del</kbd></button>
        {!m.narrow && <button onClick={() => m.write("reply")}>Reply<kbd>R</kbd></button>}
        {!m.narrow && <Then m={m} draft={draft} />}
      </div>
    );
  }
  if (held) {
    return (
      <div className="act">
        <button className="yes" onClick={() => m.write("reply")}>Write to {firstName(row.requester.name)}<kbd>R</kbd></button>
        <button onClick={(e) => m.open("assign", e.currentTarget.getBoundingClientRect())}>Give to someone<kbd>I</kbd></button>
        <button onClick={() => m.write("note")}>Note<kbd>N</kbd></button>
      </div>
    );
  }
  // Its draft is still on the way: what can be done with it comes along.
  if (row.proposal && !thread) return <div className="idle" />;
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
    <form className="act no" onSubmit={(e) => { e.preventDefault(); m.reject(input.current!.value); }}>
      <input
        ref={input} data-place="composer" aria-label="Why not?" placeholder={`Why not? ${draft.actor.name} can read it`} autoComplete="off"
        onKeyDown={(e) => {
          if (e.key === "Escape") m.leaveText();
          else if (/^[1-4]$/.test(e.key) && !e.currentTarget.value) { e.preventDefault(); if (!e.repeat) m.reject(WHY_NOT[Number(e.key) - 1]); }
        }}
      />
      <div>
        {WHY_NOT.map((why, i) => <button key={why} type="button" onClick={(e) => m.reject(why, e)}>{why}<kbd>{i + 1}</kbd></button>)}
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
  const stay = drafts.every((id) => staysHere(m.desk.thread(id)?.sends, m.desk.sample));
  const box = useRef<HTMLDivElement>(null);
  const atEnd = (el: HTMLElement) => el.scrollHeight - el.scrollTop - el.clientHeight < 12;
  useLayoutEffect(() => { if (ready && m.narrow && atEnd(box.current!)) m.reached(); });
  const least = drafts.map((id) => m.desk.row(id)!).sort((a, b) => a.proposal!.confidence - b.proposal!.confidence)[0];
  return (
    <section className="tick" aria-label="Selected tickets">
      <header className="th">
        <div className="back"><button onClick={() => m.back()}>Back</button></div>
        <h1>{many(m.selected.size, "ticket")} selected</h1>
        <div className="m facts">
          <span>{drafts.length ? many(drafts.length, "draft") : "no drafts"}</span>
          {!!least?.proposal!.confidence && drafts.length > 1 && <span>least sure: {least.requester.name}, {Math.round(least.proposal!.confidence * 100)}%</span>}
        </div>
      </header>
      <div
        className="scroll ib-scroll" tabIndex={0} data-place="ticket" aria-label="Drafts" ref={box}
        onScroll={(e) => { if (ready && atEnd(e.currentTarget)) m.reached(); }}
      >
        {drafts.map((id) => {
          const row = m.desk.row(id)!;
          const thread = m.desk.thread(id);
          const draft = draftOf(thread);
          const asked = thread?.messages.findLast((x) => x.from.kind === "customer");
          return (
            <article key={id} className="one">
              <div className="e"><time>#{row.number}</time><div><h3>{row.requester.name} <small>{row.subject}</small></h3><Body text={asked?.body ?? row.snippet} /></div></div>
              {thread && draft && <Draft m={m} thread={thread} draft={draft} row={row} then={<div className="then given">{ticksOf(draft.edits).map((t) => <span key={t.key}>{t.label}</span>)}</div>} />}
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
      <div className={`decide${drafts.length ? " prop" : ""}`}><div className="act">
        {drafts.length > 0 && m.readsOn && <button className="yes read" disabled={!ready} onClick={() => box.current!.scrollBy({ top: box.current!.clientHeight * 0.8, behavior: "smooth" })}>Read on</button>}
        {drafts.length > 0 && !m.readsOn && <button className="yes" disabled={!ready} onClick={(e) => m.approve(e)}>{stay ? `Approve ${drafts.length} without sending` : `Approve and send ${drafts.length}`}<kbd>A</kbd></button>}
        <button className="only-phone" onClick={() => m.open("status")}>Status</button>
        <button className="only-phone" onClick={() => m.open("assign")}>Assign</button>
        <button className="r" onClick={() => m.select(new Set())}>Clear<kbd>Esc</kbd></button>
      </div></div>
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
