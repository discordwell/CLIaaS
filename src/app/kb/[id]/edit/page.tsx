import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ArticleForm from "@/components/articles/ArticleForm";
import Page from "@/components/Page";
import { toMarkdown } from "@/lib/article-text";
import { deskOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Edit article" };
export const dynamic = "force-dynamic";

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const library = await (await deskOfPage()).store.library();
  const article = library.find((a) => a.id === id);
  if (!article) notFound();
  return (
    <Page title="Edit article" back={{ href: `/kb/${encodeURIComponent(id)}`, name: article.title }}>
      <ArticleForm article={{ ...article, body: toMarkdown(article.body) }} categories={[...new Set(library.map((a) => a.category).filter(Boolean))].sort()} />
    </Page>
  );
}
