"use client";

import { useCallback, useEffect, useState } from "react";

interface Member { id: string; email: string | null; name: string; role: string; status: string }

const ROLES: Record<string, string> = { admin: "Admin: also team, webhooks, keys", agent: "Teammate: answers tickets", viewer: "Viewer: only reads" };

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

export default function Team({ me }: { me: string }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<{ name: string; url: string } | null>(null);
  const [asked, setAsked] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setMembers((await call<{ users: Member[] }>("/api/users")).users); } catch (err) { setError((err as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (run: () => Promise<unknown>) => {
    setError("");
    setAsked(null);
    try { await run(); } catch (err) { setError((err as Error).message); }
    await load();
  };
  const show = (name: string, invite: string) => setLink({ name, url: `${window.location.origin}/sign-up?invite=${invite}` });

  return (
    <>
      {error && <p className="bad mt-4" role="alert">{error}</p>}
      {link && <InviteLink {...link} close={() => setLink(null)} />}
      {!members && !error && <p className="mt-5 text-dim">Loading</p>}
      {members && (
        <ul className="list mt-5">
          {members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
              <span className={`min-w-0 flex-1 basis-48 truncate ${m.status === "disabled" ? "opacity-50" : ""}`}><span className="font-medium text-ink">{m.name}</span> <span className="text-dim">{m.email}</span></span>
              {m.status !== "active" && <span className={m.status === "invited" ? "text-wait" : "text-dim"}>{m.status === "invited" ? "invited" : "shut out"}</span>}
              {m.role === "owner" || m.id === me ? <span className="text-dim">{m.role === "owner" ? "owner" : m.role}</span> : (
                <>
                  <select className="input !h-[30px]" value={m.role} aria-label={`What ${m.name} may do`} onChange={(e) => act(() => call(`/api/users/${m.id}`, "PATCH", { role: e.target.value }))}>
                    {!ROLES[m.role] && <option value={m.role}>{m.role.replace(/_/g, " ")}</option>}
                    {Object.entries(ROLES).map(([role, words]) => <option key={role} value={role}>{words}</option>)}
                  </select>
                  {m.status === "invited" && (m.email
                    ? <button className="btn btn-bare" onClick={() => act(async () => show(m.name, (await call<{ invite: string }>(`/api/users/${m.id}/invite`, "POST")).invite))}>Link</button>
                    : (
                      // An import can know somebody by name only.
                      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const email = new FormData(e.currentTarget).get("email"); void act(async () => show(m.name, (await call<{ invite: string }>(`/api/users/${m.id}/invite`, "POST", { email })).invite)); }}>
                        <input className="input !h-[30px] !w-44" type="email" name="email" required placeholder="E-mail to sign in with" aria-label={`E-mail of ${m.name}`} /><button className="btn btn-bare">Link</button>
                      </form>
                    ))}
                  {m.status === "disabled" ? <button className="btn btn-bare" onClick={() => act(() => call(`/api/users/${m.id}`, "PATCH", { status: "active" }))}>Let in again</button>
                    : asked === m.id ? <><button className="btn !border-late !text-late" autoFocus onClick={() => act(() => call(`/api/users/${m.id}`, "DELETE"))}>Shut out</button><button className="btn btn-bare" onClick={() => setAsked(null)}>Keep</button></>
                    : <button className="btn btn-bare btn-bad" onClick={() => setAsked(m.id)}>Shut out</button>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {members && (inviting ? <Invite close={() => setInviting(false)} onInvited={(name, invite) => { setInviting(false); show(name, invite); void load(); }} />
        : <button className="btn btn-main mt-5" onClick={() => { setLink(null); setInviting(true); }}>Invite somebody</button>)}
    </>
  );
}

function Invite({ onInvited, close }: { onInvited: (name: string, invite: string) => void; close: () => void }) {
  const [draft, setDraft] = useState({ name: "", email: "", role: "agent" });
  const [state, setState] = useState<"" | "busy" | { error: string }>("");
  return (
    <form className="mt-6 grid max-w-[420px] gap-3" onSubmit={async (e) => {
      e.preventDefault();
      setState("busy");
      try { onInvited(draft.name, (await call<{ invite: string }>("/api/users/invite", "POST", draft)).invite); } catch (err) { setState({ error: (err as Error).message }); }
    }}>
      <h2>Invite somebody</h2>
      <label className="field"><span>Name</span><input className="input" autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required /></label>
      <label className="field"><span>E-mail, with which they will sign in</span><input className="input" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} required /></label>
      <label className="field"><span>May</span><select className="input !w-full" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>{Object.entries(ROLES).map(([role, words]) => <option key={role} value={role}>{words}</option>)}</select></label>
      {typeof state === "object" && <p className="bad" role="alert">{state.error}</p>}
      <div className="flex gap-2"><button className="btn btn-main" disabled={state === "busy"}>Make the link</button><button type="button" className="btn btn-bare" onClick={close}>Cancel</button></div>
    </form>
  );
}

function InviteLink({ name, url, close }: { name: string; url: string; close: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-5 border-y border-ink py-4" role="status">
      <h2>Send this link to {name}</h2>
      <p className="text-dim">It opens once, within two weeks. No mail was sent.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className="input mono min-w-0 flex-1 basis-64" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Invitation link" />
        <button className="btn btn-main" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => null); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
        <button className="btn btn-bare" onClick={close}>Close</button>
      </div>
    </div>
  );
}
