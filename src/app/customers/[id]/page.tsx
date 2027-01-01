import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import CrmPanel from "@/components/CrmPanel";
import Page, { Empty } from "@/components/Page";
import RelatedObjectsPanel from "@/components/RelatedObjectsPanel";
import { ago, day } from "@/lib/ago";
import { needsReply } from "@/lib/desk";
import { customerRef, ticketsOf } from "@/lib/desk/customers";
import { deskOfPage } from "@/lib/desk/page";
import type { DeskRow } from "@/lib/desk/types";
import { unfinishedOn } from "@/lib/features/unfinished";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

const load = cache(async (id: string) => {
  const desk = await deskOfPage();
  const ref = decodeURIComponent(id);
  const [customers, rows] = await Promise.all([desk.store.customers(), desk.rows()]);
  const customer = customers.find((c) => customerRef(c) === ref) ?? customers.find((c) => c.email?.toLowerCase() === ref.toLowerCase());
  return customer && { customer, rows, customers };
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.customer.name ?? "Customers" };
}

const STATUS: Record<DeskRow["status"], string> = { open: "open", pending: "with the customer", on_hold: "on hold", solved: "solved", closed: "closed" };

export default async function CustomerPage({ params }: Props) {
  const found = await load((await params).id);
  if (!found) notFound();
  const { customer, customers, rows } = found;
  const tickets = ticketsOf(customer, rows);
  const colleagues = customer.company ? customers.filter((c) => c.company === customer.company && customerRef(c) !== customerRef(customer)) : [];
  const first = tickets.reduce<string | null>((at, t) => (!at || t.createdAt < at ? t.createdAt : at), null);
  const facts: Array<[string, React.ReactNode]> = [
    ["E-mail", customer.email && <a className="link" href={`mailto:${customer.email}`}>{customer.email}</a>],
    ["Phone", customer.phone && <a className="link" href={`tel:${customer.phone}`}>{customer.phone}</a>],
    ["Company", customer.company], ["Plan", customer.plan], ["First wrote", first && day(first)],
  ];

  return (
    <Page title={customer.name} back={{ href: "/customers", name: "Customers" }}>
      <dl className="mt-3 flex flex-wrap gap-x-10 gap-y-2">
        {facts.filter(([, value]) => value).map(([name, value]) => (
          <div key={name} className="min-w-0"><dt className="text-[12.5px] text-dim">{name}</dt><dd className="truncate text-ink">{value}</dd></div>
        ))}
      </dl>
      <section>
        <h2>{tickets.length} {tickets.length === 1 ? "ticket" : "tickets"}</h2>
        {!tickets.length ? <Empty title="No tickets">{customer.name} has not written yet.</Empty> : (
          <ul className="list items">
            {tickets.map((t) => (
              <li key={t.id}>
                <Link href={`/tickets/${encodeURIComponent(t.number)}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-2 sm:grid-cols-[64px_minmax(0,1fr)_132px_88px] sm:items-baseline">
                  <span className="mono hidden text-dim sm:block">#{t.number}</span>
                  <span className="min-w-0 truncate"><span className="font-medium text-ink">{t.subject}</span> <span className="text-dim">{t.snippet}</span></span>
                  <span className={`row-start-2 sm:row-start-auto ${needsReply(t) ? "text-wait" : "text-dim"}`}>
                    {t.proposal ? <span className="text-agent">draft ready</span> : needsReply(t) ? "waits for us" : STATUS[t.status]}
                  </span>
                  <span className="mono text-right text-dim">{ago(t.lastAt)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      {colleagues.length > 0 && (
        <section>
          <h2>Also at {customer.company}</h2>
          <p className="flex flex-wrap gap-x-5 gap-y-1">
            {colleagues.slice(0, 30).map((c) => <Link key={customerRef(c)} className="link" href={`/customers/${encodeURIComponent(customerRef(c))}`}>{c.name}</Link>)}
            {colleagues.length > 30 && <Link className="link text-dim" href={`/customers?q=${encodeURIComponent(customer.company!)}`}>all {colleagues.length + 1}</Link>}
          </p>
        </section>
      )}
      {unfinishedOn() && customer.id && <><CrmPanel customerId={customer.id} customerEmail={customer.email ?? ""} /><RelatedObjectsPanel entityType="customer" entityId={customer.id} /></>}
    </Page>
  );
}
