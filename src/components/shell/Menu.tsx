"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, ChevronsLeft, CircleUser, Menu as MenuIcon, Search, X } from "lucide-react";
import type { News } from "@/app/api/desk/news/route";
import { ago } from "@/lib/ago";
import { ENTRIES, entryOf, isUnder } from "./entries";
import { FOLDED } from "./fold";

export interface Me {
  name: string;
  sample: boolean;
  /** Signed in with an account; false when the desk is just files on this machine. */
  account: boolean;
  email?: string;
}

const SEEN = "cliaas-news-seen";

export default function Menu({ me }: { me: Me | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pop, setPop] = useState<"news" | "me" | null>(null);
  const [news, setNews] = useState<News[]>([]);
  const [seen, setSeen] = useState("");
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); setPop(null); }, [pathname]);
  useEffect(() => { setSeen(localStorage.getItem(SEEN) ?? ""); }, []);

  const look = useCallback(async () => {
    if (document.hidden) return;
    const res = await fetch("/api/desk/news").catch(() => null);
    if (res?.ok) setNews(((await res.json()) as { news: News[] }).news);
  }, []);
  useEffect(() => {
    void look();
    const timer = setInterval(look, 60_000);
    return () => clearInterval(timer);
  }, [look]);

  useEffect(() => {
    if (!pop) return;
    const away = (e: MouseEvent) => { if (!popRef.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[data-pop]")) setPop(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setPop(null); } };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc, true); };
  }, [pop]);

  const fresh = news.some((n) => n.at > seen);
  const openNews = () => {
    setOpen(false);
    setPop(pop === "news" ? null : "news");
    if (news[0]) localStorage.setItem(SEEN, news[0].at);
  };
  const closeNews = () => { if (news[0]) setSeen(news[0].at); };
  // Read once shown: the mark stays while the list is open, so that one sees what was new.
  const popBefore = useRef(pop);
  useEffect(() => { if (popBefore.current === "news" && pop !== "news") closeNews(); popBefore.current = pop; });

  const search = () => { setOpen(false); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true, cancelable: true })); };
  const fold = () => {
    const root = document.documentElement;
    if (root.dataset.menu === "folded") delete root.dataset.menu;
    else root.dataset.menu = "folded";
    localStorage.setItem(FOLDED, root.dataset.menu ?? "");
  };
  const signOut = async () => {
    await fetch("/api/auth/signout", { method: "POST" }).catch(() => null);
    window.location.href = "/sign-in";
  };

  const here = entryOf(pathname);
  // A visitor of the sample desk gets nowhere else, so nothing else is offered; until we know, show what everybody has.
  const entries = ENTRIES.filter((e) => e.sample || (me && !me.sample));

  return (
    <>
      <div className="phone-bar">
        <button onClick={() => { setPop(null); setOpen(!open); }} aria-label={open ? "Close menu" : "Menu"} aria-expanded={open}>{open ? <X /> : <MenuIcon />}</button>
        <b>{here?.name ?? "CLIaaS"}</b>
        <button onClick={search} aria-label="Search"><Search /></button>
        <button onClick={openNews} data-pop aria-label="News" aria-expanded={pop === "news"}><Bell />{fresh && <span className="new" />}</button>
      </div>
      <nav className={`menu${isUnder(pathname, "/tickets") ? " rail" : ""}${open ? " open" : ""}`} aria-label="Main">
        <Link href="/tickets" className="brand" aria-label="CLIaaS, inbox"><span>CLIaaS</span><i>C</i></Link>
        {entries.map(({ href, name, icon: Icon }) => (
          <Link key={href} href={href} className="it" data-name={name} aria-label={name} aria-current={here?.href === href ? "page" : undefined}>
            <Icon aria-hidden /><span>{name}</span>
          </Link>
        ))}
        <span className="gap" />
        <button className="it" data-name="Search (Ctrl K)" aria-label="Search" onClick={search}><Search aria-hidden /><span>Search</span><kbd>Ctrl K</kbd></button>
        <button className="it" data-name="News" data-pop aria-label="News" aria-expanded={pop === "news"} onClick={openNews}>
          <Bell aria-hidden /><span>News</span>{fresh && <span className="new" />}
        </button>
        {me && !me.sample && (
          <button className="it" data-name={me.name} data-pop aria-label={me.name} aria-expanded={pop === "me"} onClick={() => { setOpen(false); setPop(pop === "me" ? null : "me"); }}>
            <CircleUser aria-hidden /><span>{me.name}</span>
          </button>
        )}
        <button className="it fold" data-name="Show names" aria-label="Fold the menu" onClick={fold}><ChevronsLeft aria-hidden /><span>Fold</span></button>
      </nav>
      {pop === "news" && (
        <div className="pop" ref={popRef} role="dialog" aria-label="News">
          <h2>News</h2>
          {!news.length && <p>Nothing waits for you. When an agent hands a ticket over, a teammate gives you one or names you in a note, or a customer is not happy, it is here.</p>}
          {news.map((n) => (
            <Link key={n.id} href={`/tickets/${encodeURIComponent(n.number)}`} className={n.at > seen ? "new-one" : undefined}>
              <time>{ago(n.at)}</time>
              <span className={n.agent ? "text-agent" : undefined}>{n.who}</span> {{ handoff: "hands over", assign: "gave you", mention: "names you in", rated: "is not happy with our answer on" }[n.what]} <b className="font-medium text-ink">{n.subject}</b>
              {n.why && <small>{n.why}</small>}
            </Link>
          ))}
        </div>
      )}
      {pop === "me" && me && (
        <div className="pop" ref={popRef} role="dialog" aria-label="Account">
          <h2>{me.name}{me.email && <small>{me.email}</small>}</h2>
          {me.account ? (
            <>
              <Link href="/settings/profile">Name and password</Link>
              <button onClick={signOut}>Sign out</button>
            </>
          ) : (
            <p>This desk is files on this machine, so there are no accounts. Set CLIAAS_USER to be called by your name.</p>
          )}
        </div>
      )}
    </>
  );
}
