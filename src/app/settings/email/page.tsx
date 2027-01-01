import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Page from "@/components/Page";
import Mailbox from "@/components/settings/Mailbox";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";
import { viewOf } from "@/lib/mail/admin";
import { openMail } from "@/lib/mail/store";

export const metadata: Metadata = { title: "E-mail" };
export const dynamic = "force-dynamic";

export default async function EmailPage() {
  const { user, accounts } = await visitorOfPage();
  if (!mayAdminister(user)) redirect("/settings");
  const sent = await headers();
  const inbound = `${sent.get("x-forwarded-proto") ?? "http"}://${sent.get("x-forwarded-host") ?? sent.get("host")}/api/email/inbound/`;
  const workspaceId = accounts ? user.workspaceId : undefined;
  return (
    <Page title="E-mail" back={{ href: "/settings", name: "Settings" }}>
      <Mailbox first={await viewOf(await openMail(workspaceId), { workspaceId })} inbound={inbound} />
    </Page>
  );
}
