import type { Metadata } from "next";
import Link from "next/link";
import AuthFrame, { NoAccounts, WithGoogle } from "@/components/auth/AuthFrame";
import { refusal } from "@/components/auth/refusals";
import SignUp from "@/components/auth/SignUp";
import { invitedBy } from "@/lib/auth/invite";

export const metadata: Metadata = { title: "Create an account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ invite?: string; error?: string }> }) {
  const { invite, error } = await searchParams;
  if (!process.env.DATABASE_URL) return <NoAccounts />;
  const foot = <>Have one already? <Link href="/sign-in" className="link text-ink">Sign in</Link></>;
  if (invite) {
    const invited = await invitedBy(invite);
    return invited ? (
      <AuthFrame title={`Join ${invited.workspace}`} foot={foot}><SignUp invite={{ token: invite, name: invited.name, email: invited.email }} said="" /></AuthFrame>
    ) : (
      <AuthFrame title="This invitation does not open any more" foot={foot}><p className="mt-2 text-dim">It is older than two weeks or was used already. Ask for a new one.</p></AuthFrame>
    );
  }
  return (
    <AuthFrame title="Create a desk" foot={foot}>
      {process.env.GOOGLE_CLIENT_ID && <WithGoogle />}
      <SignUp said={refusal(error)} />
    </AuthFrame>
  );
}
