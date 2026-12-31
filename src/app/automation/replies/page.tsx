import type { Metadata } from "next";
import Replies from "@/components/automation/Replies";
import Page from "@/components/Page";
import { choicesOf } from "@/lib/desk/choices";
import { deskOfPage } from "@/lib/desk/page";
import { AUTOMATION_TABS } from "../tabs";

export const metadata: Metadata = { title: "Canned responses and macros" };
export const dynamic = "force-dynamic";

export default async function RepliesPage() {
  return (
    <Page title="Automation" tabs={AUTOMATION_TABS} at="/automation/replies">
      <Replies choices={await choicesOf(await deskOfPage())} />
    </Page>
  );
}
