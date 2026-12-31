import type { Metadata } from "next";
import SignIn from "@/components/portal/SignIn";
import Tickets from "@/components/portal/Tickets";
import { linkWorks, signedIn } from "@/components/portal/way";

export const metadata: Metadata = { title: "Your tickets" };
export const dynamic = "force-dynamic";

export default async function PortalPage() {
  return (await signedIn()) ? <Tickets mails={linkWorks()} /> : <SignIn mails={linkWorks()} />;
}
