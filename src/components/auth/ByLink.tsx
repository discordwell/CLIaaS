"use client";

import { useState } from "react";
import { post } from "./post";

/** Whoever came by a link chooses a password and is in. Somebody invited says their name, too. */
export default function ByLink({ link, invited, name: known, email }: { link: string; invited: boolean; name: string; email: string }) {
  const [name, setName] = useState(known);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const enter = async () => {
    setBusy(true);
    setError("");
    const { answer, error: failed } = await post<{ signIn?: boolean }>("/api/auth/link", { link, password, ...(invited ? { name } : {}) });
    if (answer) return window.location.assign(answer.signIn ? "/sign-in" : "/tickets");
    setError(failed!);
    setBusy(false);
  };

  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void enter(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      {invited && <label className="field"><span>Your name: customers see it</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} autoFocus autoComplete="name" /></label>}
      <p className="text-dim">You sign in as {email}.</p>
      <input type="hidden" name="username" value={email} autoComplete="username" />
      <label className="field"><span>{invited ? "Password" : "New password"}, at least 8 characters</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoFocus={!invited} autoComplete="new-password" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "One moment" : invited ? "Join" : "Save and sign in"}</button>
    </form>
  );
}
