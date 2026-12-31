"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface Tag { name: string; tickets: number }

export default function Tags({ tags }: { tags: Tag[] }) {
  const router = useRouter();
  const [open, setOpen] = useState<{ name: string; how: "rename" | "remove" } | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const twin = open?.how === "rename" ? tags.find((t) => t.name === name.trim() && t.name !== open.name) : undefined;

  const change = async (from: string, to: string | null) => {
    setError("");
    setBusy("0");
    let done = 0;
    try {
      for (;;) {
        const res = await fetch("/api/desk/tags", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from, to }) });
        const answer = (await res.json()) as { ok?: boolean; error?: string; done: number; left: number };
        if (!res.ok || !answer.ok) throw new Error(answer.error);
        done += answer.done;
        setBusy(String(done));
        if (!answer.left || !answer.done) break;
      }
      setOpen(null);
    } catch (err) {
      setError((err as Error).message || "That did not work. Try again.");
    }
    setBusy("");
    router.refresh();
  };

  return (
    <>
      <p className="mt-1 max-w-[60ch] text-dim">Each change stands in the history of the tickets it touches.</p>
      {error && <p className="bad mt-3" role="alert">{error}</p>}
      <ul className="list mt-4 max-w-[640px]">
        {tags.map((t) => (
          <li key={t.name} className="flex min-h-[44px] flex-wrap items-center gap-x-3 py-1">
            {open?.name === t.name && open.how === "rename" ? (
              <form className="flex flex-1 flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void change(t.name, name); }}>
                <input className="input !w-56" autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label={`New name for ${t.name}`} maxLength={60} />
                <button className="btn btn-main" disabled={!!busy || !name.trim() || name.trim() === t.name}>{twin ? "Put together" : "Rename"}</button>
                <button type="button" className="btn btn-bare" onClick={() => setOpen(null)}>Cancel</button>
                {twin && <span className="hint">“{twin.name}” exists already on {twin.tickets} {twin.tickets === 1 ? "ticket" : "tickets"}.</span>}
              </form>
            ) : (
              <>
                <Link className="min-w-0 flex-1 truncate text-ink hover:underline" href={`/tickets?view=all&q=${encodeURIComponent(t.name)}`}>{t.name}</Link>
                <span className="mono text-dim">{t.tickets} {t.tickets === 1 ? "ticket" : "tickets"}</span>
                {open?.name === t.name ? (
                  <><button className="btn !border-late !text-late" autoFocus disabled={!!busy} onClick={() => change(t.name, null)}>Take it off all</button><button className="btn btn-bare" onClick={() => setOpen(null)}>Keep</button></>
                ) : (
                  <span className="flex"><button className="btn btn-bare" onClick={() => { setOpen({ name: t.name, how: "rename" }); setName(t.name); }}>Rename</button><button className="btn btn-bare btn-bad" onClick={() => setOpen({ name: t.name, how: "remove" })}>Remove</button></span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {busy && <p role="status" className="mt-3 text-dim">{busy} tickets changed</p>}
    </>
  );
}
