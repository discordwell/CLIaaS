import type { Metadata } from "next";
import Replies from "@/components/automation/Replies";
import Only from "@/components/Only";
import Page from "@/components/Page";
import { choicesOf } from "@/lib/desk/choices";
import { visitorOfPage } from "@/lib/desk/page";
import { may } from "@/lib/rbac";
import { AUTOMATION_TABS } from "../tabs";

export const metadata: Metadata = { title: "Canned responses and macros" };
export const dynamic = "force-dynamic";

export default async function RepliesPage() {
  const { desk, user } = await visitorOfPage();
  const [answers, rules] = await Promise.all([may(user, "tickets:reply_public"), may(user, "automation:edit")]);
  return (
    <Page title="Automation" tabs={AUTOMATION_TABS} at="/automation/replies">
      <Only may={answers} who="teammates who answer"><Replies choices={await choicesOf(desk)} macros={rules} /></Only>
    </Page>
  );
}
