"use client";

import { useState } from "react";
import { post } from "./post";

export default function SignIn({ next, said }: { next: string; said: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(said);
  const [busy, setBusy] = useState(false);

  const enter = async () => {
    setBusy(true);
    setError("");
    const { error: failed } = await post("/api/auth/signin", { email, password });
    // A full load: nothing of whoever sat here before may stay in the page.
    if (!failed) return window.location.assign(next);
    setError(failed);
    setBusy(false);
  };

  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void enter(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      <label className="field"><span>E-mail</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="email" /></label>
      <label className="field"><span>Password</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
      <button className="btn btn-main" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
    </form>
  );
}
