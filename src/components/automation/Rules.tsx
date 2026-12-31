"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Empty } from "@/components/Page";
import type { Rule } from "@/lib/automation/engine";
import { ruleWords } from "@/lib/desk/rule-words";
import type { Choices } from "./Actions";
import RuleForm, { type RuleDraft } from "./RuleForm";

export interface RuleLine extends Rule { ran: number }

const contains = (value: string) => ({ field: "text", operator: "contains", value });
const fresh = { field: "event", operator: "is", value: "create" };
const IDEAS: RuleDraft[] = [
  { name: "Refunds get a tag", conditions: { all: [fresh, contains("refund")] }, actions: [{ type: "add_tag", value: "refund" }] },
  { name: "Nothing works: urgent", conditions: { all: [fresh], any: [contains("nothing works"), contains("is down")] }, actions: [{ type: "set_priority", value: "urgent" }] },
];
const EMPTY: RuleDraft = { name: "", conditions: {}, actions: [] };

export default function Rules({ rules, foreign, choices }: { rules: RuleLine[]; foreign: Array<Pick<Rule, "id" | "name">>; choices: Choices }) {
  const router = useRouter();
  const [form, setForm] = useState<RuleDraft | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [error, setError] = useState("");

  const send = async (id: string, init: RequestInit) => {
    setError("");
    const res = await fetch(`/api/rules/${id}`, { headers: { "Content-Type": "application/json" }, ...init }).catch(() => null);
    if (!res?.ok) setError(((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? "That did not work. Try again.");
    setAsked(null);
    router.refresh();
  };
  const done = (saved: boolean) => { setForm(null); if (saved) router.refresh(); };

  return (
    <>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-dim">What a rule did stands in the history of the ticket.</p>
        {!form && <button className="btn btn-main" onClick={() => setForm(EMPTY)}>New rule</button>}
      </div>
      {error && <p className="bad mt-3" role="alert">{error}</p>}
      {form && !form.id && <RuleForm key={form.name} start={form} choices={choices} onDone={done} />}
      {!rules.length && !form && (
        <Empty title="No rules yet" action={IDEAS.map((idea) => <button key={idea.name} className="btn" onClick={() => setForm(idea)}>{idea.name}</button>)}>
          A rule changes a ticket by itself: a tag, a priority, who gets it. Start from one of these or write your own.
        </Empty>
      )}
      {rules.length > 0 && (
        <ul className="list mt-4">
          {rules.map((r) => (
            <li key={r.id} className="py-3">
              {form?.id === r.id ? <RuleForm start={form} choices={choices} onDone={done} /> : (
                <div className="flex items-start gap-3">
                  <input type="checkbox" role="switch" className="check mt-[3px]" checked={r.enabled} aria-label={`${r.name}: on`} onChange={(e) => send(r.id, { method: "PATCH", body: JSON.stringify({ enabled: e.target.checked }) })} />
                  <div className={`min-w-0 flex-1 ${r.enabled ? "" : "opacity-55"}`}>
                    <h2>{r.name}</h2>
                    <p>{ruleWords(r)}</p>
                    <p className="hint">{!r.enabled ? "Switched off" : r.ran ? `Ran ${r.ran} ${r.ran === 1 ? "time" : "times"} in 30 days` : "Has not run in 30 days"}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap justify-end">
                    {asked === r.id ? (
                      <><button className="btn !border-late !text-late" autoFocus onClick={() => send(r.id, { method: "DELETE" })}>Delete it</button><button className="btn btn-bare" onClick={() => setAsked(null)}>Keep</button></>
                    ) : (
                      <><button className="btn btn-bare" onClick={() => setForm(r)}>Edit</button><button className="btn btn-bare btn-bad" onClick={() => setAsked(r.id)}>Delete</button></>
                    )}
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {foreign.length > 0 && (
        <details className="mt-8">
          <summary className="text-dim hover:text-ink">{foreign.length} imported {foreign.length === 1 ? "rule does" : "rules do"} not run here</summary>
          <p className="hint mt-2 max-w-[60ch]">They speak of fields and steps of your old helpdesk. Write the ones you still need anew.</p>
          <ul className="list mt-3">
            {foreign.map((r) => <li key={r.id} className="flex items-center gap-3"><span className="min-w-0 flex-1 truncate py-1.5">{r.name}</span><button className="btn btn-bare btn-bad" onClick={() => send(r.id, { method: "DELETE" })}>Delete</button></li>)}
          </ul>
        </details>
      )}
    </>
  );
}
