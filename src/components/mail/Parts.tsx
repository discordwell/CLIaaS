"use client";

import { useState } from "react";
import type { DeskMessage } from "@/lib/desk/types";

/** What a mail had beside its text: who else got it, and what stood below. */
export function Beside({ mail }: { mail: NonNullable<DeskMessage["mail"]> }) {
  const [open, setOpen] = useState(false);
  const { cc, rest } = mail;
  if (!cc?.length && !rest) return null;
  return (
    <>
      {cc && cc.length > 0 && <p><small>Also to {cc.join(", ")}</small></p>}
      {rest && <p><button className="more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide signature and earlier mails" : "Signature and earlier mails"}</button></p>}
      {open && rest && <p className="whitespace-pre-wrap text-dim [overflow-wrap:anywhere]">{rest}</p>}
    </>
  );
}

/** Beside an answer the customer did not get. What became of it stands in the history a moment later. */
export function Resend({ ticket, messageId, words = "send it again" }: { ticket: string; messageId: string; words?: string }) {
  const [state, setState] = useState<"" | "busy" | "failed">("");
  const send = async () => {
    setState("busy");
    const res = await fetch(`/api/desk/tickets/${ticket}/resend`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId }) }).catch(() => null);
    setState(res?.ok ? "" : "failed");
  };
  return <button className="more" disabled={state === "busy"} onClick={() => void send()}>{state === "busy" ? "sending" : state === "failed" ? "no connection, try again" : words}</button>;
}
