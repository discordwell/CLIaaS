import type { Metadata } from "next";
import Tickets from "@/components/portal/Tickets";
import { linkWorks } from "@/components/portal/way";

export const metadata: Metadata = { title: "Your tickets" };
export const dynamic = "force-dynamic";

export default function PortalPage() {
  return <Tickets mails={linkWorks()} />;
}
