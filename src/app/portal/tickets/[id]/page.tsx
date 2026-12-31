import type { Metadata } from "next";
import SignIn from "@/components/portal/SignIn";
import Ticket from "@/components/portal/Ticket";
import { linkWorks, signedIn } from "@/components/portal/way";

export const metadata: Metadata = { title: "Your ticket" };
export const dynamic = "force-dynamic";

export default async function PortalTicketPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await signedIn())) return <SignIn mails={linkWorks()} />;
  return <Ticket id={decodeURIComponent((await params).id)} mails={linkWorks()} />;
}
