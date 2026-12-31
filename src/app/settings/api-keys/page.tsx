import type { Metadata } from "next";
import Page, { Empty, NeedsAccounts } from "@/components/Page";
import ApiKeys from "@/components/settings/ApiKeys";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "API keys" };
export const dynamic = "force-dynamic";

export default async function ApiKeysPage() {
  const { user, accounts } = await visitorOfPage();
  return (
    <Page title="API keys" back={{ href: "/settings", name: "Settings" }}>
      {!accounts ? <NeedsAccounts what="An API key" /> : mayAdminister(user) ? <ApiKeys /> : <Empty title="Only admins make keys" />}
    </Page>
  );
}
