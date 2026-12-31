"use client";

import { useState } from "react";
import { call } from "./call";

/** Customers have no password: they get a link by mail. */
export default function SignIn({ mails }: { mails: boolean }) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"" | "busy" | "sent">("");
  const [error, setError] = useState("");

  const send = async () => {
    setState("busy");
    setError("");
    try {
      const answer = await call<{ verifyUrl?: string }>("/api/portal/auth", { email: email.trim() });
      if (answer?.verifyUrl) return window.location.assign(answer.verifyUrl);
      setState("sent");
    } catch (err) {
      setError((err as Error).message);
      setState("");
    }
  };

  if (!mails) return <><h1>Your tickets</h1><p className="mt-1.5 max-w-[52ch] text-dim">You would get a link by e-mail to see them here, but this desk cannot send mail yet. Answers to your tickets reach you the way you wrote.</p></>;
  if (state === "sent") return <><h1>Look into your mail</h1><p className="mt-1.5 text-dim">If {email} has written to us, a link is on its way. It holds for a few minutes.</p></>;
  return (
    <>
      <h1>Your tickets</h1>
      <p className="mt-1.5 max-w-[52ch] text-dim">Give the address with which you wrote to us. You get a link by mail, no password.</p>
      <form className="mt-4 flex max-w-[460px] flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <input className="input !w-auto min-w-0 flex-1 basis-56" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" aria-label="Your e-mail" required autoComplete="email" />
        <button className="btn btn-main" disabled={state === "busy"}>Send the link</button>
      </form>
      {error && <p className="bad mt-3" role="alert">{error}</p>}
    </>
  );
}
