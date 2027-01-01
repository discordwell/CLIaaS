import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import ArticleForm from "@/components/articles/ArticleForm";
import Page from "@/components/Page";
import { toMarkdown } from "@/lib/article-text";
import { deskAndRight } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Edit article" };
export const dynamic = "force-dynamic";

export default async function EditArticlePage({ params }: { params: Promise<{ id: string }> }) {
  const id = decodeURIComponent((await params).id);
  const { desk, mayChange } = await deskAndRight("kb:edit");
  const library = await desk.store.library();
  const article = library.find((a) => a.id === id);
  if (!article) notFound();
  if (!mayChange) redirect(`/kb/${encodeURIComponent(id)}`);
  return (
    <Page title="Edit article" back={{ href: `/kb/${encodeURIComponent(id)}`, name: article.title }}>
      <ArticleForm article={{ ...article, body: toMarkdown(article.body) }} categories={[...new Set(library.map((a) => a.category).filter(Boolean))].sort()} />
    </Page>
  );
}
