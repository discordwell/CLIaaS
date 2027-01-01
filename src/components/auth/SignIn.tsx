"use client";

import Link from "next/link";
import { useState } from "react";
import { post } from "./post";

export default function SignIn({ next, said }: { next: string; said: string }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  /** Null until the desk asks for the code of an authenticator app. */
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState(said);
  const [busy, setBusy] = useState(false);

  const enter = async () => {
    setBusy(true);
    setError("");
    const { answer, error: failed } = await post<{ mfaRequired?: boolean }>("/api/auth/signin", { email, password, ...(code ? { code } : {}) });
    // A full load: nothing of whoever sat here before may stay in the page.
    if (!failed && !answer?.mfaRequired) return window.location.assign(next);
    if (failed) setError(failed);
    else setCode("");
    setBusy(false);
  };

  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void enter(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      {code !== null ? (
        <label className="field"><span>Code from your authenticator app, or a backup code</span><input className="input mono" value={code} onChange={(e) => setCode(e.target.value.trim())} required autoFocus autoComplete="one-time-code" /></label>
      ) : (
        <>
          <label className="field"><span>E-mail</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="email" autoCapitalize="none" /></label>
          <div>
            <label className="field"><span>Password</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" /></label>
            <p className="mt-1.5 text-[13px]"><Link href="/sign-in/forgot" className="link text-dim">Forgot password?</Link></p>
          </div>
        </>
      )}
      <button className="btn btn-main" disabled={busy}>{busy ? "Signing in" : "Sign in"}</button>
    </form>
  );
}
