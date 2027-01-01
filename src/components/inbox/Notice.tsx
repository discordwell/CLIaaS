"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { Pending } from "./desk-client";
import type { InboxModel } from "./model";
import { many, staysHere } from "./words";

/** The last thing that happened, and the way back from it. */
export function Notice({ m }: { m: InboxModel }) {
  const { desk } = m;
  const { notice } = desk;
  if (desk.live && !notice) return null;
  return (
    <>
      {!desk.live && !desk.signedOut && !notice?.out?.unheard && <span className="late">Not connected. Trying again.</span>}
      {notice && (
        <span className={`notice${notice.tone === "bad" ? " late" : ""}`}>
          <span>{notice.out ? <Going m={m} out={notice.out} /> : notice.text}</span>
          {notice.undo && <button onClick={() => m.undo()}>Undo<kbd>Z</kbd></button>}
          {notice.ticketId && <button onClick={() => { desk.hush(); m.openTicket(notice.ticketId!); }}>Open</button>}
          {notice.href && <Link href={notice.href.to}>{notice.href.name}</Link>}
          {notice.tone === "bad" && !notice.href && <button onClick={() => desk.hush()}>Close</button>}
        </span>
      )}
    </>
  );
}

/** How long an answer can still be taken back. It says "sent" only when the desk has said so. */
function Going({ m, out }: { m: InboxModel; out: Pending }) {
  const left = useSeconds(out.goesAt);
  const [{ ref }] = out.steps;
  const n = out.steps.length;
  const who = n > 1 ? many(n, "answer") : `Answer to ${m.desk.row(ref)?.requester.name ?? "the customer"}`;
  if (out.unheard) return <>No connection. {who}: {n > 1 ? "they go" : "it goes"} out when there is one.</>;
  const stays = staysHere(m.desk.thread(ref)?.sends, m.desk.sample);
  const does = stays ? (n > 1 ? "are stored" : "is stored") : n > 1 ? "go out" : "goes out";
  // Read aloud once, not every second.
  return <><span className="hid">{who} {does} in a moment.</span><span aria-hidden>{who} {does} {left > 0 ? `in ${left} s` : "now"}</span></>;
}

export function useSeconds(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, []);
  return Math.max(0, Math.ceil((until - now - 200) / 1_000));
}
