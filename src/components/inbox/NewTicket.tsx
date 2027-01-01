"use client";

import { useEffect, useRef, useState } from "react";
import type { Found } from "@/app/api/desk/find/route";
import { searchable } from "@/lib/desk/searchable";
import { PRIORITIES } from "@/lib/desk/types";
import { NOTHING_WRITTEN, type TicketForm } from "./memory";
import type { InboxModel } from "./model";
import { Sheet } from "./Sheet";
import { PRIORITY_WORD } from "./words";

type Customer = Found["customers"][number];

const WAYS = [["phone", "Phone"], ["email", "E-mail"], ["chat", "Chat"], ["web", "Form"]] as const;

const same = (a: string, b: string | undefined) => b !== undefined && searchable(a.trim()) === searchable(b.trim());
const factsOf = (c: Customer) => [c.email, c.phone, c.company].filter(Boolean).join(", ") || "no address";

/** A ticket for somebody who phoned or came by. A customer we know stays one customer, and what is typed is kept until the ticket is made. */
export function NewTicket({ m }: { m: InboxModel }) {
  const [form, setForm] = useState<TicketForm>(() => m.desk.memory.form);
  const [answer, setAnswer] = useState<{ for: string; customers: Customer[] }>({ for: "", customers: [] });
  const [chosen, setChosen] = useState<Customer | "new" | null>(null);
  const [active, setActive] = useState(-1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const element = useRef<HTMLFormElement>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current!.focus(), []);

  const change = (part: Partial<TicketForm>) => {
    const next = { ...form, ...part };
    setForm(next);
    m.desk.memory.keepForm(next);
  };

  const typed = form.who.trim();
  // Copied from a mail: "Mina Park <mina@shop.com>".
  const [, called = typed, address = typed] = /^"?(.*?)"?\s*<([^<>]+)>$/.exec(typed) ?? [];
  const isMail = /^[^\s@]+@[^\s@]+$/.test(address);
  useEffect(() => {
    if (typed.length < 2) return;
    let here = true;
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/desk/find?q=${encodeURIComponent(isMail ? address : typed)}`).catch(() => null);
      if (here && res?.ok) setAnswer({ for: typed, customers: ((await res.json()) as Found).customers });
    }, 80);
    return () => { here = false; clearTimeout(timer); };
  }, [typed, isMail, address]);

  // While the next letters are asked for, the last answer stays.
  const found = typed.length > 1 ? answer.customers : [];
  // Somebody who is called exactly so, or has this address, is most likely meant.
  const exact = found.filter((c) => same(called, c.name) || same(address, c.email) || same(typed, c.phone));
  const known = chosen === "new" ? null : chosen ?? (exact.length === 1 ? exact[0] : null);
  const offered = chosen || known ? [] : found;

  const pick = (c: Customer) => { setChosen(c); setActive(-1); change({ who: c.name }); };

  async function create(open: boolean) {
    if (!element.current!.reportValidity()) return;
    if (!known && chosen !== "new" && exact.length > 1) return setError(`${exact.length} customers are called ${called}. Choose one, or say that it is somebody new.`);
    const email = form.email.trim() || (isMail ? address : "");
    setBusy(true);
    const made = await m.desk.create({
      subject: form.subject, body: form.body, priority: form.priority, channel: form.way,
      requester: {
        ...(known ? { id: known.id, name: known.name, email: known.email } : { ...(called && called !== address ? { name: called } : isMail ? {} : { name: typed }), ...(email ? { email } : {}) }),
        ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      },
    });
    setBusy(false);
    if (!made.row) return setError(made.error ?? "That did not work.");
    m.desk.memory.keepForm(NOTHING_WRITTEN);
    m.made(made.row, open);
  }

  return (
    <Sheet m={m} title="New ticket">
      <form
        ref={element} className="new-ticket" onSubmit={(e) => { e.preventDefault(); void create(false); }}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!e.repeat && !busy) void create(e.shiftKey); } }}
      >
        <div className="who-asks">
          <label>Who asks
            <input
              ref={first} required autoComplete="off" placeholder="Name, e-mail address or phone number" value={form.who}
              role="combobox" aria-expanded={offered.length > 0} aria-controls="ib-known" aria-activedescendant={active >= 0 ? `known-${active}` : undefined}
              onChange={(e) => { setChosen(null); setActive(-1); setError(""); change({ who: e.target.value }); }}
              onKeyDown={(e) => {
                const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
                if (step && offered.length) { e.preventDefault(); setActive((a) => Math.max(-1, Math.min(offered.length - 1, a + step))); }
                else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && offered[active]) { e.preventDefault(); pick(offered[active]); }
              }}
            />
          </label>
          {known && <p className="known"><b>{known.name}</b><span>{factsOf(known)}</span><button type="button" onClick={() => setChosen("new")}>Somebody else</button></p>}
          {chosen === "new" && <p className="known"><span>A new customer</span>{found.length > 0 && <button type="button" onClick={() => setChosen(null)}>Somebody we know</button>}</p>}
          {offered.length > 0 && (
            <div id="ib-known" role="listbox" aria-label="Customers we know" className="opts">
              {offered.map((c, i) => (
                <button key={c.ref} id={`known-${i}`} type="button" role="option" aria-selected={i === active} tabIndex={-1} data-active={i === active || undefined} onClick={() => pick(c)}>
                  <span className="name">{c.name}</span><span className="m hint">{factsOf(c)}</span>
                </button>
              ))}
              {exact.length > 1 && <button type="button" tabIndex={-1} onClick={() => setChosen("new")}><span className="name">Somebody new</span></button>}
            </div>
          )}
        </div>
        <div className="two">
          <label>How<select value={form.way} onChange={(e) => change({ way: e.target.value })}>{WAYS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          {!known?.phone && <label>Phone number<input type="tel" autoComplete="off" value={form.phone} onChange={(e) => change({ phone: e.target.value })} /></label>}
          {!known && !isMail && typed && <label>E-mail address<input type="email" autoComplete="off" value={form.email} onChange={(e) => change({ email: e.target.value })} /></label>}
        </div>
        <label>Subject<input required autoComplete="off" value={form.subject} onChange={(e) => change({ subject: e.target.value })} /></label>
        <label>What they need<textarea required rows={6} value={form.body} onChange={(e) => change({ body: e.target.value })} /></label>
        <label>Priority<select value={form.priority} onChange={(e) => change({ priority: e.target.value as TicketForm["priority"] })}>{PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_WORD[p]}</option>)}</select></label>
        {error && <p className="late" role="alert">{error}</p>}
        <div className="act">
          <button className="yes" disabled={busy}>Create<kbd>Ctrl Enter</kbd></button>
          <button type="button" disabled={busy} onClick={() => void create(true)}>Create and open<kbd>Ctrl Shift Enter</kbd></button>
        </div>
      </form>
    </Sheet>
  );
}
