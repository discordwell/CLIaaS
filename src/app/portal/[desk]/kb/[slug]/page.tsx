import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import ArticleText from "@/components/ArticleText";
import Helped from "@/components/portal/Helped";
import { plain } from "@/lib/article-text";
import { articleSeen, publicArticles } from "@/lib/portal/articles";
import { portalDesk, type PortalDesk } from "@/lib/portal/desk";
import { actingFor } from "@/lib/workspace-in-hand";

export const dynamic = "force-dynamic";

interface Props { params: Promise<{ desk: string; slug: string }> }

const find = cache(async (slug: string, ref: string) => {
  const desk = (await portalDesk(slug)) as PortalDesk | null;
  const id = decodeURIComponent(ref);
  const article = desk && (await actingFor(desk.workspaceId, () => publicArticles(desk.workspaceId))).find((a) => a.id === id || (!!a.slug && a.slug === id));
  return desk && article ? { desk, article } : null;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { desk, slug } = await params;
  const article = (await find(desk, slug))?.article;
  return article ? { title: article.metaTitle ?? article.title, description: article.metaDescription ?? plain(article.body).slice(0, 160) } : {};
}

export default async function ArticlePage({ params }: Props) {
  const { desk: short, slug } = await params;
  const found = await find(short, slug);
  if (!found) notFound();
  const { desk, article } = found;
  await actingFor(desk.workspaceId, () => articleSeen(article.id));
  return (
    <>
      <Link href={`/portal/${desk.slug}`} className="link text-[13px] text-dim">Articles</Link>
      <h1 className="mt-1">{article.title}</h1>
      <div className="mt-4"><ArticleText>{article.body}</ArticleText></div>
      <Helped desk={desk.slug} article={article.id} />
    </>
  );
}
