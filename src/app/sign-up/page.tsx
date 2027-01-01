import type { Metadata } from "next";
import Link from "next/link";
import AuthFrame, { NoAccounts, WithGoogle } from "@/components/auth/AuthFrame";
import { refusal } from "@/components/auth/refusals";
import SignUp from "@/components/auth/SignUp";

export const metadata: Metadata = { title: "Create an account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  if (!process.env.DATABASE_URL) return <NoAccounts />;
  return (
    <AuthFrame title="Create a desk" foot={<>Have one already? <Link href="/sign-in" className="link text-ink">Sign in</Link></>}>
      {process.env.GOOGLE_CLIENT_ID && <WithGoogle />}
      <SignUp said={refusal(error)} />
    </AuthFrame>
  );
}
