"use client";

import { useState } from "react";
import { post } from "./post";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [error, setError] = useState("");

  const ask = async () => {
    setState("busy");
    setError("");
    const { error: failed } = await post("/api/auth/forgot", { email });
    setError(failed ?? "");
    setState(failed ? "" : "sent");
  };

  if (state === "sent") return <p className="mt-2">If {email} has an account here, a link is on its way. It opens once, within 24 hours.</p>;
  return (
    <form className="mt-5 grid gap-4" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
      {error && <p className="bad" role="alert">{error}</p>}
      <label className="field"><span>E-mail, with which you sign in</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus autoComplete="email" autoCapitalize="none" /></label>
      <button className="btn btn-main" disabled={state === "busy"}>Mail me a link</button>
    </form>
  );
}
