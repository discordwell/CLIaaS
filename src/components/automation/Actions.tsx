"use client";

import type { ActionWords } from "@/lib/desk/rule-words";
import { nice } from "@/lib/desk/rule-words";

export interface Choices { tags: string[]; people: string[]; plans: string[] }
export interface Step { type: string; value?: unknown }

/** The lists the fields below refer to. Once per form. */
export function Lists({ choices }: { choices: Choices }) {
  return <>{Object.entries(choices).map(([name, list]) => <datalist key={name} id={`known-${name}`}>{(list as string[]).map((x) => <option key={x} value={x} />)}</datalist>)}</>;
}

export function Value({ words, value, onChange, choices, label }: {
  words: { choices?: string[]; from?: keyof Choices; long?: boolean }; value: string; onChange: (v: string) => void; choices: Choices; label: string;
}) {
  if (words.long) return <textarea className="input !w-full" rows={4} value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />;
  // Somebody who is not here cannot get a ticket, so people are chosen and never typed.
  const list = words.choices ?? (words.from === "people" ? choices.people : undefined);
  if (list) {
    return (
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        {!list.includes(value) && <option value={value}>{value || "choose"}</option>}
        {list.map((x) => <option key={x} value={x}>{nice(x)}</option>)}
      </select>
    );
  }
  return <input className="input !w-48" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} list={words.from && `known-${words.from}`} />;
}

export default function Actions({ known, steps, onChange, choices }: { known: Record<string, ActionWords>; steps: Step[]; onChange: (steps: Step[]) => void; choices: Choices }) {
  const change = (i: number, step: Step) => onChange(steps.map((s, n) => (n === i ? step : s)));
  return (
    <div className="grid gap-2">
      {steps.map((step, i) => (
        <div key={i} className="flex flex-wrap items-start gap-2">
          <select className="input" value={step.type} aria-label={`Step ${i + 1}`} onChange={(e) => change(i, { type: e.target.value, value: known[e.target.value].choices?.[0] ?? "" })}>
            {Object.entries(known).map(([type, w]) => <option key={type} value={type}>{w.name}</option>)}
          </select>
          {!known[step.type]?.none && <Value words={known[step.type] ?? {}} value={String(step.value ?? "")} choices={choices} label="Value" onChange={(value) => change(i, { ...step, value })} />}
          {steps.length > 1 && <button type="button" className="btn btn-bare" onClick={() => onChange(steps.filter((_, n) => n !== i))}>Remove</button>}
        </div>
      ))}
      <div><button type="button" className="btn btn-bare !pl-0" onClick={() => onChange([...steps, { type: Object.keys(known)[0], value: "" }])}>One more step</button></div>
    </div>
  );
}
