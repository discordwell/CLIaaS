import type { Metadata } from "next";
import Page, { Empty } from "@/components/Page";
import Tags from "@/components/settings/Tags";
import { deskOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Tags" };
export const dynamic = "force-dynamic";

export default async function TagsPage() {
  const counts = new Map<string, number>();
  for (const row of await (await deskOfPage()).rows()) for (const tag of row.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return (
    <Page title="Tags" back={{ href: "/settings", name: "Settings" }}>
      {counts.size ? <Tags tags={[...counts].map(([name, tickets]) => ({ name, tickets })).sort((a, b) => a.name.localeCompare(b.name))} /> : (
        <Empty title="No tags yet">Tags are made in the inbox: open a ticket and press T.</Empty>
      )}
    </Page>
  );
}
