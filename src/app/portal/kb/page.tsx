"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { call } from "@/components/portal/call";
import { plain } from "@/lib/article-text";

interface Line { id: string; title: string; body: string; categoryPath: string[] }

export default function PortalArticlesPage() {
  const [query, setQuery] = useState("");
  const [articles, setArticles] = useState<Line[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stale = false;
    const timer = setTimeout(() => {
      call<{ articles: Line[] }>(`/api/portal/kb?q=${encodeURIComponent(query.trim())}`)
        .then((a) => { if (!stale) { setArticles(a?.articles ?? []); setError(""); } }, (err: Error) => { if (!stale) setError(err.message); });
    }, query ? 200 : 0);
    return () => { stale = true; clearTimeout(timer); };
  }, [query]);

  const shelves = Map.groupBy(articles ?? [], (a) => a.categoryPath[0] ?? "");
  return (
    <>
      <h1>How can we help?</h1>
      <input className="input mt-3 !h-11 !text-[16px]" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the articles" aria-label="Search the articles" />
      {error ? <p className="bad mt-6">{error}</p> : !articles ? <p className="mt-6 text-dim">Loading</p> : !articles.length ? (
        <p className="mt-6 text-dim">{query ? "Nothing found." : "There are no articles yet."} <Link className="link" href="/portal/tickets/new">Write to us</Link></p>
      ) : [...shelves].sort(([a], [b]) => a.localeCompare(b)).map(([category, list]) => (
        <section key={category} className="!mt-7">
          {category && <h2>{category}</h2>}
          <ul className="list items">
            {list.map((a) => <li key={a.id}><Link href={`/portal/kb/${encodeURIComponent(a.id)}`} className="block py-2.5"><span className="font-medium text-ink">{a.title}</span><span className="block truncate text-dim">{plain(a.body)}</span></Link></li>)}
          </ul>
        </section>
      ))}
    </>
  );
}
