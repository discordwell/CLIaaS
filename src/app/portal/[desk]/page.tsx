import Articles from "@/components/portal/Articles";
import Write from "@/components/portal/Write";
import { publicArticles } from "@/lib/portal/articles";
import { portalDesk, type PortalDesk } from "@/lib/portal/desk";
import { actingFor } from "@/lib/workspace-in-hand";

export const dynamic = "force-dynamic";

export default async function PortalHome({ params }: { params: Promise<{ desk: string }> }) {
  // The layout has looked whether there is such a desk.
  const desk = (await portalDesk((await params).desk)) as PortalDesk;
  const articles = await actingFor(desk.workspaceId, () => publicArticles(desk.workspaceId));
  if (!articles.length) return <Write desk={desk.slug} title="How can we help?" />;
  return <Articles desk={desk.slug} first={articles.map(({ id, title, body, categoryPath }) => ({ id, title, body: body.slice(0, 400), categoryPath }))} />;
}
