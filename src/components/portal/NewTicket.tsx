"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { call } from "./call";

interface Suggestion { id: string; title: string }

export default function NewTicket() {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [articles, setArticles] = useState<Suggestion[]>([]);

  // Perhaps an article answers it at once.
  useEffect(() => {
    if (subject.trim().length < 4) return setArticles([]);
    const timer = setTimeout(() => {
      void call<{ articles: Suggestion[] }>(`/api/portal/kb?q=${encodeURIComponent(subject.trim())}`).then((a) => setArticles((a?.articles ?? []).slice(0, 3)), () => setArticles([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [subject]);

  const send = async () => {
    setBusy(true);
    setError("");
    try {
      const made = await call<{ ticket: { id: string } }>("/api/portal/tickets", { subject, description: text });
      if (made) return router.push(`/portal/tickets/${encodeURIComponent(made.ticket.id)}`);
      setError("You were signed out. Copy your text, then sign in again.");
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  return (
    <>
      <Link href="/portal" className="link text-[13px] text-dim">Your tickets</Link>
      <h1 className="mt-1">Write to us</h1>
      <form className="mt-4 grid max-w-[66ch] gap-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <label className="field"><span>In a few words</span><input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} required maxLength={200} autoFocus /></label>
        {articles.length > 0 && (
          <div className="text-[14px]"><p className="text-dim">Perhaps this helps already:</p><ul>{articles.map((a) => <li key={a.id}><Link className="link text-ink" href={`/portal/kb/${encodeURIComponent(a.id)}`} target="_blank">{a.title}</Link></li>)}</ul></div>
        )}
        <label className="field"><span>What happened, and what did you expect?</span><textarea className="input" rows={8} value={text} onChange={(e) => setText(e.target.value)} required /></label>
        {error && <p className="bad" role="alert">{error}</p>}
        <div><button className="btn btn-main" disabled={busy}>{busy ? "Sending" : "Send"}</button></div>
      </form>
    </>
  );
}
