import type { Metadata } from "next";
import NewTicket from "@/components/portal/NewTicket";
import SignIn from "@/components/portal/SignIn";
import { linkWorks, signedIn } from "@/components/portal/way";

export const metadata: Metadata = { title: "Write to us" };
export const dynamic = "force-dynamic";

/** Who writes here must be known first: otherwise the ticket would be refused after it was written. */
export default async function PortalNewTicketPage() {
  return (await signedIn()) ? <NewTicket /> : <SignIn mails={linkWorks()} />;
}
