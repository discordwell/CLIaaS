import type { Metadata } from "next";
import Rules from "@/components/automation/Rules";
import Only from "@/components/Only";
import Page from "@/components/Page";
import { choicesOf } from "@/lib/desk/choices";
import { daysAgo } from "@/lib/ago";
import { deskAndRight } from "@/lib/desk/page";
import { runsHere } from "@/lib/desk/rules";
import { AUTOMATION_TABS } from "./tabs";

export const metadata: Metadata = { title: "Rules" };
export const dynamic = "force-dynamic";

export default async function RulesPage() {
  const { desk, mayChange } = await deskAndRight("automation:edit");
  const [rules, { events }, choices] = await Promise.all([desk.store.rules(), desk.store.activity(daysAgo(30)), choicesOf(desk)]);
  // One run can leave several lines on a ticket, all of the same moment.
  const runs = new Map<string, Set<string>>();
  for (const e of events) if (e.actor.kind === "rule" && e.actor.id) runs.set(e.actor.id, (runs.get(e.actor.id) ?? new Set()).add(`${e.ticketId} ${e.at}`));
  return (
    <Page title="Automation" tabs={AUTOMATION_TABS} at="/automation">
      <Only may={mayChange}><Rules
        rules={rules.filter(runsHere).map((r) => ({ ...r, ran: runs.get(r.id)?.size ?? 0 }))}
        foreign={rules.filter((r) => !runsHere(r)).map(({ id, name }) => ({ id, name }))}
        choices={choices}
      /></Only>
    </Page>
  );
}
