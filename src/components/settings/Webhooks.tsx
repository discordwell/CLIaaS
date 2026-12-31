"use client";

import { useCallback, useEffect, useState } from "react";
import { ago } from "@/lib/ago";

interface Hook { id: string; url: string; events: string[]; secret: string; enabled: boolean }
interface Log { id: string; event: string; status: string; responseCode: number | null; timestamp: string; error?: string }

/** What this program really tells: nothing is offered that never comes. */
const EVENTS: Array<[string, string]> = [["ticket.created", "a ticket came in"], ["message.created", "a reply or a note was written"], ["ticket.updated", "a ticket was changed"], ["ticket.resolved", "a ticket was solved"]];

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

export default function Webhooks() {
  const [hooks, setHooks] = useState<Hook[] | null>(null);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<string[]>(["ticket.created", "message.created"]);

  const load = useCallback(async () => {
    try { setHooks((await call<{ webhooks: Hook[] }>("/api/webhooks")).webhooks); } catch (err) { setError((err as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const act = async (run: () => Promise<unknown>) => {
    setError("");
    try { await run(); await load(); return true; } catch (err) { setError((err as Error).message); return false; }
  };

  return (
    <>
      <p className="mt-1 max-w-[62ch] text-dim">When something happens here, this program posts it to the address you give. Each post is signed with the secret: X-CLIaaS-Signature is sha256= and the HMAC of the body.</p>
      {error && <p className="bad mt-4" role="alert">{error}</p>}
      {!hooks && !error && <p className="mt-5 text-dim">Loading</p>}
      {!!hooks?.length && <ul className="list mt-5">{hooks.map((h) => <Line key={h.id} hook={h} act={act} />)}</ul>}
      {hooks && (
        <form className="mt-7 grid max-w-[560px] gap-3" onSubmit={async (e) => { e.preventDefault(); if (await act(() => call("/api/webhooks", "POST", { url, events }))) setUrl(""); }}>
          <h2>New webhook</h2>
          <label className="field"><span>Address, with https</span><input className="input" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required /></label>
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-[13px] text-dim">Tell it when</legend>
            {EVENTS.map(([event, words]) => (
              <label key={event} className="flex items-center gap-2.5"><input type="checkbox" className="check" checked={events.includes(event)} onChange={(e) => setEvents(e.target.checked ? [...events, event] : events.filter((x) => x !== event))} />{words} <span className="mono text-dim">{event}</span></label>
            ))}
          </fieldset>
          <div><button className="btn btn-main" disabled={!url.trim() || !events.length}>Add</button></div>
        </form>
      )}
    </>
  );
}

function Line({ hook, act }: { hook: Hook; act: (run: () => Promise<unknown>) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState(false);
  const [logs, setLogs] = useState<Log[] | null>(null);
  const [tried, setTried] = useState("");
  const look = () => call<{ logs: Log[] }>(`/api/webhooks/${hook.id}/logs`).then((a) => setLogs([...a.logs].reverse().slice(0, 10)), () => setLogs([]));
  const test = async () => {
    setTried("Posting");
    const said = await call<{ success: boolean; responseCode: number | null; error?: string }>("/api/webhooks/test", "POST", { url: hook.url, secret: hook.secret }).catch((err: Error) => ({ success: false, responseCode: null, error: err.message }));
    setTried(said.success ? `It answered ${said.responseCode}.` : `It failed: ${said.error}`);
  };
  return (
    <li className="py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input type="checkbox" role="switch" className="check" checked={hook.enabled} aria-label={`${hook.url}: on`} onChange={(e) => act(() => call(`/api/webhooks/${hook.id}`, "PATCH", { enabled: e.target.checked }))} />
        <span className={`mono min-w-0 flex-1 basis-56 truncate text-ink ${hook.enabled ? "" : "opacity-50"}`}>{hook.url}</span>
        <button className="btn btn-bare" aria-expanded={open} onClick={() => { setOpen(!open); if (!open) void look(); }}>{open ? "Less" : "More"}</button>
        {asked ? <><button className="btn !border-late !text-late" autoFocus onClick={() => act(() => call(`/api/webhooks/${hook.id}`, "DELETE"))}>Delete it</button><button className="btn btn-bare" onClick={() => setAsked(false)}>Keep</button></>
          : <button className="btn btn-bare btn-bad" onClick={() => setAsked(true)}>Delete</button>}
      </div>
      {open && (
        <div className="mt-2 grid gap-2 pl-[27px]">
          <p className="text-dim">Hears: {hook.events.map((e) => EVENTS.find(([x]) => x === e)?.[1] ?? e).join(", ")}</p>
          <p>Secret <span className="mono break-all text-ink">{hook.secret}</span></p>
          <p className="flex flex-wrap items-center gap-3"><button className="btn" onClick={test}>Post a test</button><span role="status">{tried}</span></p>
          {logs && (logs.length ? (
            <ul>{logs.map((l) => <li key={l.id} className="flex flex-wrap gap-x-4"><span className="mono">{l.event}</span><span className={l.status === "success" ? "text-go" : "text-late"}>{l.status === "success" ? "arrived" : l.error ?? "failed"}</span><span className="text-dim">{ago(l.timestamp)}</span></li>)}</ul>
          ) : <p className="text-dim">Nothing was posted yet.</p>)}
        </div>
      )}
    </li>
  );
}
