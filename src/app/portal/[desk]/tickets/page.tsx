import type { Metadata } from "next";
import { cookies } from "next/headers";
import Mine from "@/components/portal/Mine";
import { canSend } from "@/lib/mail/send";
import { PORTAL_COOKIE_NAME, verify } from "@/lib/portal/cookie";
import { portalDesk, type PortalDesk } from "@/lib/portal/desk";

export const metadata: Metadata = { title: "Your tickets" };
export const dynamic = "force-dynamic";

export default async function YourTicketsPage({ params }: { params: Promise<{ desk: string }> }) {
  const desk = (await portalDesk((await params).desk)) as PortalDesk;
  const cookie = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  return <Mine desk={desk.slug} signedIn={!!cookie && !!verify(cookie)} mails={await canSend(desk.workspaceId)} />;
}
