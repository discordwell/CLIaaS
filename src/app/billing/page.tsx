import type { Metadata } from "next";
import Page, { Empty, NeedsAccounts } from "@/components/Page";
import Billing from "@/components/settings/Billing";
import { visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Plan and billing" };
export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const { desk, user, accounts } = await visitorOfPage();
  const month = new Date().toISOString().slice(0, 7);
  const tickets = (await desk.rows()).filter((t) => t.createdAt.startsWith(month)).length;
  return (
    <Page title="Plan and billing" back={{ href: "/settings", name: "Settings" }}>
      {!accounts ? <NeedsAccounts what="A plan" /> : user.role === "owner" ? <Billing tickets={tickets} /> : <Empty title="Only the owner sees this" />}
    </Page>
  );
}
