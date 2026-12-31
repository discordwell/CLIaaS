"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import ArticleText from "@/components/ArticleText";
import type { Article } from "@/lib/desk/types";

const READERS: Array<[NonNullable<Article["visibility"]>, string]> = [
  ["public", "Customers and agents"], ["internal", "Only the team and agents"], ["draft", "Nobody yet (draft)"],
];

export default function ArticleForm({ article, categories, title: suggested }: { article?: Article; categories: string[]; title?: string }) {
  const router = useRouter();
  const start = { title: article?.title ?? suggested ?? "", body: article?.body ?? "", category: article?.category ?? "", visibility: article?.visibility ?? "public" };
  const [draft, setDraft] = useState(start);
  const [look, setLook] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const changed = (Object.keys(start) as Array<keyof typeof start>).some((k) => start[k] !== draft[k]);
  const back = article ? `/kb/${encodeURIComponent(article.id)}` : "/kb";

  // Closing the tab on half an article asks first.
  useEffect(() => {
    if (!changed || busy) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [changed, busy]);

  const save = async () => {
    setBusy(true);
    setError("");
    const res = await fetch(article ? `/api/desk/articles/${encodeURIComponent(article.id)}` : "/api/desk/articles", {
      method: article ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft),
    }).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as { article?: Article; error?: string } | null;
    if (!res?.ok || !answer?.article) {
      setBusy(false);
      return setError(answer?.error ?? "It could not be saved. Your text is still here; try again.");
    }
    router.push(`/kb/${encodeURIComponent(answer.article.id)}`);
    router.refresh();
  };

  return (
    <form className="mt-5 grid max-w-[720px] gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}
      onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void save(); } }}>
      <label className="field"><span>Title: the question as a customer would ask it</span>
        <input className="input" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} autoFocus={!article} required maxLength={200} />
      </label>
      <div>
        <div className="mb-1 flex items-baseline justify-between text-[13px] text-dim">
          <label htmlFor="article-body">Text</label>
          <button type="button" className="link" onClick={() => setLook(!look)}>{look ? "Write on" : "See how it looks"}</button>
        </div>
        {look ? <div className="min-h-[340px] border border-hair p-4"><ArticleText>{draft.body || "Nothing written yet."}</ArticleText></div>
          : <textarea id="article-body" className="input min-h-[340px]" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} required />}
        <p className="hint mt-1">**bold**, - list, 1. steps, ## heading, [text](https://…)</p>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="field min-w-[200px] flex-1"><span>Category</span>
          <input className="input" list="article-categories" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} maxLength={120} />
          <datalist id="article-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="field"><span>Who reads it</span>
          <select className="input" value={draft.visibility} onChange={(e) => setDraft({ ...draft, visibility: e.target.value as Article["visibility"] & string })}>
            {READERS.map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
      </div>
      {error && <p className="bad" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button className="btn btn-main" disabled={busy || !changed}>{busy ? "Saving" : "Save"}</button>
        <Link className="btn btn-bare" href={back}>Cancel</Link>
      </div>
    </form>
  );
}
