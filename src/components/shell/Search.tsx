"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Found } from "@/app/api/desk/find/route";
import { searchable, searchWords } from "@/lib/desk/searchable";
import { ENTRIES } from "./entries";

interface Hit { group: string; name: string; hint?: string; href: string }

const PAGES: Hit[] = [
  ...ENTRIES.map((e) => ({ name: e.name, href: e.href, hint: `G ${e.key.toUpperCase()}` })),
  { name: "Rules", href: "/automation" }, { name: "Saved replies", href: "/automation/replies" }, { name: "What agents may do", href: "/automation/agents" },
  { name: "New article", href: "/kb/new" }, { name: "Name and password", href: "/settings/profile" }, { name: "Team", href: "/settings/team" },
  { name: "Reply times", href: "/settings/reply-times" }, { name: "Tags", href: "/settings/tags" }, { name: "Plan and billing", href: "/billing" },
  { name: "Import tickets", href: "/import" }, { name: "E-mail", href: "/settings/email" }, { name: "Other helpdesks", href: "/settings/connections" },
  { name: "Webhooks", href: "/settings/webhooks" }, { name: "API keys", href: "/settings/api-keys" }, { name: "Documentation", href: "/docs" },
].map((p) => ({ group: "Pages", ...p }));

/** Ctrl K on every page: tickets, customers, articles and pages. The inbox has its own, which can also act on the open ticket. */
export default function Search({ sample }: { sample: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ for: string; hits: Hit[] }>({ for: "", hits: [] });
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "k" || e.defaultPrevented) return;
      e.preventDefault();
      setQuery("");
      setAt(0);
      setOpen((was) => !was);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const wanted = query.trim();
  useEffect(() => {
    if (!open || wanted.length < 2) return;
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      const res = await fetch(`/api/desk/find?q=${encodeURIComponent(wanted)}`, { signal: stop.signal }).catch(() => null);
      if (!res?.ok) return;
      const { tickets, customers, articles } = (await res.json()) as Found;
      setFound({
        for: wanted,
        hits: [
          ...tickets.map((t) => ({ group: "Tickets", name: t.subject, hint: `${t.who} #${t.number}`, href: `/tickets/${encodeURIComponent(t.number)}` })),
          ...customers.map((c) => ({ group: "Customers", name: c.name, hint: c.company ?? c.email, href: `/customers/${encodeURIComponent(c.ref)}` })),
          ...articles.map((a) => ({ group: "Articles", name: a.title, hint: a.category, href: `/kb/${encodeURIComponent(a.id)}` })),
        ],
      });
      setAt(0);
    }, 120);
    return () => { stop.abort(); clearTimeout(timer); };
  }, [wanted, open]);

  const hits = useMemo(() => {
    const words = searchWords(wanted);
    const allowed = sample ? PAGES.filter((p) => ENTRIES.some((e) => e.sample && e.href === p.href)) : PAGES;
    const pages = words.length ? allowed.filter((p) => words.every((w) => searchable(p.name).includes(w))) : allowed.slice(0, ENTRIES.length);
    return [...(wanted.length < 2 ? [] : found.hits), ...pages];
  }, [wanted, found, sample]);

  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" }); }, [at]);

  if (!open) return null;
  const go = (hit: Hit | undefined) => { if (hit) { setOpen(false); router.push(hit.href); } };
  const searching = wanted.length > 1 && found.for !== wanted;
  return (
    <div className="fixed inset-0 z-90 flex items-start justify-center bg-ink/20 sm:pt-[14vh]" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
      <div role="dialog" aria-modal="true" aria-label="Search" className="flex max-h-dvh w-full max-w-[580px] flex-col bg-paper sm:max-h-[64vh] sm:border sm:border-ink">
        <div className="flex items-center border-b border-hair">
          <input
            autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setAt(0); }} placeholder="Search tickets, customers, articles"
            className="h-12 min-w-0 flex-1 px-4 text-[16px] text-ink outline-none placeholder:text-dim" role="combobox" aria-expanded aria-controls={id} aria-activedescendant={hits[at] ? `${id}-${at}` : undefined}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(at + 1, hits.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); go(hits[at]); }
              else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
            }}
          />
          <button className="px-4 py-3 text-[13px] text-dim" onClick={() => setOpen(false)}>Close</button>
        </div>
        <div ref={list} id={id} role="listbox" aria-label="Found" className="overflow-y-auto pb-2">
          {hits.map((hit, i) => (
            <div key={`${hit.group} ${hit.href}`}>
              {hits[i - 1]?.group !== hit.group && <p className="px-4 pb-1 pt-3 text-[12.5px] text-dim">{hit.group}</p>}
              <button
                id={`${id}-${i}`} role="option" aria-selected={i === at} tabIndex={-1} onMouseMove={() => setAt(i)} onClick={() => go(hit)}
                className={`flex w-full items-baseline gap-4 px-4 py-[7px] text-left text-[14px] text-ink ${i === at ? "bg-wash" : ""}`}
              >
                <span className="min-w-0 flex-1 truncate">{hit.name}</span>
                {hit.hint && <span className="max-w-[45%] shrink-0 truncate text-[12.5px] text-dim">{hit.hint}</span>}
              </button>
            </div>
          ))}
          {!hits.length && <p className="px-4 py-3 text-[14px] text-dim">{searching ? "Searching" : "Nothing found."}</p>}
        </div>
      </div>
    </div>
  );
}
