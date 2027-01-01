import type { Metadata } from "next";
import { redirect } from "next/navigation";
import ArticleForm from "@/components/articles/ArticleForm";
import Page from "@/components/Page";
import { deskAndRight } from "@/lib/desk/page";

export const metadata: Metadata = { title: "New article" };
export const dynamic = "force-dynamic";

export default async function NewArticlePage({ searchParams }: { searchParams: Promise<{ title?: string }> }) {
  const { desk, mayChange } = await deskAndRight("kb:edit");
  if (!mayChange) redirect("/kb");
  const library = await desk.store.library();
  const { title } = await searchParams;
  return (
    <Page title="New article" back={{ href: "/kb", name: "Articles" }}>
      <ArticleForm categories={[...new Set(library.map((a) => a.category).filter(Boolean))].sort()} title={title?.slice(0, 200)} />
    </Page>
  );
}
