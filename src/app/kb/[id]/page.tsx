import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import ArticleText from "@/components/ArticleText";
import Page from "@/components/Page";
import DeleteArticle from "@/components/articles/DeleteArticle";
import { day, daysAgo } from "@/lib/ago";
import { deskAndRight } from "@/lib/desk/page";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  const { desk, mayChange } = await deskAndRight("kb:edit");
  const article = (await desk.store.library()).find((a) => a.id === decodeURIComponent(id));
  return article && { desk, article, mayChange };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.article.title ?? "Articles" };
}

const READERS = { public: "Customers and agents read it", internal: "Only the team and agents read it", draft: "Draft: nobody reads it yet" };
const DAYS = 90;

export default async function ArticlePage({ params }: Props) {
  const found = await load((await params).id);
  if (!found) notFound();
  const { article, desk, mayChange } = found;
  const [{ proposals }, rows] = await Promise.all([desk.store.activity(daysAgo(DAYS)), desk.rows()]);
  const answers = [...new Set(proposals.filter((p) => p.state === "sent" && p.sources.some((s) => s.id === article.id)).map((p) => p.ticketId))]
    .flatMap((id) => rows.find((r) => r.id === id) ?? []);

  return (
    <Page title={article.title} back={{ href: "/kb", name: "Articles" }} actions={mayChange && (
      <>
        <Link className="btn" href={`/kb/${encodeURIComponent(article.id)}/edit`}>Edit</Link>
        <DeleteArticle id={article.id} title={article.title} />
      </>
    )}>
      <p className="mt-1 text-dim">
        {article.category && `${article.category}. `}{READERS[article.visibility ?? "public"]}.{article.updatedAt && ` Changed ${day(article.updatedAt)}.`}
      </p>
      <div className="mt-6"><ArticleText>{article.body}</ArticleText></div>
      {answers.length > 0 && (
        <section>
          <h2>Agents answered from it</h2>
          <ul className="list items max-w-[68ch]">
            {answers.slice(0, 10).map((t) => (
              <li key={t.id}><Link className="flex gap-4 py-2" href={`/tickets/${encodeURIComponent(t.number)}`}><span className="min-w-0 flex-1 truncate text-ink">{t.subject}</span><span className="mono text-dim">#{t.number}</span></Link></li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}
