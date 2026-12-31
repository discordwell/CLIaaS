import type { Metadata } from "next";
import Page from "@/components/Page";
import ReplyTimes from "@/components/settings/ReplyTimes";
import { deskOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Reply times" };
export const dynamic = "force-dynamic";

export default async function ReplyTimesPage() {
  const policy = await (await deskOfPage()).policy();
  return (
    <Page title="Reply times" back={{ href: "/settings", name: "Settings" }}>
      <p className="mt-1 max-w-[60ch] text-dim">In this time a customer should have an answer. Later than that the ticket is late, and the reports count it as such.</p>
      <ReplyTimes policy={policy} />
    </Page>
  );
}
