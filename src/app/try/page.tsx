import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import PublicNav from "@/components/PublicNav";
import TryButton from "@/components/sample/TryButton";
import { homeOf, visitorId } from "@/lib/desk/visit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Try it",
  description: "A helpdesk with tickets, articles and drafts of an agent. No account.",
};

/** Somebody typed the address or followed a link. A desk is only made by the button. */
export default async function TryPage() {
  if (await visitorId()) redirect("/tickets");
  const home = await homeOf();
  return (
    <div className="min-h-screen bg-white text-zinc-950">
      <PublicNav accounts={!!process.env.DATABASE_URL} />
      <main className="mx-auto w-full max-w-2xl px-6 py-16 sm:py-24">
        <h1 className="text-4xl font-bold leading-tight tracking-tight">A sample desk of your own</h1>
        <p className="mt-4 text-lg leading-relaxed text-zinc-600">
          Tickets of an invented company, and an agent that has already answered some. Approve, change or reject what it wrote. No account, nothing is sent, gone after two days.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <TryButton />
          {home === "account" && <Link href="/tickets" className="underline underline-offset-4">Back to my tickets</Link>}
        </div>
      </main>
    </div>
  );
}
