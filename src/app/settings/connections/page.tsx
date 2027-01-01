import type { Metadata } from "next";
import Link from "next/link";
import Page, { Empty } from "@/components/Page";
import Connection from "@/components/settings/Connection";
import { getAllConnectorStatuses } from "@/lib/connector-service";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";
import { holdsConnectors } from "@/lib/workspace-in-hand";

export const metadata: Metadata = { title: "Other helpdesks" };
export const dynamic = "force-dynamic";

export default async function ConnectionsPage() {
  const { user, accounts } = await visitorOfPage();
  if (accounts && !(await holdsConnectors(user.workspaceId))) return <Page title="Other helpdesks" back={{ href: "/settings", name: "Settings" }}><Empty title="Not on this installation">It serves several companies, and another helpdesk can be connected to only one of them. Bring your tickets in with an import.</Empty></Page>;
  if (!mayAdminister(user)) return <Page title="Other helpdesks" back={{ href: "/settings", name: "Settings" }}><Empty title="Only admins see this" /></Page>;
  const all = getAllConnectorStatuses();
  const connected = all.filter((c) => c.configured);
  return (
    <Page title="Other helpdesks" back={{ href: "/settings", name: "Settings" }} actions={<Link className="btn" href="/import">Import a file instead</Link>}>
      <p className="mt-1 max-w-[62ch] text-dim">Work here while the tickets stay in your old helpdesk: answers, notes and changes go back to it.</p>
      {connected.length > 0 && <section><h2>Connected</h2><ul className="list">{connected.map((c) => <Connection key={c.id} id={c.id} name={c.name} />)}</ul></section>}
      <section>
        <h2>{connected.length ? "Others" : "None is connected"}</h2>
        <p className="text-dim">Set these where the program runs, then start it again.</p>
        <dl className="list">
          {all.filter((c) => !c.configured).map((c) => (
            <div key={c.id} className="grid gap-x-6 py-2 sm:grid-cols-[180px_1fr]">
              <dt className="text-ink">{c.name}</dt>
              <dd className="mono break-words text-dim">{Object.keys(c.envVars).join(", ")}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Page>
  );
}
