import Link from "next/link";

const LINK = "text-zinc-600 hover:text-zinc-950";

/** Above the pages that anybody can read. Without `accounts` there is no database, and the desk is this machine's own. */
export default function PublicNav({ accounts = true }: { accounts?: boolean }) {
  return (
    <nav className="sticky top-0 z-50 border-b border-zinc-950 bg-white text-zinc-950">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-5 px-5 sm:gap-7 sm:px-10">
        <Link href="/" className="mr-auto text-lg font-bold tracking-tight">CLIaaS</Link>
        <Link href="/#pricing" className={`${LINK} hidden sm:block`}>Pricing</Link>
        <Link href="/docs" className={`${LINK} hidden sm:block`}>Docs</Link>
        {accounts ? (
          <>
            <Link href="/sign-in" className={LINK}>Sign in</Link>
            <Link href="/sign-up" className="border border-zinc-950 px-4 py-1.5 font-medium hover:bg-zinc-100">Sign up</Link>
          </>
        ) : <Link href="/tickets" className="border border-zinc-950 px-4 py-1.5 font-medium hover:bg-zinc-100">Open the desk</Link>}
      </div>
    </nav>
  );
}
