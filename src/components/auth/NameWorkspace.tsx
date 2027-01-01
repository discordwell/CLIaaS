"use client";

import { useState } from "react";
import { post } from "./post";

export default function NameWorkspace({ token }: { token: string }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    setError("");
    const { answer, error: failed } = await post("/api/auth/google/complete", { token, workspaceName: name });
    if (answer) return window.location.assign("/onboarding");
    setError(failed!);
    setBusy(false);
  };
  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      <label className="field"><span>Your company: customers and teammates see it</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required autoFocus autoComplete="organization" /></label>
      <button className="btn btn-main" disabled={busy}>Create the desk</button>
    </form>
  );
}
