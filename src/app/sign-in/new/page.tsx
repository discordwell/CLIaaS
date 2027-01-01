import type { Metadata } from "next";
import AuthFrame, { NoAccounts } from "@/components/auth/AuthFrame";
import { LinkGone } from "@/components/auth/LinkGone";
import ByLink from "@/components/auth/ByLink";
import { whoseLink } from "@/lib/auth/link";

export const metadata: Metadata = { title: "Choose a password", referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Where an invitation and a new sign-in link lead. Opening the page uses nothing up: a mail program may look at it first. */
export default async function ByLinkPage({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const { link = "" } = await searchParams;
  if (!process.env.DATABASE_URL) return <NoAccounts />;
  const owner = await whoseLink(link);
  if (!owner) return <LinkGone />;
  return (
    <AuthFrame title={owner.invited ? `Join ${owner.workspace}` : "Choose a new password"}>
      <ByLink link={link} invited={owner.invited} name={owner.name} email={owner.email} />
    </AuthFrame>
  );
}
