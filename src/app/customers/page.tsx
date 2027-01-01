import type { Metadata } from "next";
import Link from "next/link";
import Page, { Empty } from "@/components/Page";
import { ago } from "@/lib/ago";
import { customerLines, type CustomerLine } from "@/lib/desk/customers";
import { deskOfPage } from "@/lib/desk/page";
import { searchable, searchWords } from "@/lib/desk/searchable";

export const metadata: Metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

const PER_PAGE = 100;

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const { q = "", page = "1" } = await searchParams;
  const desk = await deskOfPage();
  const [customers, rows] = await Promise.all([desk.store.customers(), desk.rows()]);
  const words = searchWords(q);
  const all = customerLines(customers, rows)
    .filter((c) => { const text = words.length ? searchable(`${c.name}\n${c.email ?? ""}\n${c.company ?? ""}`) : ""; return words.every((w) => text.includes(w)); })
    // Whoever waits comes first, then whoever wrote last.
    .sort((a, b) => Number(b.waiting > 0) - Number(a.waiting > 0) || (b.lastAt ?? "").localeCompare(a.lastAt ?? "") || a.name.localeCompare(b.name));
  const pages = Math.max(1, Math.ceil(all.length / PER_PAGE));
  const at = Math.min(Math.max(1, Math.floor(Number(page)) || 1), pages);
  const shown = all.slice((at - 1) * PER_PAGE, at * PER_PAGE);
  const link = (n: number) => `/customers?${new URLSearchParams({ ...(q ? { q } : {}), page: String(n) })}`;

  return (
    <Page title="Customers" actions={customers.length > 0 && (
      <form className="w-full sm:w-72"><input className="input" type="search" name="q" defaultValue={q} placeholder="Name, address or company" aria-label="Search customers" /></form>
    )}>
      {!customers.length ? (
        <Empty title="No customers yet" action={<Link className="btn" href="/import">Import tickets</Link>}>
          Everybody who writes to you is listed here with their tickets.
        </Empty>
      ) : (
        <>
          <p className="mt-1 text-dim">{all.length.toLocaleString("en")} {q ? `found for “${q}”` : all.length === 1 ? "customer" : "customers"}</p>
          {shown.length > 0 && <List customers={shown} />}
          {pages > 1 && (
            <nav className="mt-5 flex items-center gap-2" aria-label="More customers">
              {at > 1 && <Link className="btn" href={link(at - 1)}>Previous</Link>}
              {at < pages && <Link className="btn" href={link(at + 1)}>Next</Link>}
              <span className="text-dim">{at} of {pages}</span>
            </nav>
          )}
        </>
      )}
    </Page>
  );
}

function List({ customers }: { customers: CustomerLine[] }) {
  return (
    <ul className="list items mt-4">
      {customers.map((c) => (
        <li key={c.ref}>
          <Link href={`/customers/${encodeURIComponent(c.ref)}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 py-2 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.3fr)_88px_96px] sm:items-baseline sm:py-[7px]">
            <span className="truncate font-medium text-ink">{c.name}</span>
            <span className="row-start-2 truncate text-dim sm:row-start-auto">{c.company}<span className="sm:hidden">{c.company && c.email ? ", " : ""}{c.email}</span></span>
            <span className="hidden truncate text-dim sm:block">{c.email}</span>
            <span className={`text-right sm:text-left ${c.waiting ? "text-wait" : "text-dim"}`}>{c.waiting ? "waits" : c.open ? `${c.open} open` : ""}</span>
            <span className="mono row-start-2 text-right text-dim sm:row-start-auto">{c.lastAt ? ago(c.lastAt) : "no ticket"}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
