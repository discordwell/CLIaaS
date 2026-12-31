import type { Metadata } from "next";
import Ticket from "@/components/portal/Ticket";
import { linkWorks } from "@/components/portal/way";

export const metadata: Metadata = { title: "Your ticket" };
export const dynamic = "force-dynamic";

export default async function PortalTicketPage({ params }: { params: Promise<{ id: string }> }) {
  return <Ticket id={decodeURIComponent((await params).id)} mails={linkWorks()} />;
}
