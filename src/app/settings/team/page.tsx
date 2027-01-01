import type { Metadata } from "next";
import Page, { Empty, NeedsAccounts } from "@/components/Page";
import Team from "@/components/settings/Team";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Team" };
export const dynamic = "force-dynamic";

export default async function TeamPage() {
  const { user, accounts } = await visitorOfPage();
  return (
    <Page title="Team" back={{ href: "/settings", name: "Settings" }}>
      {!accounts ? <NeedsAccounts what="A team" /> : mayAdminister(user) ? <Team me={user.id} owner={user.role === "owner"} /> : <Empty title="Only admins change the team" />}
    </Page>
  );
}
