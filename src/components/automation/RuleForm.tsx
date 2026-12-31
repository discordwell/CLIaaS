"use client";

import { useEffect, useMemo, useState } from "react";
import type { Condition } from "@/lib/automation/conditions";
import type { Rule } from "@/lib/automation/engine";
import { FIELDS, MOMENTS, OPS, RULE_ACTIONS, actionWords } from "@/lib/desk/rule-words";
import Actions, { Lists, Value, type Choices, type Step } from "./Actions";

export type RuleDraft = Pick<Rule, "name" | "conditions" | "actions"> & { id?: string };

interface Tried { of: number; caught: Array<{ number: string; subject: string }> }

const noValue = (op: string) => op === "is_empty";
const whole = (c: Condition) => noValue(c.operator) || !!String(c.value ?? "").trim();

export default function RuleForm({ start, choices, onDone }: { start: RuleDraft; choices: Choices; onDone: (saved: boolean) => void }) {
  const [moment, setMoment] = useState(String(start.conditions.all?.find((c) => c.field === "event")?.value ?? "create"));
  const [mode, setMode] = useState<"all" | "any">(start.conditions.any?.length ? "any" : "all");
  const [conditions, setConditions] = useState<Condition[]>(() => {
    const own = [...(start.conditions.any ?? []), ...(start.conditions.all ?? [])].filter((c) => c.field !== "event");
    return own.length ? own : [{ field: "text", operator: "contains", value: "" }];
  });
  const [steps, setSteps] = useState<Step[]>(start.actions.length ? start.actions : [{ type: "add_tag", value: "" }]);
  const [name, setName] = useState(start.name);
  const [tried, setTried] = useState<Tried | null>(null);
  const [state, setState] = useState<"" | "busy">("");
  const [error, setError] = useState("");

  const rule = useMemo(() => {
    const used = conditions.filter(whole);
    const event: Condition = { field: "event", operator: "is", value: moment };
    return {
      conditions: mode === "all" ? { all: [event, ...used] } : { all: [event], any: used },
      actions: steps.filter((s) => RULE_ACTIONS[s.type]?.none || String(s.value ?? "").trim()),
    };
  }, [conditions, moment, mode, steps]);
  const ready = rule.actions.length > 0 && conditions.some(whole);

  const words = rule.actions.map((a) => actionWords(a)).join(", ");
  const suggested = `${words.charAt(0).toUpperCase()}${words.slice(1)}`.slice(0, 80);

  const asText = JSON.stringify(rule);
  useEffect(() => {
    if (!ready) return setTried(null);
    const stop = new AbortController();
    const timer = setTimeout(async () => {
      const res = await fetch("/api/rules/try", { method: "POST", headers: { "Content-Type": "application/json" }, body: asText, signal: stop.signal }).catch(() => null);
      if (res?.ok) setTried((await res.json()) as Tried);
    }, 400);
    return () => { stop.abort(); clearTimeout(timer); };
  }, [asText, ready]);

  const save = async () => {
    setState("busy");
    setError("");
    const res = await fetch(start.id ? `/api/rules/${start.id}` : "/api/rules", {
      method: start.id ? "PATCH" : "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...rule, name: name.trim() || suggested }),
    }).catch(() => null);
    if (res?.ok) return onDone(true);
    setState("");
    setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "The rule could not be saved. Try again.");
  };

  const change = (i: number, c: Condition) => setConditions(conditions.map((x, n) => (n === i ? c : x)));
  return (
    <form className="mt-4 grid gap-5 border-y border-ink py-5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Lists choices={choices} />
      <div>
        <h2>When</h2>
        <select className="input mt-2" value={moment} onChange={(e) => setMoment(e.target.value)} aria-label="When">{MOMENTS.map(([v, words]) => <option key={v} value={v}>{words}</option>)}</select>
      </div>
      <div>
        <h2>
          and {conditions.length > 1 ? (
            <select className="input !inline-block !h-7 !px-1 align-baseline" value={mode} onChange={(e) => setMode(e.target.value as "all" | "any")} aria-label="All or one"><option value="all">all of this is so</option><option value="any">one of these is so</option></select>
          ) : "this is so"}
        </h2>
        <div className="mt-2 grid gap-2">
          {conditions.map((c, i) => {
            const words = FIELDS[c.field];
            return (
              <div key={i} className="flex flex-wrap items-start gap-2">
                <select className="input" value={c.field} aria-label="What" onChange={(e) => change(i, { field: e.target.value, operator: FIELDS[e.target.value].ops[0], value: FIELDS[e.target.value].choices?.[0] ?? "" })}>
                  {Object.entries(FIELDS).map(([field, w]) => <option key={field} value={field}>{w.name}</option>)}
                </select>
                <select className="input" value={c.operator} aria-label="How" onChange={(e) => change(i, { ...c, operator: e.target.value })}>
                  {(words?.ops ?? [c.operator]).map((op) => <option key={op} value={op}>{OPS[op]}</option>)}
                </select>
                {!noValue(c.operator) && <Value words={words ?? {}} value={String(c.value ?? "")} choices={choices} label="Value" onChange={(value) => change(i, { ...c, value })} />}
                {conditions.length > 1 && <button type="button" className="btn btn-bare" onClick={() => setConditions(conditions.filter((_, n) => n !== i))}>Remove</button>}
              </div>
            );
          })}
          <div><button type="button" className="btn btn-bare !pl-0" onClick={() => setConditions([...conditions, { field: "text", operator: "contains", value: "" }])}>One more condition</button></div>
        </div>
      </div>
      <div>
        <h2 className="mb-2">then</h2>
        <Actions known={RULE_ACTIONS} steps={steps} onChange={setSteps} choices={choices} />
      </div>
      <label className="field max-w-[420px]"><span>Name, as it stands in a ticket’s history</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={ready ? suggested : ""} />
      </label>
      {tried && (
        <p className="text-[13.5px]" aria-live="polite">
          {tried.of === 0 ? "There are no tickets yet to try it on." : <>Of the last {tried.of} tickets this would have caught <b className="font-semibold text-ink">{tried.caught.length}</b>{tried.caught.length > 0 && <span className="text-dim">: {tried.caught.slice(0, 4).map((t) => t.subject).join(", ")}{tried.caught.length > 4 && " and others"}</span>}.</>}
        </p>
      )}
      {error && <p className="bad" role="alert">{error}</p>}
      <div className="flex gap-2">
        <button className="btn btn-main" disabled={!ready || state === "busy"}>{state === "busy" ? "Saving" : "Save rule"}</button>
        <button type="button" className="btn btn-bare" onClick={() => onDone(false)}>Cancel</button>
      </div>
    </form>
  );
}
