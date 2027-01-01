import type { Metadata } from "next";
import Only from "@/components/Only";
import Page, { Empty } from "@/components/Page";
import Tags from "@/components/settings/Tags";
import { deskAndRight } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Tags" };
export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const { desk, mayChange } = await deskAndRight("tickets:update_status");
  const counts = new Map<string, number>();
  for (const row of await desk.rows()) for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return (
    <Page title="Tags" back={{ href: "/settings", name: "Settings" }}>
      {counts.size ? <Only may={mayChange} who="teammates who answer"><Tags tags={[...counts].map(([name, tickets]) => ({ name, tickets })).sort((a, b) => a.name.localeCompare(b.name))} /></Only> : (
        <Empty title="No tags yet">Tags are made in the inbox: open a ticket and press T.</Empty>
      )}
    </Page>
  );
}
