import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import CustomerFrame from "@/components/sample/CustomerFrame";
import { AskAgent, Watch, When, WriteBack } from "@/components/sample/CustomerSide";
import { sampleDesk, sampleSince } from "@/lib/desk/sample";
import type { Actor, DeskRow } from "@/lib/desk/types";
import { isVisitor, visitorId } from "@/lib/desk/visit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "What the customer sees" };

const signed = (from: Actor): string =>
  from.kind === "agent" ? (/agent$/i.test(from.name) ? `${from.name} at Spokeday` : `${from.name}, software agent at Spokeday`) : from.name === "You" ? "You, for Spokeday" : `${from.name}, Spokeday`;

/** Mails are plain text; only bold print is shown as such. */
const Text = ({ body }: { body: string }) => body.split(/\n{2,}/).map((paragraph, i) => (
  <p key={i} className="mt-3 whitespace-pre-line text-pretty leading-7">
    {paragraph.split(/\*\*(.+?)\*\*/).map((part, j) => (j % 2 ? <b key={j} className="font-semibold">{part}</b> : part))}
  </p>
));

/** An agent was asked with the message and takes it in hand in a moment. */
const isNew = (at: string): boolean => Date.now() - Date.parse(at) < 5_000;

/** What goes on behind the counter while the customer waits. The customer does not see this line. */
function Waiting({ ticket, justNow }: { ticket: DeskRow; justNow: boolean }) {
  const onDesk = (text: string) => <Link href={`/tickets/${ticket.number}`} className="font-medium underline underline-offset-4">{text}</Link>;
  return (
    <p aria-live="polite" className="my-8 flex flex-wrap items-baseline gap-x-4 gap-y-1 border-l-2 border-[#2f4bff] py-1 pl-4">
      {ticket.claim ? <span className="text-[#2f4bff]">{ticket.claim.actor.name} is reading it.</span>
        : ticket.proposal ? <><span><span className="text-[#2f4bff]">{ticket.proposal.actor.name}</span> has written an answer. It waits for your approval.</span>{onDesk("Read it on the desk")}</>
          : ticket.handoff ? <><span><span className="text-[#2f4bff]">{ticket.handoff.actor.name}</span> handed this over. A person has to answer.</span>{onDesk("See why")}</>
            : justNow ? <span>It has arrived.</span> : <><span>Nobody has answered yet.</span><AskAgent number={ticket.number} />{onDesk("Answer it yourself")}</>}
    </p>
  );
}

export default async function CustomerPage({ params }: { params: Promise<{ number: string }> }) {
  const id = await visitorId();
  if (!id) redirect("/try");
  const thread = await sampleDesk(id).thread((await params).number);
  if (!thread) notFound();
  const { ticket, messages } = thread;
  const visible = messages.filter((m) => m.kind === "reply");
  const self = isVisitor(ticket.requester);
  const answer = visible.findLast((m) => m.from.kind !== "customer");
  const name = self ? "You" : ticket.requester.name;

  return (
    <CustomerFrame sees={self ? "You are the customer now" : `This is what ${name} sees`} back={ticket.lastFrom === "us" ? "/tickets" : `/tickets/${ticket.number}`}>
      <Watch ticketId={ticket.id} since={sampleSince(id)} read={ticket.lastFrom === "us" ? ticket.number : undefined} />
      <h1 className="text-pretty text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{ticket.subject}</h1>
      <p className="mt-2 font-mono text-xs text-zinc-500">Spokeday &lt;support@spokeday.example&gt;</p>
      <ol className="mt-6">
        {visible.map((m) => (
          <li key={m.id} id={m === answer ? "answer" : undefined} className="border-t border-zinc-300 py-6">
            <p className="flex items-baseline gap-x-3">
              <span className="font-semibold">{m.from.kind === "customer" ? name : signed(m.from)}</span>
              <When at={m.at} />
            </p>
            <Text body={m.body} />
          </li>
        ))}
      </ol>
      {ticket.lastFrom === "customer" && ticket.status !== "solved" && <Waiting ticket={ticket} justNow={isNew(ticket.lastAt)} />}
      <WriteBack number={ticket.number} name={self ? "the customer" : name.split(" ")[0]} />
    </CustomerFrame>
  );
}
