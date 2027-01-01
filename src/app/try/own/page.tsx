import type { Metadata } from "next";
import Link from "next/link";
import PublicNav from "@/components/PublicNav";
import { homeOf, visitorId } from "@/lib/desk/visit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your own desk" };

const main = "inline-block bg-zinc-950 px-6 py-3 text-lg font-medium text-white hover:bg-zinc-700";
const link = "underline underline-offset-4";

/** From the sample desk to one's own. Only a button that says so leaves the sample desk. */
export default async function OwnPage() {
  const [home, sample] = await Promise.all([homeOf(), visitorId()]);
  const go = (to: string, name: string, className: string) => (sample
    ? <form method="post" action="/try/leave" className="contents"><input type="hidden" name="to" value={to} /><button type="submit" className={className}>{name}</button></form>
    : <Link href={to} className={className}>{name}</Link>);
  return (
    <div className="min-h-screen bg-white text-zinc-950">
      <PublicNav accounts={!!process.env.DATABASE_URL} />
      <main className="mx-auto w-full max-w-2xl px-6 py-12 sm:py-20">
        <h1 className="text-4xl font-bold leading-tight tracking-tight">Your own desk</h1>
        {home === null && (
          <>
            <p className="mt-4 text-lg leading-relaxed text-zinc-600">An account gives you an empty desk. Then you connect your mailbox, or bring the tickets you have.</p>
            <div className="mt-8 flex flex-wrap items-center gap-6">
              <Link href="/sign-up" className={main}>Sign up</Link>
              <Link href="/sign-in" className={link}>Sign in</Link>
            </div>
          </>
        )}
        {home === "account" && (
          <div className="mt-8 flex flex-wrap items-center gap-6">{go("/tickets", "Back to my tickets", main)}{go("/settings/email", "Connect your mailbox", link)}{go("/import", "Import tickets", link)}</div>
        )}
        {home === "files" && (
          <>
            <p className="mt-4 text-lg leading-relaxed text-zinc-600">There are no accounts here: this installation keeps one desk in files, and everybody who can open this page works at it.</p>
            <div className="mt-8 flex flex-wrap items-center gap-6">{go("/tickets", "Open this desk", main)}{go("/settings/email", "Connect your mailbox", link)}{go("/import", "Import tickets", link)}</div>
          </>
        )}
        <dl className="mt-14 border-t border-zinc-950">
          <Way name="On your own machine" href="/docs#install">Free, with plain files or your Postgres.</Way>
          <Way name="With Claude Code" href="/docs#agents">It works through the queue, you approve.</Way>
        </dl>
        {sample && <p className="mt-10"><Link href="/tickets" className={link}>Back to the sample desk</Link> <span className="ml-2 text-zinc-600">It stays as you left it for two days.</span></p>}
      </main>
    </div>
  );
}

function Way({ name, href, children }: { name: string; href: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-zinc-300 py-4">
      <dt className="w-52 font-medium"><Link href={href} className={link}>{name}</Link></dt>
      <dd className="text-zinc-600">{children}</dd>
    </div>
  );
}
