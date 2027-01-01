"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { call, withFiles } from "./call";
import { ChooseFiles } from "./Files";
import { keep } from "./remembered";

interface Suggestion { id: string; title: string }

/** A customer writes: no account, no password. `knownAs`: the address of somebody who came by a mailed link. */
export default function Write({ desk, title, knownAs }: { desk: string; title: string; knownAs?: string }) {
  const router = useRouter();
  const [draft, setDraft] = useState({ name: "", email: knownAs ?? "", subject: "", text: "", website: "" });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [articles, setArticles] = useState<Suggestion[]>([]);
  const set = (field: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [field]: e.target.value });
  const subject = draft.subject.trim();

  // Perhaps an article answers it at once.
  useEffect(() => {
    if (subject.length < 4) return setArticles([]);
    const timer = setTimeout(() => {
      void call<{ articles: Suggestion[] }>(desk, "kb/suggest", { query: subject }).then((a) => setArticles((a?.articles ?? []).slice(0, 3)), () => setArticles([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [subject, desk]);

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const made = await call<{ key?: string; number: string; subject: string }>(desk, "tickets", withFiles(draft, files));
      if (made?.key) {
        keep(desk, { key: made.key, number: made.number, subject: made.subject });
        return router.push(`/portal/${desk}/t/${made.key}?sent`);
      }
      setDraft({ ...draft, subject: "", text: "" });
      setFiles([]);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      <h1>{title}</h1>
      <form className="mt-4 grid max-w-[66ch] gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="field"><span>Your name</span><input className="input" value={draft.name} onChange={set("name")} required maxLength={80} autoComplete="name" /></label>
          <label className="field"><span>Your e-mail</span><input className="input" type="email" value={draft.email} onChange={set("email")} readOnly={!!knownAs} required maxLength={320} autoComplete="email" autoCapitalize="none" /></label>
        </div>
        <label className="field"><span>What is it about? A few words</span><input className="input" value={draft.subject} onChange={set("subject")} required maxLength={200} /></label>
        {articles.length > 0 && (
          <div className="text-[14px]"><p className="text-dim">Perhaps this helps already:</p><ul>{articles.map((a) => <li key={a.id}><Link className="link text-ink" href={`/portal/${desk}/kb/${encodeURIComponent(a.id)}`} target="_blank">{a.title}</Link></li>)}</ul></div>
        )}
        <label className="field"><span>Your message</span><textarea className="input" rows={8} value={draft.text} onChange={set("text")} required maxLength={20_000} /></label>
        <ChooseFiles files={files} set={setFiles} />
        {/* For programs that fill in every field. A person never gets here. */}
        <label className="absolute -left-[9999px]" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" name="website" value={draft.website} onChange={set("website")} /></label>
        {error && <p className="bad" role="alert">{error}</p>}
        <div><button className="btn btn-main" disabled={busy}>{busy ? "Sending" : "Send"}</button></div>
      </form>
    </>
  );
}
