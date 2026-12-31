import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { PORTAL_COOKIE_NAME, verify } from "@/lib/portal/cookie";

export const metadata: Metadata = { title: { default: "Help", template: "%s | Help" } };

export default async function PortalLayout({ children }: { children: React.ReactNode }) {
  const cookie = (await cookies()).get(PORTAL_COOKIE_NAME)?.value;
  const email = cookie ? verify(cookie) : null;
  return (
    <div className="min-h-dvh">
      <header className="border-b border-hair">
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center gap-x-6 gap-y-1 px-5 py-3 text-[14px]">
          <Link href="/portal/kb" className="mr-auto font-bold text-ink">Help</Link>
          <Link href="/portal/kb" className="text-dim hover:text-ink">Articles</Link>
          <Link href="/portal" className="text-dim hover:text-ink">Your tickets</Link>
          {email && (
            <form action="/api/portal/auth/signout" method="POST"><button className="text-dim hover:text-ink" title={email}>Sign out</button></form>
          )}
        </div>
      </header>
      <main className="page !mx-auto !max-w-[760px] !px-5">{children}</main>
    </div>
  );
}
