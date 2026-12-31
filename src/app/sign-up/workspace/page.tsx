import type { Metadata } from "next";
import Link from "next/link";
import AuthFrame from "@/components/auth/AuthFrame";
import NameWorkspace from "@/components/auth/NameWorkspace";

export const metadata: Metadata = { title: "Name your desk" };

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return token ? <AuthFrame title="Name your desk"><NameWorkspace token={token} /></AuthFrame> : (
    <AuthFrame title="Start again"><p className="mt-2 text-dim">This page comes after signing in with Google.</p><Link className="btn btn-main mt-5" href="/sign-up">Create an account</Link></AuthFrame>
  );
}
