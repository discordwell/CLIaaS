"use client";

import Link from "next/link";
import type { DeskRow } from "@/lib/desk/types";
import type { InboxModel, MenuKind } from "./model";
import { PRIORITY_WORD, STATUS_WORD, isMe, shortDate } from "./words";

/** Who is asking, and what the ticket is set to. Every value opens its menu. */
export default function Side({ m, row }: { m: InboxModel; row: DeskRow }) {
  const thread = m.desk.thread(row.id);
  const { requester, assignee } = row;
  const value = (kind: MenuKind, label: string, text: string, key: string, tone = "") => (
    <button className="pv" data-menu={kind} aria-haspopup="menu" onClick={(e) => m.open(kind, e.currentTarget.getBoundingClientRect())}>
      <span>{label}</span><span className={tone}>{text}</span><kbd>{key}</kbd>
    </button>
  );
  return (
    <aside className="side" aria-label="Customer">
      <div className="sh">
        <h2>{requester.name}</h2>
        {requester.email && <a className="m" href={`mailto:${requester.email}`}>{requester.email}</a>}
        <button className="close" onClick={() => m.toggleSide()} aria-label="Fold the customer"><kbd>]</kbd></button>
      </div>
      <section>
        {value("status", "Status", STATUS_WORD[row.status], "S")}
        {value("priority", "Priority", PRIORITY_WORD[row.priority], "P", row.priority === "urgent" ? "late" : "")}
        {value("assign", "Has it", assignee ? (isMe(assignee, m.desk.me) ? "You" : assignee.name) : "Nobody", "I", assignee?.kind === "agent" ? "ag" : "")}
        {value("tags", "Tags", row.tags.join(", ") || "None", "T")}
      </section>
      {(requester.company || requester.plan) && (
        <section>
          <h3>{requester.company ?? "Plan"}</h3>
          {requester.plan && <div className="pv"><span>Plan</span><span>{requester.plan}</span></div>}
        </section>
      )}
      <section>
        <h3>Ticket</h3>
        <div className="pv"><span>Opened</span><span>{shortDate(row.createdAt)}</span></div>
        {row.source && <div className="pv"><span>From</span><span>{row.source}</span></div>}
      </section>
      {!!thread?.others.length && (
        <section>
          <h3>Other tickets</h3>
          {thread.others.map((o) => (
            <button key={o.id} className="ot" onClick={() => m.openTicket(o.id)}><span>{o.subject}</span><span className="m">{o.status === "pending" ? "waiting" : o.status.replace("_", " ")}</span></button>
          ))}
        </section>
      )}
      {!m.desk.sample && <section><Link className="ot" href={`/tickets/${encodeURIComponent(row.id)}/more`}><span>Merge, split, side conversations</span></Link></section>}
    </aside>
  );
}
