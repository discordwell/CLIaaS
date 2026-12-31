"use client";

import { useState } from "react";

const COUNTED: Array<[string, string]> = [["tickets", "tickets"], ["messages", "messages"], ["customers", "customers"], ["kbArticles", "articles"]];

/** One connected helpdesk: does it answer, and fetch what is in it. */
export default function Connection({ id, name }: { id: string; name: string }) {
  const [busy, setBusy] = useState<"" | "verify" | "export">("");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);

  const ask = async (what: "verify" | "export") => {
    setBusy(what);
    setSaid(null);
    try {
      const res = await fetch(`/api/connectors/${id}/${what}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(what === "export" ? { ingest: true } : {}) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      const counts = data.manifest?.counts as Record<string, number> | undefined;
      setSaid({ ok: true, text: what === "verify" ? `It answers${data.ticketCount ? `: ${data.ticketCount} tickets` : ""}.`
        : `Fetched ${counts ? COUNTED.filter(([k]) => counts[k]).map(([k, word]) => `${counts[k]} ${word}`).join(", ") || "nothing" : "everything"}.` });
    } catch (err) {
      setSaid({ ok: false, text: (err as Error).message || `${name} did not answer.` });
    }
    setBusy("");
  };

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <span className="min-w-[140px] font-medium text-ink">{name}</span>
      <span role="status" className={`min-w-0 flex-1 ${said?.ok ? "text-go" : "bad"}`}>{busy === "export" ? <span className="text-dim">Fetching. This can take minutes.</span> : said?.text}</span>
      <button className="btn" disabled={!!busy} onClick={() => ask("verify")}>{busy === "verify" ? "Asking" : "Check"}</button>
      <button className="btn" disabled={!!busy} onClick={() => ask("export")}>Fetch tickets</button>
    </li>
  );
}
