"use client";

import { useCallback, useEffect, useState } from "react";
import { GUIDE, WORDS } from "./guide";
import { REQUESTS, SECTIONS } from "./sections";

interface Operation { summary?: string; tags?: string[]; parameters?: Array<{ name: string; in: string; required?: boolean }>; requestBody?: unknown }
interface Spec { paths: Record<string, Record<string, Operation>>; tags?: Array<{ name: string; description?: string }> }

const METHODS = ["get", "post", "put", "patch", "delete"];
const PARTS = { guide: "Using the desk", cli: "Command line and agents", api: "API" };
type Part = keyof typeof PARTS;

/** Links from elsewhere: /docs#agents opens the part in which that stands. */
const partOf = (id: string): Part => (id === "api" ? "api" : SECTIONS.some((s) => s.id === id) ? "cli" : "guide");

export default function Docs() {
  const [part, setPart] = useState<Part>("guide");
  const [spec, setSpec] = useState<Spec | null | "failed">(null);

  const load = useCallback(() => {
    setSpec(null);
    fetch("/api/docs").then(async (res) => setSpec(res.ok ? ((await res.json()) as Spec) : "failed")).catch(() => setSpec("failed"));
  }, []);
  useEffect(() => {
    const follow = () => {
      const id = window.location.hash.slice(1);
      if (!id) return;
      setPart(partOf(id));
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    };
    follow();
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);
  // Only now the part that was linked to is on the page.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id && partOf(id) === part) document.getElementById(id)?.scrollIntoView();
  }, [part]);
  useEffect(() => { if (part === "api") load(); }, [part, load]);

  return (
    <div className="page">
      <h1>Documentation</h1>
      <div className="tabs" role="group" aria-label="Parts">
        {(Object.keys(PARTS) as Part[]).map((p) => <button key={p} aria-pressed={part === p} onClick={() => setPart(p)}>{PARTS[p]}</button>)}
      </div>
      {part === "guide" ? <Guide /> : part === "cli" ? SECTIONS.map((s) => (
        <section key={s.title} id={s.id} className="scroll-mt-4">
          <h2>{s.title}</h2>
          <p className="text-dim">{s.about}</p>
          <dl className="list">
            {s.lines.map(([command, about]) => (
              <div key={command} className="grid gap-x-6 gap-y-0.5 py-2 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                <dt className="mono break-words text-ink">{command}</dt><dd className="text-dim">{about}</dd>
              </div>
            ))}
          </dl>
        </section>
      )) : spec === "failed" ? (
        <p className="mt-6">The list could not be loaded. <button className="link" onClick={load}>Try again</button></p>
      ) : !spec ? <p className="mt-6 text-dim">Loading</p> : <Api spec={spec} />}
    </div>
  );
}

function Guide() {
  return (
    <div className="mt-6 text-[15px] leading-relaxed md:grid md:grid-cols-[180px_minmax(0,62ch)] md:gap-x-10">
      <nav aria-label="Chapters" className="max-md:mb-8 md:sticky md:top-6 md:self-start">
        <ul className="grid gap-1.5 max-md:grid-cols-2 max-md:gap-x-4">
          {GUIDE.map((c) => <li key={c.id}><a className="text-dim hover:text-ink" href={`#${c.id}`}>{c.title}</a></li>)}
          <li><a className="text-dim hover:text-ink" href="#words">Words</a></li>
        </ul>
      </nav>
      <div>
        {GUIDE.map((c) => (
          <section key={c.id} id={c.id} className="scroll-mt-6 first:!mt-0 !mt-11">
            <h2 className="!text-[18px] !leading-7">{c.title}</h2>
            <p>{c.about}</p>
            <ol className="mt-3 grid gap-2">
              {c.steps.map((step, i) => <li key={step} className="grid grid-cols-[1.5rem_1fr]"><span className="mono text-dim">{i + 1}</span><span>{step}</span></li>)}
            </ol>
            {c.also && <p className="mt-3 text-dim">{c.also}</p>}
          </section>
        ))}
        <section id="words" className="scroll-mt-6 !mt-11">
          <h2 className="!text-[18px] !leading-7">Words</h2>
          <dl className="list">
            {WORDS.map(([word, means]) => <div key={word} className="grid gap-x-6 py-2 sm:grid-cols-[150px_minmax(0,1fr)]"><dt className="font-medium text-ink">{word}</dt><dd>{means}</dd></div>)}
          </dl>
        </section>
      </div>
    </div>
  );
}

function Api({ spec }: { spec: Spec }) {
  const all = Object.entries(spec.paths).flatMap(([path, methods]) => METHODS.filter((m) => methods[m]).map((method) => ({ path, method, op: methods[method] })));
  return (
    <>
      <p className="mt-5 max-w-[68ch] text-dim">
        Send a key from Settings, API keys, as <span className="mono text-ink">Authorization: Bearer cliaas_…</span>. The web app works with <span className="mono text-ink">/api/desk</span>; so can you. People see what you do under the name in <span className="mono text-ink">x-cliaas-agent</span>.
        The same as a file: <a className="link" href="/api/docs">OpenAPI</a>.
      </p>
      {REQUESTS.map((r) => (
        <section key={r.about}>
          <h2>{r.about}</h2>
          <pre className="mono overflow-x-auto bg-zinc-950 px-4 py-3 text-zinc-100">{r.request}</pre>
          <pre className="mono mt-2 whitespace-pre-wrap break-words text-dim">{r.answer}</pre>
        </section>
      ))}
      {(spec.tags ?? []).map((tag) => {
        const shown = all.filter((x) => x.op.tags?.[0] === tag.name);
        return shown.length > 0 && (
          <section key={tag.name}>
            <h2>{tag.name}</h2>
            <ul className="list">
              {shown.map(({ path, method, op }) => (
                <li key={`${method} ${path}`} className="grid gap-x-6 gap-y-0.5 py-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <span className="mono break-words"><span className="inline-block w-14 text-dim">{method.toUpperCase()}</span><span className="text-ink">{path}</span></span>
                  <span className="text-dim">{op.summary}{op.parameters?.length ? <span className="mono"> {op.parameters.map((p) => p.name).join(", ")}</span> : null}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
