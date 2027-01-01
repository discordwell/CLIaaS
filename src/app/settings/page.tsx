import type { Metadata } from "next";
import Link from "next/link";
import Page from "@/components/Page";
import { span } from "@/lib/ago";
import { mailStatus } from "@/lib/email/status";
import { companyName } from "@/lib/company";
import { openMail } from "@/lib/mail/store";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";
import { slugOfDesk } from "@/lib/portal/desk";
import { holdsConnectors } from "@/lib/workspace-in-hand";
import { listWebhooks } from "@/lib/webhooks";
import { getAllConnectorStatuses } from "@/lib/connector-service";
import { UNFINISHED, unfinishedOn } from "@/lib/features/unfinished";

export const metadata: Metadata = { title: "Settings" };
export const dynamic = "force-dynamic";

interface Line { href: string; name: string; about: string; now?: string }

export default async function SettingsPage() {
  const { desk, user, accounts } = await visitorOfPage();
  const admin = mayAdminister(user);
  const [people, policy, rows] = await Promise.all([desk.people(), desk.policy(), desk.rows()]);
  const team = people.filter((p) => p.kind === "person").length;
  const tags = new Set(rows.flatMap((r) => r.tags)).size;
  const hooks = admin ? listWebhooks(user.workspaceId).filter((w) => w.enabled).length : 0;
  const connects = admin && (await holdsConnectors(user.workspaceId));
  const helpdesks = connects ? getAllConnectorStatuses().filter((c) => c.configured).map((c) => c.name) : [];
  const mail = mailStatus();
  const company = accounts ? await companyName(user.workspaceId) : "";
  const mailbox = admin ? (await (await openMail(accounts ? user.workspaceId : undefined)).box()) : null;
  const mailNow = mailbox?.connection ? (mailbox.reading?.problem ? `${mailbox.connection.address}: does not answer` : mailbox.connection.address) : mail.out ? `goes out by ${mail.out}` : "not connected";

  const groups: Array<[string, Array<Line | false>]> = [
    ["You", [accounts && { href: "/settings/profile", name: "Name and password", about: "How you are called and how you sign in", now: desk.me.name }]],
    ["The desk", [
      accounts && admin && { href: "/settings/company", name: "Company", about: "What customers and teammates read", now: company },
      accounts && admin && { href: "/settings/team", name: "Team", about: "Who works here and what they may do", now: `${team} ${team === 1 ? "person" : "people"}` },
      { href: "/settings/reply-times", name: "Reply times", about: "When a ticket is late", now: policy.replyWithin && `urgent ${span(policy.replyWithin.urgent)}, normal ${span(policy.replyWithin.normal)}` },
      { href: "/settings/tags", name: "Tags", about: "Rename them, put two together, throw one away", now: tags ? String(tags) : "none yet" },
      accounts && user.role === "owner" && { href: "/billing", name: "Plan and billing", about: "What you pay and what you use" },
    ]],
    ["In and out", [
      { href: "/settings/portal", name: "Customer portal", about: "Where customers read articles, write to you and follow their tickets", now: accounts ? `/portal/${await slugOfDesk(user.workspaceId)}` : undefined },
      admin && { href: "/settings/email", name: "E-mail", about: "Mails become tickets, answers go out", now: mailNow },
      admin && { href: "/import", name: "Import", about: "Tickets and customers from your old helpdesk or a spreadsheet" },
      connects && { href: "/settings/connections", name: "Other helpdesks", about: "Work here while the tickets stay there", now: helpdesks.join(", ") || "none connected" },
    ]],
    ["For a technician", [
      accounts && admin && { href: "/settings/api-keys", name: "API keys", about: "For agents and programs that work on this desk" },
      admin && { href: "/settings/webhooks", name: "Webhooks", about: "Tell another program when something happens", now: hooks ? String(hooks) : "none" },
    ]],
    ["More", [
      { href: "/docs", name: "Documentation", about: "How to use the desk, in plain words" },
    ]],
  ];

  return (
    <Page title="Settings">
      {groups.map(([name, lines]) => {
        const shown = lines.filter((l): l is Line => !!l);
        return shown.length > 0 && (
          <section key={name} className="!mt-7 max-sm:first-of-type:!mt-2">
            <h2>{name}</h2>
            <ul className="list items">
              {shown.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 py-2.5 sm:grid-cols-[180px_minmax(0,1fr)_auto]">
                    <span className="font-medium text-ink">{l.name}</span>
                    <span className="col-span-2 row-start-2 text-dim sm:col-span-1 sm:row-start-auto">{l.about}</span>
                    {l.now && <span className="text-right">{l.now}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      {!admin ? null : unfinishedOn() ? (
        <section>
          <h2>Not finished</h2>
          <p className="flex max-w-[68ch] flex-wrap gap-x-5 gap-y-1">{UNFINISHED.map((u) => <Link key={u.name} className="link" href={u.open ?? u.pages[0]}>{u.name}</Link>)}</p>
        </section>
      ) : (
        <p className="hint mt-5 max-w-[68ch]">{UNFINISHED.length} more parts, from campaigns to workforce planning, are in the program but not finished, and switched off.</p>
      )}
      {!accounts && <p className="hint mt-6 max-w-[60ch]">This desk is files on this machine. Accounts, a team and API keys come with a database (DATABASE_URL).</p>}
    </Page>
  );
}
