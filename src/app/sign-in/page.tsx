import type { Metadata } from "next";
import Link from "next/link";
import AuthFrame, { NoAccounts, WithGoogle } from "@/components/auth/AuthFrame";
import { refusal } from "@/components/auth/refusals";
import SignIn from "@/components/auth/SignIn";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next = "", error } = await searchParams;
  if (!process.env.DATABASE_URL) return <NoAccounts />;
  // Only an address of our own: nobody is sent elsewhere by a link to this page.
  const own = /^\/(?![/\\])/.test(next) ? next : "/tickets";
  return (
    <AuthFrame title="Sign in" foot={<>No account yet? <Link href="/sign-up" className="link text-ink">Create one</Link></>}>
      {process.env.GOOGLE_CLIENT_ID && <WithGoogle />}
      <SignIn next={own} said={refusal(error)} />
    </AuthFrame>
  );
}
