"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import SampleBar from "@/components/sample/SampleBar";
import List from "./List";
import Menus from "./Menus";
import { InboxModel } from "./model";
import { Notice } from "./Notice";
import Ticket from "./Ticket";
import { isQueue, VIEWS, type ViewId } from "./views";
import { count, many } from "./words";
import "./inbox.css";

export default function Inbox() {
  const router = useRouter();
  const [m] = useState(() => new InboxModel((href) => router.push(href)));
  useSyncExternalStore(m.subscribe, () => m.version, () => 0);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => m.start(), [m]);
  useLayoutEffect(() => {
    const place = m.takeFocus();
    if (!place) return;
    const el = root.current!.querySelector<HTMLElement>(`[data-place="${place}"]`) ?? root.current!.querySelector<HTMLElement>('[data-place="list"]');
    el?.focus({ preventScroll: true });
    if (el instanceof HTMLTextAreaElement) el.setSelectionRange(el.value.length, el.value.length);
  });

  const { desk } = m;
  const row = desk.row(m.cur);
  const ready = desk.state === "ready";
  const nothingAtAll = ready && !desk.all().length;
  const folded = ready && desk.memory.folded;
  return (
    <div
      ref={root}
      className={`ib${m.opened ? " open" : ""}${m.side ? " cust" : ""}${folded ? " fold" : ""}`}
    >
      {desk.sample && <SampleBar openTicket={row ? { id: row.id, number: row.number } : null} version={desk.version} sending={desk.outgoing.length > 0} showDrafts={() => m.goView("approval")} />}
      <Top m={m} />
      {!ready ? (
        <div className="none">
          {desk.state === "failed" ? <><h1>{desk.loadError}</h1><p>Trying again.</p></> : <p className="slow">Loading tickets</p>}
        </div>
      ) : nothingAtAll ? (
        <div className="none first-day">
          <h1>No tickets yet</h1>
          {desk.firstDay?.mailbox && <p>{desk.firstDay.mailbox} is connected. New mails become tickets here.</p>}
          <div className="act first">
            {desk.firstDay?.mayConnect && !desk.firstDay.mailbox && <Link className="yes" href="/settings/email">Connect your mailbox</Link>}
            {desk.firstDay?.mayInvite && <Link href="/settings/team">Invite colleagues</Link>}
            {!desk.readOnly && <Link href="/import">Import tickets</Link>}
            <Link href="/try">Try the sample desk</Link>
            {!desk.readOnly && <button onClick={() => m.open("new")}>New ticket<kbd>C</kbd></button>}
          </div>
        </div>
      ) : (
        <div className="cols">
          <div className="list">
            <List m={m} />
            {!m.layout().ids.length && (m.narrow || (m.query && m.cur)) && <div className="none" role="status"><p>{m.query ? "Nothing found." : m.layout().done.length ? "" : VIEWS.find((v) => v.id === m.view)!.empty}</p></div>}
            {m.selected.size > 0 && !desk.readOnly && <Bulk m={m} />}
          </div>
          <Ticket m={m} />
        </div>
      )}
      <Foot m={m} />
      <Menus m={m} />
    </div>
  );
}

function Top({ m }: { m: InboxModel }) {
  const ready = m.desk.state === "ready";
  const counts = ready ? m.counts() : null;
  const own = ready && m.view === "all" && m.searches.includes(m.query);
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = bar.current?.querySelector<HTMLElement>("[aria-current]");
    if (el) bar.current!.scrollLeft = el.offsetLeft - 40;
  }, [m.view]);
  const tone = (id: ViewId) => (id === "approval" && counts?.approval ? "m ag" : "m");
  return (
    <div className="top">
      <nav className="views" ref={bar} aria-label="Views">
        {VIEWS.map((v, i) => (
          <button key={v.id} aria-current={v.id === m.view && !own ? "page" : undefined} title={`${v.name} (${i + 1})`} onClick={() => m.goView(v.id)}>
            {v.name}<span className={tone(v.id)}>{counts ? count(counts[v.id]) : ""}</span>
          </button>
        ))}
        {ready && m.searches.map((q) => <button key={q} aria-current={own && q === m.query ? "page" : undefined} onClick={() => m.goView("all", q)}>{q}</button>)}
      </nav>
      <Search m={m} />
    </div>
  );
}

function Search({ m }: { m: InboxModel }) {
  return (
    <label className="find">
      <input
        type="search" data-place="search" value={m.query} placeholder="Search" aria-label="Search tickets" autoComplete="off" spellCheck={false}
        onChange={(e) => m.search(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.preventDefault(); m.search(""); m.focus("list"); }
          else if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            const [first] = m.layout().ids;
            if (first && !m.narrow) m.openTicket(first);
            m.focus("list");
          }
        }}
      />
      {!m.query ? <kbd>/</kbd> : m.desk.state === "ready" && m.query.trim() && (
        <button type="button" onClick={(e) => { e.preventDefault(); m.keepSearch(!m.searches.includes(m.query.trim())); }}>{m.searches.includes(m.query.trim()) ? "Forget" : "Keep"}</button>
      )}
    </label>
  );
}

function Bulk({ m }: { m: InboxModel }) {
  const drafts = m.selectedDrafts().length;
  const button = (name: string, key: string, kind: "status" | "priority" | "assign" | "tags") => (
    <button data-menu={kind} onClick={(e) => m.open(kind, e.currentTarget.getBoundingClientRect())}>{name}<kbd>{key}</kbd></button>
  );
  return (
    <div className="bulk">
      <b>{count(m.selected.size)} selected</b>
      {drafts > 0 && <button className="only-phone" onClick={() => m.readSelected()}>Read {many(drafts, "draft")}</button>}
      {button("Assign", "I", "assign")}{button("Status", "S", "status")}{button("Priority", "P", "priority")}{button("Tags", "T", "tags")}
      {drafts > 0 && <span className="m ag not-phone">{many(drafts, "draft")}</span>}
      <button onClick={() => m.select(new Set())}>Clear<kbd>Esc</kbd></button>
    </div>
  );
}

function Foot({ m }: { m: InboxModel }) {
  const { desk } = m;
  const ready = desk.state === "ready";
  const { notice } = desk;
  const writing = ready ? desk.all().filter((t) => t.claim?.actor.kind === "agent" && Date.parse(t.claim.until) > m.now) : [];
  const names = new Set(writing.map((t) => t.claim!.actor.name));
  const { togo, done } = ready ? m.layout() : { togo: 0, done: [] };
  const queue = isQueue(m.view) && !m.query && desk.all().length > 0;
  const { policy } = desk;
  return (
    <footer className="stat">
      {ready && queue && done.length > 0 && <div className="bar" aria-hidden><i style={{ width: `${(100 * done.length) / (done.length + togo)}%` }} /></div>}
      <div className="say" role="status"><Notice m={m} /></div>
      {!notice && desk.live && ready && (
        <span className="hints"><b>J K</b> move <b>X</b> select <b>/</b> search <b>?</b> all keys <b>Ctrl K</b> all commands</span>
      )}
      <span className="sp" />
      {writing.length > 0 && (
        <button className="who-writes" onClick={() => m.goView("all", "is:writing")}><span className="ag">{names.size === 1 ? [...names][0] : `${names.size} agents`}</span> {names.size === 1 ? "works" : "work"} on {many(writing.length, "ticket")}</button>
      )}
      {ready && m.view !== "all" && desk.all().length > 0 && <button className="not-phone" onClick={() => m.sort(!m.newestFirst)}>{m.newestFirst ? "Newest first" : "Most urgent first"}</button>}
      {ready && <button className="policy" data-menu="policy" onClick={(e) => m.open("policy", e.currentTarget.getBoundingClientRect())}>{policy.mode === "send" ? `Agents send above ${Math.round(policy.minConfidence * 100)}%` : "Agents ask first"}</button>}
      {ready && queue && <span className="togo">{done.length > 0 && <>{count(done.length)} done, </>}{count(togo)} to go</span>}
      <button className="only-phone" onClick={() => m.open("new")}>New</button>
      <button className="only-phone" onClick={() => m.open("palette")}>More</button>
    </footer>
  );
}
