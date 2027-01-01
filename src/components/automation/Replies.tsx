"use client";

import { useCallback, useEffect, useState } from "react";
import type { MacroAction } from "@/lib/canned/macro-store";
import { MACRO_ACTIONS, actionWords } from "@/lib/desk/rule-words";
import Actions, { Lists, type Choices, type Step } from "./Actions";

interface Canned { id: string; title: string; body: string }
interface Macro { id: string; name: string; actions: MacroAction[] }

async function call<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const res = await fetch(url, { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !answer) throw new Error(answer?.error ?? "That did not work. Try again.");
  return answer;
}

const PLACEHOLDERS = "{{customer.first_name}}, {{customer.name}}, {{ticket.subject}} and {{agent.name}} are filled in.";

const onCtrlEnter = (e: React.KeyboardEvent<HTMLFormElement>) => {
  if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.repeat) { e.preventDefault(); e.currentTarget.requestSubmit(); }
};

/** `macros`: may change them, too. A macro belongs to the whole desk. */
export default function Replies({ choices, macros: mayMacros }: { choices: Choices; macros: boolean }) {
  const [canned, setCanned] = useState<Canned[] | null>(null);
  const [macros, setMacros] = useState<Macro[] | null>(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState<{ canned: Canned } | { macro: Macro } | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, m] = await Promise.all([call<{ cannedResponses: Canned[] }>("/api/canned-responses"), call<{ macros: Macro[] }>("/api/macros")]);
      setCanned(c.cannedResponses.sort((a, b) => a.title.localeCompare(b.title)));
      setMacros(m.macros);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (run: () => Promise<unknown>) => {
    setError("");
    try { await run(); setForm(null); await load(); } catch (err) { setError((err as Error).message); }
  };
  const editing = form && ("canned" in form ? form.canned.id : form.macro.id);

  return (
    <>
      {error && <p className="bad mt-4" role="alert">{error} {!canned && <button className="link" onClick={() => { setError(""); void load(); }}>Try again</button>}</p>}
      {!canned && !error && <p className="mt-6 text-dim">Loading</p>}
      {canned && macros && (
        <>
          <section>
            <div className="flex items-center justify-between gap-3">
              <h2>Canned responses</h2>
              {editing !== "" && <button className="btn btn-main" onClick={() => setForm({ canned: { id: "", title: "", body: "" } })}>New response</button>}
            </div>
            <p className="hint max-w-[68ch]">Text you send often. In the inbox press / in an empty reply. {PLACEHOLDERS}</p>
            {form && "canned" in form && !form.canned.id && <CannedForm start={form.canned} act={act} close={() => setForm(null)} />}
            <ul className={canned.length ? "list" : undefined}>
              {canned.map((c) => (
                <li key={c.id} className="py-2.5">
                  {form && "canned" in form && form.canned.id === c.id ? <CannedForm start={c} act={act} close={() => setForm(null)} /> : (
                    <Line name={c.title} text={c.body} edit={() => setForm({ canned: c })} remove={() => act(() => call(`/api/canned-responses/${c.id}`, "DELETE"))} />
                  )}
                </li>
              ))}
            </ul>
          </section>
          <section className={mayMacros ? undefined : "reads"}>
            <div className="flex items-center justify-between gap-3">
              <h2>Macros</h2>
              {!(form && "macro" in form && !form.macro.id) && <button className="btn" onClick={() => setForm({ macro: { id: "", name: "", actions: [] } })}>New macro</button>}
            </div>
            <p className="hint max-w-[68ch]">A macro does several steps at once: put in a text, add a tag, change the status. In the inbox press Ctrl K and type its name. A reply is put into the reply box, you send it yourself.{!mayMacros && " Only admins change them."}</p>
            {form && "macro" in form && !form.macro.id && <MacroForm start={form.macro} choices={choices} act={act} close={() => setForm(null)} />}
            <ul className={macros.length ? "list" : undefined}>
              {macros.map((m) => (
                <li key={m.id} className="py-2.5">
                  {form && "macro" in form && form.macro.id === m.id ? <MacroForm start={m} choices={choices} act={act} close={() => setForm(null)} /> : (
                    <Line name={m.name} text={m.actions.map((a) => actionWords(a, MACRO_ACTIONS)).join(", ")} edit={() => setForm({ macro: m })} remove={() => act(() => call(`/api/macros/${m.id}`, "DELETE"))} />
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

type Act = (run: () => Promise<unknown>) => Promise<void>;

function Line({ name, text, edit, remove }: { name: string; text: string; edit: () => void; remove: () => void }) {
  const [asked, setAsked] = useState(false);
  return (
    <div className="flex items-start gap-3">
      <div className="min-w-0 flex-1"><h3 className="font-medium text-ink">{name}</h3><p className="line-clamp-2 text-dim">{text}</p></div>
      <div className="flex shrink-0">
        {asked ? <><button className="btn !border-late !text-late" autoFocus onClick={remove}>Delete it</button><button className="btn btn-bare" onClick={() => setAsked(false)}>Keep</button></>
          : <><button className="btn btn-bare" onClick={edit}>Edit</button><button className="btn btn-bare btn-bad" onClick={() => setAsked(true)}>Delete</button></>}
      </div>
    </div>
  );
}

function CannedForm({ start, act, close }: { start: Canned; act: Act; close: () => void }) {
  const [draft, setDraft] = useState(start);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await act(() => (start.id ? call(`/api/canned-responses/${start.id}`, "PATCH", { title: draft.title, body: draft.body })
      : call("/api/canned-responses", "POST", { title: draft.title, body: draft.body, scope: "shared" })));
    setBusy(false);
  };
  return (
    <form className="mt-3 grid max-w-[640px] gap-3 pb-3" onKeyDown={onCtrlEnter} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <label className="field"><span>Name</span><input className="input" autoFocus value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} required maxLength={120} /></label>
      <label className="field"><span>Text</span><textarea className="input" rows={7} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} required /></label>
      <div className="flex gap-2"><button className="btn btn-main" disabled={busy}>Save</button><button type="button" className="btn btn-bare" onClick={close}>Cancel</button></div>
    </form>
  );
}

function MacroForm({ start, choices, act, close }: { start: Macro; choices: Choices; act: Act; close: () => void }) {
  const [name, setName] = useState(start.name);
  const [steps, setSteps] = useState<Step[]>(start.actions.length ? start.actions : [{ type: "add_reply", value: "" }]);
  const [busy, setBusy] = useState(false);
  const actions = steps.filter((s) => String(s.value ?? "").trim());
  const save = async () => {
    setBusy(true);
    await act(() => (start.id ? call(`/api/macros/${start.id}`, "PATCH", { name, actions }) : call("/api/macros", "POST", { name, actions, scope: "shared" })));
    setBusy(false);
  };
  return (
    <form className="mt-3 grid gap-3 pb-3" onKeyDown={onCtrlEnter} onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <Lists choices={choices} />
      <label className="field max-w-[420px]"><span>Name</span><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></label>
      <Actions known={MACRO_ACTIONS} steps={steps} onChange={setSteps} choices={choices} />
      <div className="flex gap-2"><button className="btn btn-main" disabled={busy || !name.trim() || !actions.length}>Save</button><button type="button" className="btn btn-bare" onClick={close}>Cancel</button></div>
    </form>
  );
}
