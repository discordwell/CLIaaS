"use client";

import { useState } from "react";
import type { Policy, Priority } from "@/lib/desk/types";

const PRIORITIES: Priority[] = ["urgent", "high", "normal", "low"];
const UNITS = { minutes: 1, hours: 60, days: 1440 };
type Unit = keyof typeof UNITS;
type Row = { amount: string; unit: Unit };

const split = (minutes: number): Row => {
  const unit: Unit = minutes % 1440 === 0 ? "days" : minutes % 60 === 0 ? "hours" : "minutes";
  return { amount: String(minutes / UNITS[unit]), unit };
};
const minutesOf = (r: Row): number => Math.round(Number(r.amount.replace(",", ".")) * UNITS[r.unit]);

export default function ReplyTimes({ policy }: { policy: Policy }) {
  const [rows, setRows] = useState(() => Object.fromEntries(PRIORITIES.map((p) => [p, split(policy.replyWithin![p])])) as Record<Priority, Row>);
  const [state, setState] = useState<"" | "busy" | "saved" | "failed">("");
  const valid = PRIORITIES.every((p) => minutesOf(rows[p]) >= 1 && minutesOf(rows[p]) <= 60 * 1440);
  const change = (p: Priority, row: Partial<Row>) => { setRows({ ...rows, [p]: { ...rows[p], ...row } }); setState(""); };

  const save = async () => {
    setState("busy");
    const { mode, minConfidence } = policy;
    const replyWithin = Object.fromEntries(PRIORITIES.map((p) => [p, minutesOf(rows[p])]));
    const res = await fetch("/api/desk/policy", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mode, minConfidence, replyWithin }) }).catch(() => null);
    setState(res?.ok ? "saved" : "failed");
  };

  return (
    <form className="mt-5 grid max-w-[420px] gap-2.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {PRIORITIES.map((p) => (
        <div key={p} className="grid grid-cols-[88px_84px_1fr] items-center gap-2">
          <label htmlFor={`within-${p}`} className="capitalize text-ink">{p}</label>
          <input id={`within-${p}`} className="input mono" inputMode="decimal" value={rows[p].amount} onChange={(e) => change(p, { amount: e.target.value })} />
          <select className="input" aria-label={`${p}: unit`} value={rows[p].unit} onChange={(e) => change(p, { unit: e.target.value as Unit })}>{Object.keys(UNITS).map((u) => <option key={u}>{u}</option>)}</select>
        </div>
      ))}
      <div className="mt-2 flex items-center gap-3">
        <button className="btn btn-main" disabled={!valid || state === "busy"}>Save</button>
        <span role="status" className={state === "failed" || !valid ? "bad" : "text-dim"}>{!valid ? "Between 1 minute and 60 days." : state === "saved" ? "Saved." : state === "failed" ? "It could not be saved. Try again." : ""}</span>
      </div>
    </form>
  );
}
