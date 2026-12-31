import type { Metadata } from "next";
import { cookies } from "next/headers";
import NewTicket from "@/components/portal/NewTicket";
import SignIn from "@/components/portal/SignIn";
import { linkWorks } from "@/components/portal/way";
import { PORTAL_COOKIE_NAME, verify } from "@/lib/portal/cookie";

export const metadata: Metadata = { title: "Write to us" };
export const dynamic = "force-dynamic";

/** Who writes here must be known first: otherwise the ticket would be refused after it was written. */
export default async function PortalNewTicketPage() {
  const cookie = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  return cookie && verify(cookie) ? <NewTicket /> : <SignIn mails={linkWorks()} />;
}
