import type { Metadata } from "next";
import Link from "next/link";
import { homeOf } from "@/lib/desk/visit";

export const metadata: Metadata = { title: "Not in the sample desk" };
export const dynamic = "force-dynamic";

const MAIN = "bg-zinc-950 px-5 py-2.5 font-medium text-white hover:bg-zinc-700";
const LINK = "underline decoration-zinc-400 underline-offset-4 hover:decoration-zinc-950";

/** The sample desk has an inbox, customers, articles and reports. Who asks for more hears so, and how to get it. */
export default async function NotHere() {
  const home = await homeOf();
  return (
    <main className="mx-auto w-full max-w-2xl px-6 py-16 text-zinc-950 sm:py-24">
      <h1 className="text-3xl font-bold leading-tight tracking-tight">This page is not in the sample desk</h1>
      <p className="mt-3 text-lg text-zinc-600">{home ? "It is on your own desk." : "Settings, a team, rules and the customer portal come with a desk of your own."}</p>
      <div className="mt-8 flex flex-wrap items-center gap-6">
        <form method="post" action="/try/leave">
          {!home && <input type="hidden" name="to" value="/sign-up" />}
          <button type="submit" className={MAIN}>{home ? "Go to my desk" : "Create a desk"}</button>
        </form>
        <Link href="/tickets" className={LINK}>Back to the sample desk</Link>
      </div>
    </main>
  );
}
