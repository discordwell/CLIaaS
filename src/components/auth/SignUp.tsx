"use client";

import { useState } from "react";
import { PERSONAL_EMAIL_DOMAINS } from "@/lib/auth/personal-domains";
import { post } from "./post";

/** At a company address the desk is named after the company. */
function atCompany(email: string): boolean {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  return /^[^.]+(\.[^.]+)+$/.test(domain) && !PERSONAL_EMAIL_DOMAINS.has(domain);
}

export default function SignUp({ invite, said }: { invite?: { token: string; name: string; email: string }; said: string }) {
  const [draft, setDraft] = useState({ name: invite?.name ?? "", email: "", workspaceName: "", password: "" });
  const [error, setError] = useState(said);
  const [busy, setBusy] = useState(false);
  const set = (field: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [field]: e.target.value });
  const company = atCompany(draft.email);

  const create = async () => {
    setBusy(true);
    setError("");
    const { answer, error: failed } = await post("/api/auth/signup", invite
      ? { invite: invite.token, name: draft.name, password: draft.password }
      : { name: draft.name, email: draft.email, password: draft.password, ...(company ? {} : { workspaceName: draft.workspaceName }) });
    if (answer) return window.location.assign(invite ? "/tickets" : "/onboarding");
    setError(failed!);
    setBusy(false);
  };

  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      <label className="field"><span>Your name: customers see it</span><input className="input" value={draft.name} onChange={set("name")} required autoFocus autoComplete="name" /></label>
      {invite ? <p className="text-dim">You sign in as {invite.email}.</p> : (
        <>
          <label className="field"><span>E-mail</span><input className="input" type="email" value={draft.email} onChange={set("email")} required autoComplete="email" /></label>
          {draft.email.includes("@") && !company && (
            <label className="field"><span>Name of your company or team</span><input className="input" value={draft.workspaceName} onChange={set("workspaceName")} required autoComplete="organization" /></label>
          )}
        </>
      )}
      <label className="field"><span>Password, at least 8 characters</span><input className="input" type="password" value={draft.password} onChange={set("password")} required minLength={8} autoComplete="new-password" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "One moment" : invite ? "Join" : "Create the desk"}</button>
      {company && !invite && <p className="text-dim">Does your team have a desk already? Ask them for an invitation link.</p>}
    </form>
  );
}
