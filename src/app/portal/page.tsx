import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { portalDesk, slugOfDesk } from "@/lib/portal/desk";

export const dynamic = "force-dynamic";

/** Without a short name: the only desk there is, or the one of the teammate who looks. Never just any. */
export default async function PortalPage() {
  const session = await getSession();
  const slug = session ? await slugOfDesk(session.workspaceId) : (await portalDesk())?.slug;
  if (!slug) notFound();
  redirect(`/portal/${slug}`);
}
