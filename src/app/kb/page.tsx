import type { Metadata } from "next";
import Link from "next/link";
import Page, { Empty } from "@/components/Page";
import { plain } from "@/lib/article-text";
import { daysAgo } from "@/lib/ago";
import { deskAndRight } from "@/lib/desk/page";
import { searchable, searchWords } from "@/lib/desk/searchable";

export const metadata: Metadata = { title: "Articles" };
export const dynamic = "force-dynamic";

const DAYS = 90;
const READERS = { public: "", internal: "team only", draft: "draft" };

export default async function ArticlesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const { desk, mayChange } = await deskAndRight("kb:edit");
  const [all, { proposals }] = await Promise.all([desk.store.library(), desk.store.activity(daysAgo(DAYS))]);
  const words = searchWords(q);
  const articles = all.filter((a) => { const text = words.length ? searchable(`${a.title}\n${a.category}\n${a.body}`) : ""; return words.every((w) => text.includes(w)); });
  const used = new Map<string, number>();
  for (const p of proposals) if (p.state === "sent") for (const id of new Set(p.sources.map((s) => s.id))) used.set(id, (used.get(id) ?? 0) + 1);
  const shelves = Map.groupBy(articles, (a) => a.category);

  return (
    <Page title="Articles" actions={
      <>
        {all.length > 0 && <form className="w-full sm:w-64"><input className="input" type="search" name="q" defaultValue={q} placeholder="Search" aria-label="Search articles" /></form>}
        {mayChange && <Link className="btn btn-main" href="/kb/new">New article</Link>}
      </>
    }>
      {!all.length ? (
        <Empty title="No articles yet">
          Agents answer from your articles and name the sentence they rest on. Start with the question you answer most often.
        </Empty>
      ) : (
        <>
          <p className="mt-1 text-dim">
            {articles.length} {articles.length === 1 ? "article" : "articles"}{q && <> found for “{q}”</>}. Agents answer from these.
          </p>
          {[...shelves].sort(([a], [b]) => a.localeCompare(b)).map(([category, list]) => (
            <section key={category} className="!mt-7">
              <h2>{category || "Without a category"}</h2>
              <ul className="list items !mt-2">
                {list.sort((a, b) => a.title.localeCompare(b.title)).map((a) => (
                  <li key={a.id}>
                    <Link href={`/kb/${encodeURIComponent(a.id)}`} className="flex items-baseline gap-4 py-2">
                      <span className="min-w-0 flex-1 truncate"><span className="font-medium text-ink">{a.title}</span> <span className="text-dim">{plain(a.body)}</span></span>
                      {a.visibility && READERS[a.visibility] && <span className="shrink-0 text-wait">{READERS[a.visibility]}</span>}
                      {used.has(a.id) && <span className="hidden shrink-0 text-agent sm:block" title={`Answers sent in the last ${DAYS} days that rest on this article`}>{used.get(a.id)} {used.get(a.id) === 1 ? "answer" : "answers"}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
    </Page>
  );
}
