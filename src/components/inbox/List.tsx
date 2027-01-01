"use client";

import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { DeskRow } from "@/lib/desk/types";
import type { InboxModel, Item } from "./model";
import { dueHere } from "./views";
import { PRIORITY_WORD, STATUS_WORD, count, firstName, isMe, span, spanWords } from "./words";

const AHEAD = 8;
/** More than ever fit on a screen. Rows are used again in turn, which is cheaper than new ones for every view. */
const SLOTS = 256;

/** Only what can be seen is in the page: ten thousand rows scroll like fifty. */
export default function List({ m }: { m: InboxModel }) {
  const layout = m.layout();
  const { items } = layout;
  const rowHeight = m.narrow ? 58 : 27;
  const groupHeight = m.narrow ? 32 : 27;
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(900);
  const press = useRef<{ timer?: ReturnType<typeof setTimeout>; held: boolean }>({ held: false });
  const held = useRef<{ view: string; cur: string | null; top: number }>({ view: "", cur: null, top: 0 });

  const tops = topsOf(items, rowHeight, groupHeight);

  useEffect(() => {
    const el = box.current!;
    const watch = new ResizeObserver(() => setHeight(el.clientHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const at = m.cur ? layout.at.get(m.cur) : undefined;
  const curTop = at === undefined ? -1 : tops[at];

  // The open ticket stays in sight; when others come or go above it, it does not move.
  useLayoutEffect(() => {
    const el = box.current!;
    const before = held.current;
    const view = `${m.view}|${m.query}`;
    if (before.view !== view) el.scrollTop = 0;
    if (curTop >= 0) {
      const visible = before.top >= el.scrollTop - rowHeight && before.top <= el.scrollTop + el.clientHeight;
      if (before.view === view && before.cur === m.cur && before.top !== curTop && visible) el.scrollTop += curTop - before.top;
      else if (before.cur !== m.cur) {
        const above = curTop - groupHeight - (at! > 1 ? rowHeight : groupHeight);
        const below = curTop + rowHeight * 3 - el.clientHeight;
        if (el.scrollTop > above) el.scrollTop = above;
        else if (el.scrollTop < below) el.scrollTop = below;
      }
    }
    held.current = { view, cur: m.cur, top: curTop };
    setTop(el.scrollTop);
  }, [m.view, m.query, m.cur, curTop, at, rowHeight, groupHeight]);

  const first = firstAt(tops, top);
  const from = Math.max(0, first - AHEAD);
  const to = Math.min(items.length, firstAt(tops, top + height) + AHEAD);
  let group: Item | undefined;
  for (let i = first; i >= 0 && !group; i--) if (items[i]?.kind === "group") group = items[i];

  const minute = Math.floor(m.now / 60_000);
  return (
    <div
      ref={box} className={`rows${m.selected.size ? " picking" : ""}`} tabIndex={0} data-place="list"
      role="listbox" aria-multiselectable aria-label="Tickets" aria-activedescendant={m.cur ? `t-${m.cur}` : undefined}
      onScroll={(e) => {
        const next = e.currentTarget.scrollTop;
        // At once, so that no frame shows an empty place.
        if (firstAt(tops, next) !== first) flushSync(() => setTop(next));
      }}
      // A long press on a phone selects; then every tap does, until none is selected.
      onTouchStart={(e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
        press.current = { held: false, timer: setTimeout(() => { if (id) { press.current.held = true; m.toggle(id); } }, 450) };
      }}
      onTouchMove={() => clearTimeout(press.current.timer)}
      onTouchEnd={() => clearTimeout(press.current.timer)}
      onContextMenu={(e) => { if (m.narrow) e.preventDefault(); }}
      onClick={(e) => {
        const target = e.target as HTMLElement;
        const id = target.closest<HTMLElement>("[data-id]")?.dataset.id;
        if (!id || press.current.held) { press.current.held = false; return; }
        if (m.narrow && m.selected.size) m.toggle(id);
        else if (e.shiftKey && m.cur) m.selectRange(m.cur, id);
        else if (e.metaKey || e.ctrlKey || target.closest(".ck")) m.toggle(id);
        else m.openTicket(id);
      }}
    >
      {group && items[0]?.kind === "group" && <div className="grp stuck" aria-hidden><GroupName item={group} /></div>}
      <div className="all" role="presentation" style={{ height: tops[items.length] }}>
        {items.slice(from, to).map((item, i) => {
          const y = tops[from + i];
          if (item.kind === "group") return <div key={`g-${item.name}`} className="grp" style={{ top: y }} aria-hidden><GroupName item={item} /></div>;
          const row = m.desk.row(item.id);
          return row && (
            <Row
              key={(from + i) % SLOTS} row={row} y={y} minute={minute} current={item.id === m.cur} selected={m.selected.has(item.id)} done={item.done}
              fresh={m.desk.memory.isNew(row)} label={labelFor(m, row)} owner={ownerOf(m, row)} position={from + i + 1} size={items.length}
            />
          );
        })}
      </div>
    </div>
  );
}

const measured = new WeakMap<Item[], { row: number; tops: Float64Array }>();

/** Where every line begins. Once per list: a list never changes, it is replaced. */
function topsOf(items: Item[], row: number, group: number): Float64Array {
  const known = measured.get(items);
  if (known?.row === row) return known.tops;
  const tops = new Float64Array(items.length + 1);
  for (let i = 0; i < items.length; i++) tops[i + 1] = tops[i] + (items[i].kind === "row" ? row : group);
  measured.set(items, { row, tops });
  return tops;
}

function firstAt(tops: Float64Array, y: number): number {
  let low = 0;
  let high = tops.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (tops[mid] <= y) low = mid;
    else high = mid - 1;
  }
  return Math.min(low, Math.max(0, tops.length - 2));
}

const GroupName = ({ item }: { item: Item }) => item.kind === "group" && (
  <><span><b className={item.tone}>{item.name}</b>{count(item.count)}</span></>
);

/** One word on what goes on in a ticket, the most urgent first. */
function labelFor(m: InboxModel, row: DeskRow): string {
  const { desk } = m;
  if (row.outgoing) return "go:on its way";
  if (m.asking.has(row.id)) return "agent:asked";
  const claim = row.claim && Date.parse(row.claim.until) > m.now && !isMe(row.claim.actor, desk.me) ? row.claim : null;
  if (claim) return `${claim.actor.kind === "agent" ? "agent" : "person"}:writing`;
  if (desk.memory.unsent(row.id)) return "soon:unsent";
  if (row.proposal) return m.view === "approval" && row.proposal.confidence ? `agent:${Math.round(row.proposal.confidence * 100)}%` : "agent:draft";
  // Whose name follows is the one who is asked.
  if (row.handoff) return row.assignee?.kind === "person" && !isMe(row.assignee, desk.me) ? "ask:asks" : "ask:asks you";
  if (row.status === "open" || m.view === "waiting" || m.view === "hold" || m.view === "solved") return "";
  return `dim:${{ pending: "waiting", on_hold: "on hold", solved: "solved", closed: "closed" }[row.status]}`;
}

/** Who has it: the one who is at it right now, otherwise the one it belongs to. */
function ownerOf(m: InboxModel, row: DeskRow): string {
  const claim = row.claim && Date.parse(row.claim.until) > m.now ? row.claim.actor : null;
  const owner = claim ?? row.assignee;
  if (!owner) return "";
  return `${owner.kind === "agent" ? "agent" : isMe(owner, m.desk.me) ? "me" : "person"}:${isMe(owner, m.desk.me) ? "You" : firstName(owner.name)}`;
}

interface RowProps {
  row: DeskRow; y: number; minute: number; current: boolean; selected: boolean; done?: string; fresh: boolean; label: string; owner: string; position: number; size: number;
}

const Row = memo(function Row({ row, y, minute, current, selected, done, fresh, label, owner, position, size }: RowProps) {
  const now = minute * 60_000 + 30_000;
  const due = dueHere(row, now);
  const [tone, word] = done && !row.outgoing ? ["go", done] : label.split(":");
  const [whose, who] = owner.split(":");
  const wait = due ? due.waited : (now - Date.parse(row.lastAt)) / 60_000;
  const spoken = [
    row.requester.name, row.subject, row.priority === "urgent" || row.priority === "high" ? PRIORITY_WORD[row.priority] : "",
    due ? `waits ${spanWords(due.waited)}${due.state === "late" ? ", late" : ""}` : STATUS_WORD[row.status], word, who ? `with ${who}` : "",
  ].filter(Boolean).join(", ");
  return (
    <div
      id={`t-${row.id}`} data-id={row.id} role="option" aria-selected={selected || current} aria-posinset={position} aria-setsize={size} aria-label={spoken}
      className={`row${current ? " cur" : ""}${selected ? " sel" : ""}${done ? " done" : ""}${fresh ? " new" : ""}`} style={{ top: y }}
    >
      <span className="ck" title="Select (X)" />
      <span className={`m pr${row.priority === "urgent" ? " late" : ""}`} title={PRIORITY_WORD[row.priority]}>{row.priority === "urgent" ? "!!" : row.priority === "high" ? "!" : ""}</span>
      <span className="who">{row.requester.name}</span>
      <span className="co">{row.requester.company}</span>
      <span className="sj"><b>{row.subject}</b><span>{row.snippet}</span></span>
      <span className={`m st ${tone}`}>{word}</span>
      <span className={`m ow ${whose}`}>{who}</span>
      <span className={`m wt ${done || !due ? "" : due.state}`}>{span(wait)}</span>
    </div>
  );
});
