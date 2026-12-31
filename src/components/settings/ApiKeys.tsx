"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ago, day } from "@/lib/ago";

interface Key { id: string; name: string; prefix: string; lastUsedAt: string | null; createdAt: string }

export default function ApiKeys() {
  const [keys, setKeys] = useState<Key[] | null>(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/api-keys").catch(() => null);
    if (!res?.ok) return setError("The keys could not be loaded. Try again in a moment.");
    setKeys(((await res.json()) as { keys: Key[] }).keys);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const make = async () => {
    setError("");
    const res = await fetch("/api/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, scopes: ["*"] }) }).catch(() => null);
    const answer = (await res?.json().catch(() => null)) as { rawKey?: string; error?: string } | null;
    if (!res?.ok || !answer?.rawKey) return setError(answer?.error ?? "The key could not be made. Try again.");
    setFresh({ name, key: answer.rawKey });
    setCopied(false);
    setName("");
    void load();
  };
  const revoke = async (id: string) => {
    setAsked(null);
    const res = await fetch(`/api/api-keys/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError("The key still works: it could not be revoked. Try again.");
    void load();
  };

  return (
    <>
      <p className="mt-1 max-w-[62ch] text-dim">
        Whoever has a key works on this desk as an agent. What agents may send by themselves you decide under <Link className="link" href="/automation/agents">Agents</Link>.
      </p>
      {error && <p className="bad mt-4" role="alert">{error}</p>}
      {fresh && (
        <div className="mt-5 border-y border-ink py-4" role="status">
          <h2>The key for {fresh.name}</h2>
          <p className="text-dim">It is shown this once. Give it to the program as CLIAAS_API_KEY.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <input className="input mono min-w-0 flex-1 basis-64" readOnly value={fresh.key} onFocus={(e) => e.target.select()} aria-label="API key" />
            <button className="btn btn-main" onClick={async () => { await navigator.clipboard.writeText(fresh.key).catch(() => null); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
            <button className="btn btn-bare" onClick={() => setFresh(null)}>Close</button>
          </div>
        </div>
      )}
      <form className="mt-5 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void make(); }}>
        <label className="field"><span>Name of the program</span><input className="input !w-64" value={name} onChange={(e) => setName(e.target.value)} placeholder="Claude Code on my laptop" required maxLength={60} /></label>
        <button className="btn btn-main" disabled={!name.trim()}>Make a key</button>
      </form>
      {!keys && !error && <p className="mt-5 text-dim">Loading</p>}
      {!!keys?.length && (
        <ul className="list mt-6">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <span className="min-w-0 flex-1 basis-40 truncate font-medium text-ink">{k.name}</span>
              <span className="mono text-dim">{k.prefix}…</span>
              <span className="w-40 text-dim">{k.lastUsedAt ? `used ${ago(k.lastUsedAt)}` : `made ${day(k.createdAt)}, not used`}</span>
              {asked === k.id ? <><button className="btn !border-late !text-late" autoFocus onClick={() => revoke(k.id)}>Revoke it</button><button className="btn btn-bare" onClick={() => setAsked(null)}>Keep</button></>
                : <button className="btn btn-bare btn-bad" onClick={() => setAsked(k.id)}>Revoke</button>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
