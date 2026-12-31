"use client";

import { useState } from "react";
import type { Policy } from "@/lib/desk/types";

export default function AgentPolicy({ policy }: { policy: Policy }) {
  const [saved, setSaved] = useState(policy);
  const [mode, setMode] = useState(policy.mode);
  const [sure, setSure] = useState(String(Math.round(policy.minConfidence * 100)));
  const [state, setState] = useState<"" | "busy" | "saved" | "failed">("");
  const percent = Number(sure);
  const valid = Number.isFinite(percent) && percent >= 0 && percent <= 100 && sure.trim() !== "";
  const changed = mode !== saved.mode || (mode === "send" && percent !== Math.round(saved.minConfidence * 100));

  const save = async () => {
    setState("busy");
    const next: Policy = { mode, minConfidence: percent / 100 };
    const res = await fetch("/api/desk/policy", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(next) }).catch(() => null);
    if (res?.ok) setSaved({ ...saved, ...next });
    setState(res?.ok ? "saved" : "failed");
  };

  return (
    <form className="grid gap-2.5" onSubmit={(e) => { e.preventDefault(); void save(); }} onChange={() => setState("")}>
      <label className="flex items-baseline gap-2.5">
        <input type="radio" name="mode" className="check translate-y-[2px]" checked={mode === "propose"} onChange={() => setMode("propose")} />
        <span><span className="text-ink">Write drafts.</span> <span className="text-dim">A person approves every answer before the customer gets it.</span></span>
      </label>
      <label className="flex items-baseline gap-2.5">
        <input type="radio" name="mode" className="check translate-y-[2px]" checked={mode === "send"} onChange={() => setMode("send")} />
        <span><span className="text-ink">Send by themselves when they are sure.</span> <span className="text-dim">What they are less sure of waits for a person.</span></span>
      </label>
      {mode === "send" && (
        <label className="ml-[25px] flex items-center gap-2">
          At least <input className="input mono !w-16" inputMode="numeric" value={sure} onChange={(e) => setSure(e.target.value)} aria-invalid={!valid} /> % sure
        </label>
      )}
      <div className="mt-1 flex items-center gap-3">
        <button className="btn btn-main" disabled={!changed || !valid || state === "busy"}>Save</button>
        <span role="status" className={state === "failed" ? "bad" : "text-dim"}>{state === "saved" ? "Saved. It holds from the next answer on." : state === "failed" ? "It could not be saved. Try again." : ""}</span>
      </div>
    </form>
  );
}
