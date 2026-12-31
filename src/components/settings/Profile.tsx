"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type State = "" | "busy" | { ok: boolean; text: string };

async function send(url: string, method: string, body: unknown): Promise<State> {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const answer = (await res?.json().catch(() => null)) as { error?: string } | null;
  return res?.ok ? { ok: true, text: "Saved." } : { ok: false, text: answer?.error ?? "It could not be saved. Try again." };
}

const Said = ({ state }: { state: State }) => <span role="status" className={typeof state === "object" && !state.ok ? "bad" : "text-dim"}>{typeof state === "object" ? state.text : ""}</span>;

export default function Profile({ name: known, email }: { name: string; email: string }) {
  const router = useRouter();
  const [name, setName] = useState(known);
  const [named, setNamed] = useState<State>("");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [changed, setChanged] = useState<State>("");

  return (
    <div className="max-w-[420px]">
      <form className="mt-5 grid gap-3" onSubmit={async (e) => { e.preventDefault(); setNamed("busy"); setNamed(await send("/api/auth/me", "PATCH", { name })); router.refresh(); }}>
        <label className="field"><span>Name: customers and teammates see it</span><input className="input" value={name} onChange={(e) => { setName(e.target.value); setNamed(""); }} required maxLength={80} autoComplete="name" /></label>
        <p className="hint">You sign in as {email}.</p>
        <div className="flex items-center gap-3"><button className="btn btn-main" disabled={named === "busy" || !name.trim() || name.trim() === known}>Save</button><Said state={named} /></div>
      </form>
      <section>
        <h2>Change the password</h2>
        <form className="grid gap-3" onSubmit={async (e) => {
          e.preventDefault();
          setChanged("busy");
          const said = await send("/api/auth/me/password", "POST", { currentPassword: current, newPassword: next });
          if (typeof said === "object" && said.ok) { setCurrent(""); setNext(""); }
          setChanged(said);
        }}>
          <label className="field"><span>Password now</span><input className="input" type="password" value={current} onChange={(e) => { setCurrent(e.target.value); setChanged(""); }} required autoComplete="current-password" /></label>
          <label className="field"><span>New password, at least 8 characters</span><input className="input" type="password" value={next} onChange={(e) => { setNext(e.target.value); setChanged(""); }} required minLength={8} autoComplete="new-password" /></label>
          <div className="flex items-center gap-3"><button className="btn btn-main" disabled={changed === "busy"}>Change it</button><Said state={changed} /></div>
        </form>
      </section>
    </div>
  );
}
