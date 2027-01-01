"use client";

import { useCallback, useEffect, useState } from "react";

interface Member { id: string; email: string | null; name: string; role: string; status: string; canSignIn: boolean }
interface Shown { name: string; url: string; invited: boolean }

const ROLES: Record<string, string> = { admin: "Admin: also team, rules, keys", agent: "Teammate: answers tickets", viewer: "Viewer: only reads" };
const OWNER = "Owner: may do everything";

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

/** `owns`: whoever looks is an owner. `mails`: a forgotten password is no matter for the team. */
export default function Team({ me, owns, mails }: { me: string; owns: boolean; mails: boolean }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [error, setError] = useState("");
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<Shown | null>(null);
  const [asked, setAsked] = useState<{ id: string; what: "out" | "owner" } | null>(null);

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
  const show = (name: string, token: string, invited: boolean) => setLink({ name, url: `${window.location.origin}/sign-in/new?link=${token}`, invited });

  const alone = owns && members?.filter((m) => m.role === "owner" && m.status === "active").length === 1;

  return (
    <>
      {error && <p className="bad mt-4" role="alert">{error}</p>}
      {alone && (
        <p className="mt-3 max-w-[64ch] text-dim">
          You are the only owner. Make a second one: {mails ? "then plan and team do not hang on one person." : "if you forget your password, no admin can let you in again, only another owner."}
        </p>
      )}
      {link && <LinkToPassOn key={link.url} {...link} close={() => setLink(null)} />}
      {!members && !error && <p className="mt-5 text-dim">Loading</p>}
      {members && (
        <ul className="list mt-5">
          {members.map((m) => {
            const fresh = m.status === "invited" || !m.canSignIn;
            return (
              <li key={m.id} className="py-2">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className={`min-w-0 flex-1 basis-48 truncate ${m.status === "disabled" ? "opacity-50" : ""}`}><span className="font-medium text-ink">{m.name}</span> <span className="text-dim">{m.email}</span></span>
                  {m.status === "disabled" ? <span className="text-dim">shut out</span> : m.status === "invited" ? <span className="text-wait">invited</span> : !m.canSignIn && <span className="text-dim">cannot sign in yet</span>}
                  {(m.role === "owner" && !owns) || m.id === me ? <span className="text-dim">{m.role === "owner" ? "owner" : m.role}</span> : (
                    <>
                      <select className="input !h-[30px]" value={m.role} aria-label={`What ${m.name} may do`} onChange={(e) => { const role = e.target.value; if (role === "owner") setAsked({ id: m.id, what: "owner" }); else void act(() => call(`/api/users/${m.id}`, "PATCH", { role })); }}>
                        {owns && (m.status === "active" || m.role === "owner") && <option value="owner">{OWNER}</option>}
                        {!ROLES[m.role] && m.role !== "owner" && <option value={m.role}>{m.role.replace(/_/g, " ")}</option>}
                        {Object.entries(ROLES).map(([role, words]) => <option key={role} value={role}>{words}</option>)}
                      </select>
                      {m.status !== "disabled" && !m.email && (
                        // An import can know somebody by name only.
                        <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const email = new FormData(e.currentTarget).get("email"); void act(async () => show(m.name, (await call<{ link: string }>(`/api/users/${m.id}/link`, "POST", { email })).link, true)); }}>
                          <input className="input !h-[30px] !w-44" type="email" name="email" required placeholder="E-mail to sign in with" aria-label={`E-mail of ${m.name}`} autoCapitalize="none" /><button className="btn btn-bare">Invitation link</button>
                        </form>
                      )}
                      {m.status !== "disabled" && m.email && (
                        <button className="btn btn-bare" title={fresh ? "An invitation to pass on" : "For somebody who forgot the password"} onClick={() => act(async () => show(m.name, (await call<{ link: string }>(`/api/users/${m.id}/link`, "POST")).link, fresh))}>{fresh ? "Invitation link" : "New sign-in link"}</button>
                      )}
                      {m.status === "disabled" ? <button className="btn btn-bare" onClick={() => act(() => call(`/api/users/${m.id}`, "PATCH", { status: "active" }))}>Let in again</button>
                        : asked?.id !== m.id && <button className="btn btn-bare btn-bad" onClick={() => setAsked({ id: m.id, what: "out" })}>Shut out</button>}
                    </>
                  )}
                </div>
                {asked?.id === m.id && asked.what === "owner" && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-l-2 border-ink pl-3">
                    <p className="mr-2 min-w-0 flex-1 basis-60">As an owner {m.name} may do everything you may, also make you an admin or shut you out.</p>
                    <button className="btn" autoFocus onClick={() => act(() => call(`/api/users/${m.id}`, "PATCH", { role: "owner" }))}>Make owner</button>
                    <button className="btn btn-bare" onClick={() => setAsked(null)}>Cancel</button>
                  </div>
                )}
                {asked?.id === m.id && asked.what === "out" && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-l-2 border-late pl-3">
                    <p className="mr-2 min-w-0 flex-1 basis-60">{m.name} is out at once, everywhere. Tickets and answers stay. You can let them in again.</p>
                    <button className="btn !border-late !text-late" autoFocus onClick={() => act(() => call(`/api/users/${m.id}`, "DELETE"))}>Shut out</button>
                    <button className="btn btn-bare" onClick={() => setAsked(null)}>Cancel</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {members && (inviting ? <Invite close={() => setInviting(false)} onInvited={(name, token) => { setInviting(false); show(name, token, true); void load(); }} />
        : <button className="btn btn-main mt-5" onClick={() => { setLink(null); setInviting(true); }}>Invite somebody</button>)}
    </>
  );
}

function Invite({ onInvited, close }: { onInvited: (name: string, token: string) => void; close: () => void }) {
  const [draft, setDraft] = useState({ name: "", email: "", role: "agent" });
  const [state, setState] = useState<"" | "busy" | { error: string }>("");
  return (
    <form className="mt-6 grid max-w-[420px] gap-3" onSubmit={async (e) => {
      e.preventDefault();
      setState("busy");
      try { onInvited(draft.name, (await call<{ link: string }>("/api/users/invite", "POST", draft)).link); } catch (err) { setState({ error: (err as Error).message }); }
    }}>
      <h2>Invite somebody</h2>
      <label className="field"><span>Name</span><input className="input" autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required maxLength={80} /></label>
      <label className="field"><span>E-mail, with which they will sign in</span><input className="input" type="email" value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} required autoCapitalize="none" /></label>
      <label className="field"><span>May</span><select className="input !w-full" value={draft.role} onChange={(e) => setDraft({ ...draft, role: e.target.value })}>{Object.entries(ROLES).map(([role, words]) => <option key={role} value={role}>{words}</option>)}</select></label>
      {typeof state === "object" && <p className="bad" role="alert">{state.error}</p>}
      <div className="flex gap-2"><button className="btn btn-main" disabled={state === "busy"}>Make the link</button><button type="button" className="btn btn-bare" onClick={close}>Cancel</button></div>
    </form>
  );
}

function LinkToPassOn({ name, url, invited, close }: Shown & { close: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-5 border-y border-ink py-4" role="status">
      <h2>Send this link to {name}</h2>
      <p className="max-w-[64ch] text-dim">{invited ? "They choose a password and are in. It opens once, within two weeks." : "They choose a new password and are in. It opens once, within 24 hours; the old password works until then."} No mail was sent. An earlier link does not open any more.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <input className="input mono min-w-0 flex-1 basis-64" readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Link to pass on" />
        <button className="btn btn-main" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => null); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
        <button className="btn btn-bare" onClick={close}>Close</button>
      </div>
    </div>
  );
}
