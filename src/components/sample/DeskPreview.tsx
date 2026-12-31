import { waitsSince } from "@/lib/desk/due";
import type { Showcase } from "@/lib/desk/showcase";
import type { DeskRow } from "@/lib/desk/types";

/**
 * The inbox with a draft to decide on, drawn from the sample desk without any
 * script. Every button in it is real: it opens a desk and does what it says there.
 */
export default function DeskPreview({ data }: { data: Showcase }) {
  const { views, rows, thread, now } = data;
  const { ticket, messages, proposals } = thread;
  const [draft] = proposals;
  const shown = rows.slice(0, 24);
  return (
    <form method="post" action="/try/open" aria-label="The inbox with a draft to decide on" className="border border-zinc-950 bg-white text-left text-[13px] leading-5">
      <div className="hidden items-stretch gap-5 overflow-hidden whitespace-nowrap border-b border-zinc-200 px-4 leading-9 lg:flex">
        <b className="font-bold">Spokeday</b>
        {views.map((v, i) => (
          <span key={v.name} className={i ? "text-zinc-500" : "-mb-px border-b-2 border-zinc-950 font-semibold"}>
            {v.name} <span className="ml-1 font-mono text-[11px] font-normal text-zinc-500">{v.count}</span>
          </span>
        ))}
      </div>
      <div className="lg:grid lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="hidden border-r border-zinc-200 py-2 lg:block">
          {shown.map((t) => <Row key={t.id} ticket={t} now={now} current={t.id === ticket.id} />)}
        </div>
        <div className="flex flex-col">
          <div className="border-b border-zinc-200 px-4 py-3 sm:px-5">
            <p className="text-[17px] font-semibold leading-6 tracking-tight">{ticket.subject}</p>
            <p className="font-mono text-[11px] text-zinc-500">#{ticket.number} <span className="ml-2">{ticket.requester.company}</span> <span className="ml-2 text-red-600">waits {waited(ticket, now)}</span></p>
          </div>
          <div className="px-4 py-3 sm:px-5">
            <p className="font-semibold">{messages[0].from.name}</p>
            {messages[0].body.split("\n\n").filter((p) => p.length > 40).map((p) => <p key={p} className="mt-1 max-w-[62ch] text-[14px] leading-[21px]">{p}</p>)}
          </div>
          <div className="flex-1 bg-black px-4 pb-4 pt-3 text-zinc-100 sm:px-5">
            <p className="flex items-baseline justify-between gap-4 font-semibold">
              <span><span className="text-[#9fb0ff]">{draft.actor.name}</span> wants to send this</span>
              <span className="flex items-center gap-2 font-mono text-[11px] font-normal">
                <span aria-hidden className="flex gap-0.5">{Array.from({ length: 10 }, (_, i) => <i key={i} className={`h-2.5 w-[5px] ${i < Math.round(draft.confidence * 10) ? "bg-[#9fb0ff]" : "bg-zinc-700"}`} />)}</span>
                {Math.round(draft.confidence * 100)}% sure
              </span>
            </p>
            {draft.body.split("\n\n").map((p) => <p key={p} className="mt-2 max-w-[62ch] whitespace-pre-line text-[14.5px] leading-[21px]">{p}</p>)}
            <ul className="mt-3 space-y-1 border-t border-zinc-700 pt-3 text-zinc-300">
              {draft.reasons.map((r) => <li key={r}>{r}</li>)}
              {draft.sources.map((s) => <li key={s.id} className="text-zinc-400">“{s.quote}” <span className="underline decoration-zinc-600 underline-offset-2">{s.title}</span></li>)}
            </ul>
            <div className="mt-4 flex flex-wrap items-center gap-x-1 gap-y-2">
              <button name="approve" value={ticket.number} className="mr-2 grow bg-[#4ade80] px-4 py-2.5 text-[15px] font-semibold text-black hover:brightness-110 sm:grow-0 sm:py-2">Approve and send</button>
              <button name="ticket" value={ticket.number} className="px-3 py-2 font-medium hover:bg-zinc-800">Edit</button>
              <button name="ticket" value={ticket.number} className="px-3 py-2 font-medium hover:bg-zinc-800">Reject</button>
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}

function Row({ ticket: t, now, current }: { ticket: DeskRow; now: number; current: boolean }) {
  const urgent = t.priority === "urgent";
  return (
    <button
      name="ticket" value={t.number}
      className={`relative grid w-full grid-cols-[14px_112px_minmax(0,1fr)_58px_40px] items-center gap-x-1.5 whitespace-nowrap px-3 text-left leading-[29px] hover:bg-zinc-50 ${current ? "bg-zinc-100 shadow-[inset_3px_0_0_#09090b]" : ""}`}
    >
      <span aria-hidden className={`font-mono text-[11px] font-bold ${urgent ? "text-red-600" : ""}`}>{urgent ? "!!" : t.priority === "high" ? "!" : ""}</span>
      <span className="truncate">{t.requester.name}</span>
      <span className="truncate text-zinc-500"><span className="mr-2 text-zinc-950">{t.subject}</span>{t.snippet}</span>
      <span className="font-mono text-[11px] text-[#2f4bff]">{t.proposal ? "draft" : t.handoff ? "asks you" : ""}</span>
      <span className="text-right font-mono text-[11px]">{waited(t, now)}</span>
    </button>
  );
}

function waited(t: DeskRow, now: number): string {
  const minutes = Math.floor((now - Date.parse(waitsSince(t))) / 60_000);
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, "0")}`;
  return `${Math.floor(minutes / 1440)}d`;
}
