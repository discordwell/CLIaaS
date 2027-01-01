"use client";

import { useState } from "react";
import { post } from "./post";

export default function SignUp({ said }: { said: string }) {
  const [draft, setDraft] = useState({ name: "", workspaceName: "", email: "", password: "" });
  const [error, setError] = useState(said);
  const [busy, setBusy] = useState(false);
  const set = (field: keyof typeof draft) => (e: React.ChangeEvent<HTMLInputElement>) => setDraft({ ...draft, [field]: e.target.value });

  const create = async () => {
    setBusy(true);
    setError("");
    const { answer, error: failed } = await post("/api/auth/signup", { ...draft, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    if (answer) return window.location.assign("/onboarding");
    setError(failed!);
    setBusy(false);
  };

  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      <label className="field"><span>Your company: customers and teammates see it</span><input className="input" value={draft.workspaceName} onChange={set("workspaceName")} required maxLength={80} autoFocus autoComplete="organization" /></label>
      <label className="field"><span>Your name: customers see it</span><input className="input" value={draft.name} onChange={set("name")} required maxLength={80} autoComplete="name" /></label>
      <label className="field"><span>E-mail</span><input className="input" type="email" value={draft.email} onChange={set("email")} required autoComplete="email" autoCapitalize="none" /></label>
      <label className="field"><span>Password, at least 8 characters</span><input className="input" type="password" value={draft.password} onChange={set("password")} required minLength={8} autoComplete="new-password" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "One moment" : "Create the desk"}</button>
      <p className="text-dim">Does your team have a desk already? Ask them for an invitation link.</p>
    </form>
  );
}
