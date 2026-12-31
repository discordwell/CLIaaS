"use client";

import Link from "next/link";
import type { InboxModel } from "./model";

/** The last thing that happened, and the way back from it. */
export function Notice({ m }: { m: InboxModel }) {
  const { desk } = m;
  const { notice } = desk;
  if (desk.live && !notice) return null;
  return (
    <>
      {!desk.live && !desk.signedOut && <span className="late">Not connected. Trying again.</span>}
      {notice && (
        <span className={`notice${notice.tone === "bad" ? " late" : ""}`}>
          <span>{notice.text}</span>
          {notice.undo && <button onClick={() => m.undo()}>Undo<kbd>Z</kbd></button>}
          {notice.ticketId && <button onClick={() => { desk.hush(); m.openTicket(notice.ticketId!); }}>Open</button>}
          {notice.href && <Link href={notice.href.to}>{notice.href.name}</Link>}
          {notice.tone === "bad" && !notice.href && <button onClick={() => desk.hush()}>Close</button>}
        </span>
      )}
    </>
  );
}
