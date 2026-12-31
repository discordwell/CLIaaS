import type { Metadata } from "next";
import Page, { NeedsAccounts } from "@/components/Page";
import Profile from "@/components/settings/Profile";
import { visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Name and password" };
export const dynamic = "force-dynamic";

export default async function ProfilePage() {
  const { desk, user, accounts } = await visitorOfPage();
  return (
    <Page title="Name and password" back={{ href: "/settings", name: "Settings" }}>
      {accounts ? <Profile name={desk.me.name} email={user.email} /> : <NeedsAccounts what="A name of your own" />}
    </Page>
  );
}
