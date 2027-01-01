"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { plain } from "@/lib/article-text";
import { call } from "./call";

interface Line { id: string; title: string; body: string; categoryPath: string[] }

export default function Articles({ desk, first }: { desk: string; first: Line[] }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Line[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const words = query.trim();
    if (!words) { setFound(null); setError(""); return; }
    let stale = false;
    const timer = setTimeout(() => {
      call<{ articles: Line[] }>(desk, `kb?q=${encodeURIComponent(words)}`)
        .then((a) => { if (!stale) { setFound(a?.articles ?? []); setError(""); } }, (err: Error) => { if (!stale) setError(err.message); });
    }, 200);
    return () => { stale = true; clearTimeout(timer); };
  }, [query, desk]);

  const articles = found ?? first;
  const shelves = Map.groupBy(articles, (a) => a.categoryPath[0] ?? "");
  const write = <Link className="link text-ink" href={`/portal/${desk}/write`}>Write to us</Link>;
  return (
    <>
      <h1>How can we help?</h1>
      <input className="input mt-3 !h-11 !text-[16px]" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the articles" aria-label="Search the articles" />
      {error ? <p className="bad mt-6">{error}</p> : !articles.length ? <p className="mt-6 text-dim">Nothing found. {write}</p> : (
        <>
          {[...shelves].sort(([a], [b]) => a.localeCompare(b)).map(([category, list]) => (
            <section key={category} className="!mt-7">
              {category && <h2>{category}</h2>}
              <ul className="list items">
                {list.map((a) => <li key={a.id}><Link href={`/portal/${desk}/kb/${encodeURIComponent(a.id)}`} className="block py-2.5"><span className="font-medium text-ink">{a.title}</span><span className="block truncate text-dim">{plain(a.body)}</span></Link></li>)}
              </ul>
            </section>
          ))}
          <p className="mt-8 text-dim">Not what you are looking for? {write}</p>
        </>
      )}
    </>
  );
}
