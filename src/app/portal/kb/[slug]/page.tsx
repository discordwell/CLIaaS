"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import ArticleText from "@/components/ArticleText";
import { call } from "@/components/portal/call";

export default function PortalArticlePage() {
  const { slug } = useParams<{ slug: string }>();
  const [article, setArticle] = useState<{ id: string; title: string; body: string } | null>(null);
  const [error, setError] = useState("");
  const [voted, setVoted] = useState<"" | "yes" | "no">("");

  useEffect(() => {
    call<{ article: { id: string; title: string; body: string } }>(`/api/portal/kb/${slug}`).then((a) => setArticle(a?.article ?? null), (err: Error) => setError(err.message));
  }, [slug]);

  const vote = (helpful: boolean) => {
    setVoted(helpful ? "yes" : "no");
    void call(`/api/portal/kb/${slug}/feedback`, { helpful }).catch(() => undefined);
  };

  return (
    <>
      <Link href="/portal/kb" className="link text-[13px] text-dim">Articles</Link>
      {error ? <h1 className="mt-1">{error}</h1> : !article ? <p className="mt-4 text-dim">Loading</p> : (
        <>
          <h1 className="mt-1">{article.title}</h1>
          <div className="mt-4"><ArticleText>{article.body}</ArticleText></div>
          <div className="mt-10 flex flex-wrap items-center gap-2 border-t border-hair pt-4" role="status">
            {voted === "" ? <><span className="mr-2">Did this help?</span><button className="btn" onClick={() => vote(true)}>Yes</button><button className="btn" onClick={() => vote(false)}>No</button></>
              : voted === "yes" ? <span className="text-dim">Good to know. Thank you.</span> : <span>Then <Link className="link text-ink" href="/portal/tickets/new">write to us</Link>.</span>}
          </div>
        </>
      )}
    </>
  );
}
