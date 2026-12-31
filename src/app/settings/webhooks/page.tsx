import type { Metadata } from "next";
import Page, { Empty } from "@/components/Page";
import Webhooks from "@/components/settings/Webhooks";
import { mayAdminister, visitorOfPage } from "@/lib/desk/page";

export const metadata: Metadata = { title: "Webhooks" };
export const dynamic = "force-dynamic";

export default async function WebhooksPage() {
  const admin = mayAdminister((await visitorOfPage()).user);
  return <Page title="Webhooks" back={{ href: "/settings", name: "Settings" }}>{admin ? <Webhooks /> : <Empty title="Only admins change webhooks" />}</Page>;
}
