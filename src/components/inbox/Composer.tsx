"use client";

import { useEffect, useRef, useState } from "react";
import type { DeskRow, DeskThread, Proposal } from "@/lib/desk/types";
import type { InboxModel } from "./model";
import { Then } from "./Ticket";
import { firstName, staysHere } from "./words";
import { Way } from "./Way";

interface Props { m: InboxModel; row: DeskRow; thread?: DeskThread; kind: "reply" | "note" | "edit"; draft?: Proposal }

/** Where a person writes. The text is kept with every key, so it survives everything. */
export function Composer({ m, row, thread, kind, draft }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [start] = useState(() => m.desk.memory.text(row.id, kind) || (kind === "edit" ? draft?.body ?? "" : ""));
  const [empty, setEmpty] = useState(!start.trim());
  const stays = kind !== "note" && staysHere(thread?.sends, m.desk.sample);
  const crossedBy = kind === "note" ? null : m.crossedBy(row.id, kind);

  useEffect(() => {
    // A canned response or a macro put text in from outside.
    const put = (e: Event) => {
      const el = area.current!;
      el.focus();
      el.setRangeText((e as CustomEvent<string>).detail, el.selectionStart, el.selectionEnd, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    window.addEventListener("inbox-insert", put);
    return () => window.removeEventListener("inbox-insert", put);
  }, []);

  const send = (solve: boolean, press?: React.MouseEvent) => m.send(area.current!.value, solve ? "solved" : undefined, press);
  return (
    <div className={`comp${kind === "note" ? " nt" : ""}`}>
      <div className="to">
        {kind === "edit" ? <b>You change <span className="ag">{draft?.actor.name}</span>’s draft</b>
          : kind === "note" ? <><b>Note</b><span>only your team sees it</span></>
            : <b>Reply to {row.requester.name}</b>}
        {kind !== "note" && <Way m={m} thread={thread} row={row} />}
        <span className="sp" />
        {kind === "reply" && !m.desk.sample && <button onClick={(e) => m.open("canned", e.currentTarget.getBoundingClientRect())}>Canned response<kbd>/</kbd></button>}
        {kind === "reply" && <button onClick={() => m.write("note")}>Note instead</button>}
        {kind === "note" && <button onClick={() => m.write("reply")}>Reply instead</button>}
      </div>
      {crossedBy && <p className="crossed">{crossedBy} wrote while you were writing. Read it before you send.</p>}
      <textarea
        ref={area} defaultValue={start} data-place="composer" rows={kind === "edit" ? 12 : 5}
        aria-label={kind === "note" ? "Note" : "Reply"} placeholder={kind === "note" ? "What should the others know?" : `Your answer to ${firstName(row.requester.name)}`}
        onInput={(e) => { const { value } = e.currentTarget; setEmpty(!value.trim()); m.typed(row.id, kind, value); }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat) send(e.shiftKey && kind === "reply"); }
          else if (e.key === "Escape") { e.preventDefault(); m.leaveText(); }
          else if (e.key === "@" && kind === "note" && m.desk.people.length > 1) { e.preventDefault(); m.open("mention", e.currentTarget.getBoundingClientRect()); }
          else if (e.key === "/" && !e.currentTarget.value && kind === "reply" && !m.desk.sample) { e.preventDefault(); m.open("canned", e.currentTarget.getBoundingClientRect()); }
        }}
      />
      <div className="act">
        <button className={kind === "note" ? "yes noted" : "yes"} disabled={empty || !thread} onClick={(e) => send(false, e)}>{kind === "note" ? "Save note" : stays ? "Save without sending" : "Send"}<kbd>Ctrl Enter</kbd></button>
        {kind === "reply" && <button disabled={empty || !thread} onClick={(e) => send(true, e)}>{stays ? "Save and solve" : "Send and solve"}</button>}
        {kind === "note" && m.desk.people.length > 1 && <button onClick={(e) => m.open("mention", e.currentTarget.getBoundingClientRect())}>Name a teammate<kbd>@</kbd></button>}
        {kind === "edit" && <button onClick={() => { m.desk.memory.keep(row.id, "edit", ""); m.stopWriting(); }}>Back to the draft</button>}
        {kind === "edit" && draft && <Then m={m} draft={draft} />}
      </div>
    </div>
  );
}
