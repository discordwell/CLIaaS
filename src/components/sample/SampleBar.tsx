"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Visit } from "@/lib/desk/visit";
import { currentWork, forgetWork, onWork, startWork, stopWork, type Work } from "./work";

const STEPS = ["approve", "look", "work", "write", "own"] as const;
type Step = (typeof STEPS)[number];

/** What is behind the visitor on this desk without the desk knowing it: skipped steps, and what they have read as the customer. */
type Passed = Step | `read:${string}`;
const PASSED = "cliaas-sample-passed";

function readPassed(since: string): Passed[] {
  try {
    const stored = JSON.parse(localStorage.getItem(PASSED) ?? "null") as { since: string; steps: Passed[] } | null;
    return stored?.since === since ? stored.steps : [];
  } catch {
    return [];
  }
}

export function pass(since: string, ...steps: Passed[]): void {
  try {
    localStorage.setItem(PASSED, JSON.stringify({ since, steps: [...new Set([...readPassed(since), ...steps])] }));
  } catch { /* the step comes again, nothing else */ }
}

type Seen = Visit & { passed: Passed[] };

/** The state of the visit, asked for again whenever `version` changes or, without one, when the desk's stream says so. */
function useVisit(version: number | undefined): { visit: Seen | null; ask: () => Promise<void> } {
  const [visit, setVisit] = useState<Seen | null>(null);
  const asking = useRef(false);
  const again = useRef(false);
  const ask = useCallback(async () => {
    if (asking.current) {
      again.current = true;
      return;
    }
    asking.current = true;
    do {
      again.current = false;
      const answer = await fetch("/try/state").then((r) => (r.ok ? (r.json() as Promise<Visit>) : null)).catch(() => null);
      if (answer) setVisit({ ...answer, passed: readPassed(answer.since) });
    } while (again.current);
    asking.current = false;
  }, []);

  useEffect(() => { void ask(); }, [ask, version]);
  const ownStream = version === undefined;
  useEffect(() => {
    if (!ownStream) return;
    const source = new EventSource("/api/desk/stream");
    source.onmessage = () => void ask();
    return () => source.close();
  }, [ask, ownStream]);
  return { visit, ask };
}

const link = "whitespace-nowrap underline decoration-zinc-400 underline-offset-4 hover:decoration-zinc-950";
// Marked important, because the inbox takes the looks of every button inside it away.
const main = "whitespace-nowrap bg-zinc-950! px-3! font-medium leading-7! text-white! hover:bg-zinc-700!";

function Post({ to, name, value, className, children }: { to: string; name?: string; value?: string; className: string; children: React.ReactNode }) {
  return (
    <form method="post" action={to} className="contents">
      {name && <input type="hidden" name={name} value={value} />}
      <button type="submit" className={className}>{children}</button>
    </form>
  );
}

const guide = "/docs#agents";
/** Opens beside the desk: reading something must not take the desk away. */
function Guide({ className, children }: { className: string; children: React.ReactNode }) {
  return <a href={guide} target="_blank" rel="noopener" className={className}>{children}</a>;
}

/** Above the inbox while a visitor works at the sample desk: where they are, and one thing to do next. */
export default function SampleBar({ openTicket, version, sending, showDrafts }: {
  openTicket?: { id: string; number: string } | null;
  version?: number;
  /** A reply is held back for a moment. */
  sending?: boolean;
  /** Where the page is an inbox already: to the list in which the drafts appear. */
  showDrafts?: () => void;
}) {
  const { visit, ask } = useVisit(version);
  const router = useRouter();
  const work = useSyncExternalStore(onWork, currentWork, currentWork);
  const skip = (step: Step) => {
    if (visit) pass(visit.since, step);
    void ask();
  };
  const letWork = (left: number) => {
    void startWork(left);
    if (showDrafts) showDrafts();
    else router.push("/tickets?view=approval");
  };
  const atEnd = !!visit && work.state === "idle" && !ownNews(visit, openTicket?.number) && nextStep(visit) === "own";
  const own = !!visit?.own.length && (visit.own.includes(openTicket?.number ?? "") || (!!visit.wrote && visit.wrote.state !== "answered"));

  return (
    <div role="region" aria-label="Sample desk" className="border-b border-zinc-300 bg-zinc-100 px-4 py-1 text-[13px] leading-7 text-zinc-950">
      <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-6">
        <p className="mr-auto whitespace-nowrap">
          <b className="font-semibold">Sample desk</b>
          <span className="text-zinc-600"><span className="hidden xl:inline"> of Spokeday, an invented company</span>. Nothing is sent.</span>
        </p>
        <div className="order-last flex w-full min-w-0 items-center gap-x-4 pb-0.5 sm:order-none sm:w-auto sm:pb-0">
          {visit && <Next visit={visit} open={openTicket?.number} sending={sending} work={work} skip={skip} letWork={letWork} />}
        </div>
        <div className="flex items-center gap-x-3 text-zinc-600 sm:gap-x-4">
          <Post to="/try/open" name="again" value="1" className={link}>Start again</Post>
          {visit?.home === "account"
            ? <Post to="/try/leave" className={link}><span className="hidden sm:inline">Back to my tickets</span><span className="sm:hidden">My tickets</span></Post>
            : <Link href="/try/own" className={atEnd ? `${main} max-sm:px-1.5!` : link}><span className="hidden sm:inline">Your own desk</span><span className="sm:hidden">Own desk</span></Link>}
        </div>
      </div>
      {own && !visit.answers.model && (
        <p className={`pb-1 text-xs leading-5 text-zinc-600 ${visit.own.includes(openTicket?.number ?? "") ? "" : "hidden sm:block"}`}>
          {visit.answers.spent ? "The model has answered enough for today." : "No model is connected."} A simple agent looks it up in the articles.
          {" "}With <Guide className="underline decoration-zinc-400 underline-offset-2 hover:decoration-zinc-950">Claude Code</Guide> or an API key it would be Claude.
        </p>
      )}
    </div>
  );
}

/** A ticket of their own is what the visitor waits for, whatever step it is. */
function ownNews({ wrote, passed }: Seen, open: string | undefined): "draft" | "handoff" | "answered" | null {
  if (!wrote || wrote.state === "open") return null;
  if (wrote.state === "answered") return passed.includes(`read:${wrote.number}`) ? null : "answered";
  return open === wrote.number ? null : wrote.state;
}

function nextStep({ answered, first, left, wrote, passed }: Seen): Step {
  const done: Record<Step, boolean> = { approve: !!answered || !first, look: !answered, work: left === 0, write: !!wrote, own: false };
  return STEPS.find((s) => !done[s] && !passed.includes(s)) ?? "own";
}

function Next({ visit, open, sending, work, skip, letWork }: {
  visit: Seen; open?: string; sending?: boolean; work: Work; skip: (step: Step) => void; letWork: (left: number) => void;
}) {
  const { answered, wrote, first, left, reading } = visit;
  const say = (text: string) => <span className="min-w-0 truncate">{text}</span>;

  if (work.state !== "idle") {
    return (
      <>
        <span className="min-w-0 truncate text-[#2f4bff]" aria-live="polite">
          <span className="mr-2 font-mono text-xs">{Math.min(work.done + 1, work.of)}/{work.of}</span>
          {reading ? `Claude reads: ${reading.subject}` : "Claude takes the next one"}
        </span>
        {work.state === "running"
          ? <button type="button" onClick={stopWork} className={main}>Stop</button>
          : <span className="whitespace-nowrap text-zinc-600">Stops after this one</span>}
      </>
    );
  }
  if (work.done > 0 && first) {
    return (
      <>
        {say(`${many(work.drafts, "draft")}, ${work.handedOver} handed over to you.`)}
        <Link href={`/tickets/${first}?view=approval`} onClick={forgetWork} className={main}>Read the first draft</Link>
      </>
    );
  }

  const news = ownNews(visit, open);
  if (wrote && news === "answered") return <>{say("Your ticket is answered.")}<Link href={`/try/customer/${wrote.number}#answer`} className={main}>See what you got</Link></>;
  if (wrote && news) {
    return (
      <>
        {say(news === "draft" ? "Your ticket has a draft." : "Your ticket was handed over to you.")}
        <Link href={`/tickets/${wrote.number}`} className={main}>Open #{wrote.number}</Link>
      </>
    );
  }
  if (sending && !answered) return say("It goes out in a moment.");

  const step = nextStep(visit);
  const later = step !== "own" && <button type="button" onClick={() => skip(step)} className={`${link} text-zinc-600`}>Skip</button>;
  switch (step) {
    case "approve":
      return (
        <>
          {open === first
            ? say("Read Claude's answer and approve it.")
            : <>{say("Claude has written an answer.")}<Link href={`/tickets/${first}`} className={main}>Open #{first}</Link></>}
          {later}
        </>
      );
    case "look":
      return <>{say("Sent.")}<Link href={`/try/customer/${answered!.number}#answer`} className={main}>See what {answered!.name.split(" ")[0]} got</Link>{later}</>;
    case "work":
      return (
        <>
          {say(work.error ?? `${left} not looked at.`)}
          <button type="button" onClick={() => letWork(left)} className={main}>Let Claude work the queue</button>
          {later}
        </>
      );
    case "write":
      return <><Link href="/try/write" className={main}>Write a ticket yourself</Link>{later}</>;
    case "own":
      return (
        <>
          <Guide className={link}>Claude Code</Guide>
          <Link href="/try/write" className={link}>Write another</Link>
        </>
      );
  }
}

const many = (n: number, what: string): string => `${n} ${what}${n === 1 ? "" : "s"}`;
