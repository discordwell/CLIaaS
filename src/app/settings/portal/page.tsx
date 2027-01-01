import type { Metadata } from "next";
import Page from "@/components/Page";
import PortalAddress from "@/components/settings/PortalAddress";
import { companyName } from "@/lib/company";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";
import { FILES_SLUG, slugOfDesk } from "@/lib/portal/desk";

export const metadata: Metadata = { title: "Customer portal" };
export const dynamic = "force-dynamic";

export default async function PortalSettingsPage() {
  const { user, accounts } = await visitorOfPage();
  return (
    <Page title="Customer portal" back={{ href: "/settings", name: "Settings" }}>
      <PortalAddress slug={accounts ? await slugOfDesk(user.workspaceId) : FILES_SLUG} company={accounts ? await companyName(user.workspaceId) : null} short={accounts && mayAdminister(user)} />
      {!accounts && <p className="mt-8 max-w-[62ch] border-l-2 border-wait pl-3">This desk has no accounts: whoever can open the address above can open your inbox, too. Give it to customers only after you have moved to a database (DATABASE_URL).</p>}
    </Page>
  );
}
