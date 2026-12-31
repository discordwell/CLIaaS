"use client";

import { useState } from "react";
import type { Stats } from "@/lib/desk/stats";

type Step = Stats["steps"][number];

const HEIGHT = 96;

/** Round numbers for the scale, at most three lines. */
function scale(max: number): number[] {
  if (max <= 0) return [0];
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1_000, 2_000, 5_000, 10_000].find((s) => max / s <= 2) ?? Math.ceil(max / 2);
  return [0, step, ...(max > step ? [2 * step] : [])];
}

const long = (at: string): string => (at.length === 2 ? `${at}:00 to ${String(Number(at) + 1).padStart(2, "0")}:00`
  : new Date(`${at}T12:00:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }));
const short = (at: string): string => (at.length === 2 ? at : new Date(`${at}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));

/** Two rows of columns over the same days: what came in, and what went out, by people and by agents. */
export default function Columns({ steps }: { steps: Step[] }) {
  const [over, setOver] = useState<number | null>(null);
  const top = Math.max(...steps.map((s) => Math.max(s.came, s.people + s.agents)));
  const ticks = scale(top);
  const highest = Math.max(ticks[ticks.length - 1], top, 1);
  // Enough labels to find a day, never so many that they touch.
  const every = Math.max(1, Math.ceil(steps.length / 7));
  const step = over === null ? null : steps[over];

  const row = (name: string, parts: (s: Step) => Array<[string, number]>) => (
    <div>
      <p className="mb-1.5 text-[13px] text-ink">{name}</p>
      <div className="relative ml-7" style={{ height: HEIGHT }}>
        {ticks.map((t) => (
          <div key={t} className="absolute inset-x-0 border-t border-hair" style={{ bottom: (t / highest) * HEIGHT }}>
            <span className="mono absolute right-full top-0 -translate-y-1/2 pr-2 !text-[11px] text-dim">{t}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {steps.map((s, i) => (
            <div key={s.at} className={`flex h-full min-w-0 flex-1 flex-col-reverse items-center gap-[2px] ${over === i ? "bg-wash" : ""}`} onPointerEnter={() => setOver(i)}>
              {parts(s).filter(([, n]) => n > 0).map(([color, n]) => (
                <span key={color} className={`relative block w-[64%] max-w-[22px] ${color}`} style={{ height: Math.max(2, (n / highest) * HEIGHT - 1) }} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );

  return (
    <figure onPointerLeave={() => setOver(null)}>
      <div className="mb-3 flex min-h-[20px] flex-wrap items-center gap-x-5 text-[13px]" aria-live="polite">
        {step ? (
          <><b className="font-semibold text-ink">{long(step.at)}</b><span>{step.came} came in</span><span>{step.people} answered by people</span><span>{step.agents} by agents</span></>
        ) : (
          <><span className="flex items-center gap-2"><i className="block size-2.5 bg-ink" />people</span><span className="flex items-center gap-2"><i className="block size-2.5 bg-agent" />agents</span></>
        )}
      </div>
      <div className="grid gap-5">
        {row("Tickets that came in", (s) => [["bg-faint", s.came]])}
        {row("Replies that went out", (s) => [["bg-ink", s.people], ["bg-agent", s.agents]])}
      </div>
      <div className="ml-7 mt-1.5 flex" aria-hidden>
        {steps.map((s, i) => <span key={s.at} className="mono relative h-4 min-w-0 flex-1 !text-[11px] text-dim">{i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{short(s.at)}</span>}</span>)}
      </div>
      <details className="mt-3 text-[13px]">
        <summary className="text-dim hover:text-ink">As a table</summary>
        <table className="grid-table mt-2 max-w-[460px]">
          <thead><tr><th>{steps[0]?.at.length === 2 ? "Hour" : "Day"}</th><th className="num">Came in</th><th className="num">People</th><th className="num">Agents</th></tr></thead>
          <tbody>{steps.map((s) => <tr key={s.at}><td>{long(s.at)}</td><td className="num">{s.came}</td><td className="num">{s.people}</td><td className="num">{s.agents}</td></tr>)}</tbody>
        </table>
      </details>
    </figure>
  );
}
