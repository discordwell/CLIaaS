import { notFound, redirect } from "next/navigation";
import { portalDesk } from "@/lib/portal/desk";

export const dynamic = "force-dynamic";

/** An address from before each desk had its own. It still holds where there is only one. */
export default async function OldAddress({ params }: { params: Promise<{ rest?: string[] }> }) {
  const desk = await portalDesk();
  if (!desk) notFound();
  const [first] = (await params).rest ?? [];
  redirect(`/portal/${desk.slug}/${first === "new" ? "write" : "tickets"}`);
}
