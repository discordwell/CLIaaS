"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Said, send, type State } from "./form";

export default function Company({ name: known }: { name: string }) {
  const router = useRouter();
  const [name, setName] = useState(known);
  const [state, setState] = useState<State>("");
  return (
    <form className="mt-5 grid max-w-[420px] gap-3" onSubmit={async (e) => { e.preventDefault(); setState("busy"); setState(await send("/api/workspace", "PATCH", { name })); router.refresh(); }}>
      <label className="field"><span>Name: on the customer pages and in invitations</span><input className="input" value={name} onChange={(e) => { setName(e.target.value); setState(""); }} required maxLength={80} autoComplete="organization" /></label>
      <div className="flex items-center gap-3"><button className="btn btn-main" disabled={state === "busy" || !name.trim() || name.trim() === known}>Save</button><Said state={state} /></div>
    </form>
  );
}
