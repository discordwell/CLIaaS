"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Found } from "@/app/api/desk/find/route";
import { ENTRIES } from "@/components/shell/entries";
import { unfilled } from "@/lib/canned/merge";
import { searchable } from "@/lib/desk/searchable";
import { PRIORITIES, STATUSES, type Policy } from "@/lib/desk/types";
import { Body } from "./Body";
import type { InboxModel } from "./model";
import { NewTicket } from "./NewTicket";
import { Sheet } from "./Sheet";
import { matcher } from "./views";
import { PRIORITY_WORD, STATUS_WORD, count, isMe } from "./words";

export default function Menus({ m }: { m: InboxModel }) {
  switch (m.menu) {
    case null: return null;
    case "palette": return <Palette m={m} />;
    case "help": return <Help m={m} />;
    case "new": return <NewTicket m={m} />;
    case "article": return <Article m={m} />;
    default: return <Pick key={m.menu} m={m} {...choices(m)} />;
  }
}

interface Choice { id: string; label: string; hint?: string; on?: boolean; tone?: string; pick: () => void }
interface Choices { label: string; choices: Choice[]; filter?: string; /** Offer what was typed as a new one. */ create?: (text: string) => Choice | null; /** Always last, whatever was typed. */ also?: Choice; wide?: boolean }

function choices(m: InboxModel): Choices {
  const { desk } = m;
  const rows = m.targets().map((id) => desk.row(id)).filter((r) => r !== undefined);
  const same = (test: (r: (typeof rows)[number]) => boolean) => rows.length > 0 && rows.every(test);
  switch (m.menu) {
    case "status":
      return { label: "Status", choices: STATUSES.map((s) => ({ id: s, label: STATUS_WORD[s], on: same((r) => r.status === s), pick: () => m.setStatus(s) })) };
    case "priority":
      return { label: "Priority", choices: PRIORITIES.map((p) => ({ id: p, label: PRIORITY_WORD[p], on: same((r) => r.priority === p), pick: () => m.setPriority(p) })) };
    case "assign":
      return {
        label: "Give to", filter: "Give to",
        choices: [
          ...desk.people.map(({ invited, ...p }) => ({ id: `${p.kind}:${p.id ?? p.name}`, label: isMe(p, desk.me) ? "You" : p.name, hint: p.kind === "agent" ? "agent" : invited ? "not here yet" : undefined, tone: p.kind === "agent" ? "ag" : "", on: same((r) => !!r.assignee && isMe(r.assignee, p)), pick: () => m.assign(p) })),
          { id: "nobody", label: "Nobody", on: same((r) => !r.assignee), pick: () => m.assign(null) },
        ],
      };
    case "tags": {
      const used = new Map<string, number>();
      for (const r of desk.all()) for (const t of r.tags) used.set(t, (used.get(t) ?? 0) + 1);
      const on = (t: string) => same((r) => r.tags.includes(t));
      return {
        label: "Tags", filter: "Add or remove a tag",
        choices: [...used].sort((a, b) => Number(on(b[0])) - Number(on(a[0])) || b[1] - a[1]).map(([t, n]) => ({ id: t, label: t, hint: count(n), on: on(t), pick: () => m.toggleTag(t) })),
        create: (text) => (used.has(text) ? null : { id: `new:${text}`, label: `New tag “${text}”`, pick: () => m.toggleTag(text) }),
      };
    }
    case "canned":
      return {
        label: "Canned responses", filter: "Canned response", wide: true,
        choices: m.canned.map((c) => ({ id: c.id, label: c.title, hint: c.body.replace(/\s+/g, " ").slice(0, 60), pick: () => insert(m, m.fill(c.body)) })),
        also: { id: "make", label: m.canned.length ? "Write or change canned responses" : "Write the first canned response", pick: () => { m.close(); m.navigate("/automation/replies"); } },
      };
    case "mention":
      return {
        label: "Name a teammate", filter: "Teammate",
        choices: desk.people.filter((p) => p.kind === "person" && !isMe(p, desk.me)).map((p) => ({ id: p.id ?? p.name, label: p.name, pick: () => insert(m, `@${p.name} `) })),
      };
    default: {
      const set = (policy: Policy) => () => { void desk.setPolicy(policy); m.close(); };
      const { mode, minConfidence } = desk.policy;
      return {
        label: "What agents may do", wide: true,
        choices: [
          { id: "ask", label: "Agents ask before they send", on: mode === "propose", pick: set({ mode: "propose", minConfidence }) },
          ...[0.95, 0.9, 0.8, 0.7].map((c) => ({ id: String(c), label: `Agents send by themselves above ${Math.round(c * 100)}% sure`, on: mode === "send" && Math.abs(minConfidence - c) < 0.001, pick: set({ mode: "send", minConfidence: c }) })),
        ],
      };
    }
  }
}

/** Into the text field, where the cursor stands. */
function insert(m: InboxModel, text: string) {
  m.close("composer");
  const gaps = unfilled(text);
  if (gaps.length) m.desk.say({ text: `Nothing is known for ${gaps.join(" and ")}. Fill it in yourself.`, tone: "bad" }, 0);
  window.dispatchEvent(new CustomEvent("inbox-insert", { detail: text }));
}

/** A short list to choose from with arrows, digits, typing or a finger. */
function Pick({ m, label, choices, filter, create, also, wide }: Choices & { m: InboxModel }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(() => Math.max(0, filter ? 0 : choices.findIndex((c) => c.on)));
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<React.CSSProperties>({ opacity: 0 });
  const typed = searchable(text.trim());
  const made = typed && create ? create(text.trim().toLowerCase()) : null;
  const shown = [...choices.filter((c) => !typed || searchable(c.label).includes(typed)).slice(0, 60), ...(made ? [made] : []), ...(also ? [also] : [])];
  // Without a field to type into, letters still go to the choice they name.
  const letters = useRef({ text: "", at: 0 });
  const jump = (key: string) => {
    const now = Date.now();
    letters.current = { text: (now - letters.current.at < 1_000 ? letters.current.text : "") + key.toLowerCase(), at: now };
    const { text: wanted } = letters.current;
    setActive(shown.findIndex((c) => c.label.toLowerCase().split(" ").some((_, i, words) => words.slice(i).join(" ").startsWith(wanted)) || c.id.startsWith(wanted)));
  };

  useLayoutEffect(() => {
    const el = box.current!;
    (el.querySelector("input") ?? el).focus();
    if (m.narrow) return setSpot({});
    // Beside what opened it, or beside the value it changes.
    const anchor = m.menuAt ?? [...document.querySelectorAll<HTMLElement>(`.ib [data-menu="${m.menu}"]`)].find((x) => x.offsetParent)?.getBoundingClientRect()
      ?? document.querySelector(".ib .tick .th")!.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = el;
    const under = anchor.bottom + h < innerHeight - 4;
    setSpot({ left: Math.max(4, Math.min(anchor.left, innerWidth - w - 8)), ...(under ? { top: anchor.bottom } : { top: Math.max(4, anchor.top - h) }) });
  }, [m]);

  useEffect(() => { box.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }); }, [active]);

  return (
    <>
      <div className="veil" onMouseDown={() => m.close()} />
      <div
        ref={box} className={`menu${wide ? " wide" : ""}`} role={filter ? "dialog" : "menu"} aria-label={label} tabIndex={-1} style={spot} aria-activedescendant={filter ? undefined : `pick-${active}`}
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (step) { e.preventDefault(); setActive((a) => (Math.max(a, step < 0 ? 0 : -1) + step + shown.length) % Math.max(1, shown.length)); }
          else if (e.key === "Enter") { e.preventDefault(); if (!e.repeat) { shown[active]?.pick(); setText(""); } }
          else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); m.close(); }
          else if (!filter && /^[1-9]$/.test(e.key)) { e.preventDefault(); shown[Number(e.key) - 1]?.pick(); }
          else if (!filter && /^[\p{L} ]$/u.test(e.key) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); jump(e.key); }
        }}
      >
        <div className="title">{label}</div>
        {filter && <input role="combobox" aria-expanded aria-controls="ib-pick" aria-activedescendant={`pick-${active}`} value={text} placeholder={filter} aria-label={filter} onChange={(e) => { setText(e.target.value); setActive(0); }} />}
        <div className="opts" id="ib-pick" role={filter ? "listbox" : undefined}>
          {shown.map((c, i) => (
            <button key={c.id} id={`pick-${i}`} {...(filter ? { role: "option", "aria-selected": !!c.on } : { role: "menuitemradio", "aria-checked": !!c.on })} tabIndex={-1} data-active={i === active || undefined} onMouseMove={() => active !== i && setActive(i)} onClick={c.pick}>
              <span className="tickmark m" aria-hidden>{c.on ? "x" : ""}</span><span className={`name ${c.tone ?? ""}`}>{c.label}</span>
              {c.hint && <span className="m hint">{c.hint}</span>}
              {!filter && <kbd>{i + 1}</kbd>}
            </button>
          ))}
          {!shown.length && <p>Nothing found.</p>}
        </div>
      </div>
    </>
  );
}

/** Everything that can be done here, and every ticket by its number, name or subject. */
function Palette({ m }: { m: InboxModel }) {
  const [text, setText] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => input.current!.focus(), []);
  useEffect(() => { list.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" }); }, [active]);

  const typed = searchable(text.trim());
  const { extras } = m;
  // Customers and articles are not in the browser: the desk looks for them.
  const [others, setOthers] = useState<{ for: string; customers: Found["customers"]; articles: Found["articles"] }>({ for: "", customers: [], articles: [] });
  useEffect(() => {
    if (typed.length < 2) return;
    let here = true;
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/desk/find?q=${encodeURIComponent(typed)}`).catch(() => null);
      if (here && res?.ok) setOthers({ for: typed, ...((await res.json()) as Found) });
    }, 120);
    return () => { here = false; clearTimeout(timer); };
  }, [typed]);
  const found = useMemo(() => {
    const words = typed.split(/\s+/);
    const commands = m.commands().filter((c) => c.can && c.name !== "All commands" && !(m.narrow && (c.group === "List" || c.name === "All keys")) && words.every((w) => searchable(c.name).includes(w)))
      .map((c) => ({ id: c.name, name: c.name, group: c.group as string, keys: c.keys, run: c.run }))
      .sort((a, b) => (typed ? Number(searchable(b.name).startsWith(typed)) - Number(searchable(a.name).startsWith(typed)) : 0));
    const test = typed.length > 1 ? matcher(typed, m.desk.me, m.now) : null;
    const tickets = test ? m.desk.all().filter(test).slice(0, 8)
      .map((t) => ({ id: t.id, name: `${t.subject}, ${t.requester.name}`, group: "Tickets", keys: `#${t.number}`, run: () => m.openTicket(t.id) })) : [];
    // Under what was found for fewer letters nothing moves while the new answer is on its way.
    const { customers, articles } = typed.length > 1 && typed.startsWith(others.for) ? others : { customers: [], articles: [] };
    return typed ? [
      ...commands.slice(0, 8), ...tickets,
      ...customers.map((c) => ({ id: c.ref, name: [c.name, c.company ?? c.email].filter(Boolean).join(", "), group: "Customers", keys: undefined, run: () => m.navigate(`/customers/${encodeURIComponent(c.ref)}`) })),
      ...articles.map((a) => ({ id: a.id, name: a.title, group: "Articles", keys: undefined, run: () => m.navigate(`/kb/${encodeURIComponent(a.id)}`) })),
    ] : commands;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `extras` counts up when macros have arrived
  }, [m, typed, extras, others]);

  const run = (i: number) => {
    const chosen = found[i];
    if (!chosen) return;
    m.close();
    chosen.run();
  };
  return (
    <>
      <div className="veil dim" onMouseDown={() => m.close()} />
      <div className="pal" role="dialog" aria-modal aria-label="All commands">
        <input
          ref={input} value={text} placeholder="Do something, or find a ticket, a customer, an article" aria-label="Do something, or find a ticket, a customer, an article" role="combobox" aria-expanded aria-controls="ib-pal" aria-activedescendant={found[active] ? `p-${active}` : undefined}
          onChange={(e) => { setText(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
            if (step) { e.preventDefault(); setActive((a) => (a + step + found.length) % Math.max(1, found.length)); }
            else if (e.key === "Enter") { e.preventDefault(); run(active); }
            else if (e.key === "Escape") { e.preventDefault(); m.close(); }
          }}
        />
        <div className="opts" ref={list} id="ib-pal" role="listbox">
          {found.map((c, i) => (
            <div key={`${c.group}-${c.id}`}>
              {c.group !== found[i - 1]?.group && <div className="title" aria-hidden>{c.group}</div>}
              <button id={`p-${i}`} role="option" aria-selected={i === active} tabIndex={-1} data-active={i === active || undefined} onMouseMove={() => active !== i && setActive(i)} onClick={() => run(i)}>
                <span className="name">{c.name}</span>{c.keys && <kbd>{c.keys}</kbd>}
              </button>
            </div>
          ))}
          {!found.length && <p>Nothing found.</p>}
        </div>
      </div>
    </>
  );
}

const FINDS = [
  ["tag:billing", "has this tag"], ["from:lena", "asked by a person or company"], ["to:me", "who has it; also a name or nobody"],
  ["is:urgent", "also high, open, solved, late, writing"], ["has:draft", "also has:handover"], ["“two words”", "exactly these"],
];

function Help({ m }: { m: InboxModel }) {
  const commands = m.commands().filter((c) => c.keys);
  return (
    <Sheet m={m} title="Keys">
      <div className="keys">
        {(["Ticket", "List", "Desk", "Views"] as const).map((group) => (
          <section key={group}>
            <h2>{group}</h2>
            {commands.filter((c) => c.group === group).map((c) => <div key={c.name}><span>{c.name}</span><kbd>{c.keys}</kbd></div>)}
            {group === "Ticket" && <><div><span>Send</span><kbd>Ctrl Enter</kbd></div><div><span>Send and solve</span><kbd>Ctrl Shift Enter</kbd></div>{!m.desk.sample && <div><span>Canned response, in an empty reply</span><kbd>/</kbd></div>}</>}
            {group === "List" && <div><span>Scroll the ticket</span><kbd>Space</kbd></div>}
          </section>
        ))}
        <section>
          <h2>Go to</h2>
          {ENTRIES.filter((e) => e.sample || !m.desk.sample).map((e) => <div key={e.href}><span>{e.name}</span><kbd>G {e.key.toUpperCase()}</kbd></div>)}
        </section>
        <section>
          <h2>Search finds</h2>
          {FINDS.map(([word, what]) => <div key={word}><span>{what}</span><kbd>{word}</kbd></div>)}
        </section>
      </div>
    </Sheet>
  );
}

function Article({ m }: { m: InboxModel }) {
  const { source, article } = m.reading!;
  return (
    <Sheet m={m} title={article?.title ?? source.title}>
      <div className="article">
        {source.quote && <blockquote>{source.quote}</blockquote>}
        {article && <Body text={article.body} markdown />}
      </div>
    </Sheet>
  );
}
