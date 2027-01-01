import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Ticket from "@/components/portal/Ticket";
import { canSend } from "@/lib/mail/send";
import { portalDesk, type PortalDesk } from "@/lib/portal/desk";
import { customerView } from "@/lib/portal/ticket";
import { ticketOfKey } from "@/lib/portal/ticket-key";
import { actingFor } from "@/lib/workspace-in-hand";

// The address is the key: it must not go along to other sites, and no search engine may keep it.
export const metadata: Metadata = { title: "Your ticket", referrer: "no-referrer", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function TicketPage({ params, searchParams }: { params: Promise<{ desk: string; key: string }>; searchParams: Promise<{ sent?: string }> }) {
  const { desk: slug, key } = await params;
  const desk = (await portalDesk(slug)) as PortalDesk;
  const ticketId = ticketOfKey(desk, decodeURIComponent(key));
  const ticket = ticketId && (await actingFor(desk.workspaceId, () => customerView(desk, ticketId)));
  if (!ticket) notFound();
  return <Ticket desk={desk.slug} company={desk.name} ticketKey={decodeURIComponent(key)} first={ticket} justSent={"sent" in (await searchParams)} mails={await canSend(desk.workspaceId)} />;
}
