import type { Metadata } from "next";
import Page, { Empty, NeedsAccounts } from "@/components/Page";
import Company from "@/components/settings/Company";
import { company } from "@/lib/company";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Company" };
export const dynamic = "force-dynamic";

export default async function CompanyPage() {
  const { user, accounts } = await visitorOfPage();
  return (
    <Page title="Company" back={{ href: "/settings", name: "Settings" }}>
      {!accounts ? <NeedsAccounts what="A name for the desk" /> : mayAdminister(user) ? <Company {...await company(user.workspaceId)} zones={Intl.supportedValuesOf("timeZone")} /> : <Empty title="Only admins change the name" />}
    </Page>
  );
}
