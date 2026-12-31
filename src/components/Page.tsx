import Link from "next/link";

export interface Tab { href: string; name: string }

/** The frame of every page beside the inbox: title, what one can do here, perhaps tabs. */
export default function Page({ title, back, actions, tabs, at, children }: {
  title: React.ReactNode;
  back?: { href: string; name: string };
  actions?: React.ReactNode;
  tabs?: Tab[];
  /** The tab one is on. */
  at?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="page">
      {back && <Link href={back.href} className="link mb-1 inline-block text-[13px] text-dim">{back.name}</Link>}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        {/* On a phone the bar at the top says it already. */}
        <h1 className={`min-w-0 pt-[3px]${back ? "" : " max-sm:sr-only"}`}>{title}</h1>
        {actions && <div className="flex items-center gap-2 max-sm:w-full max-sm:[&>form]:flex-1">{actions}</div>}
      </div>
      {tabs && (
        <nav className="tabs" aria-label="Parts">
          {tabs.map((t) => <Link key={t.href} href={t.href} aria-current={t.href === at ? "page" : undefined}>{t.name}</Link>)}
        </nav>
      )}
      {children}
    </div>
  );
}

/** Where a list would be. Says what is missing and offers the way to it. */
export function Empty({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mt-10 max-w-[52ch]">
      <h2 className="!text-[16px]">{title}</h2>
      {children && <p className="mt-1.5 text-dim">{children}</p>}
      {action && <div className="mt-4 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}

export function NeedsAccounts({ what }: { what: string }) {
  return (
    <Empty title={`${what} needs accounts`}>
      This desk is kept in files on one machine, where everybody is the same person. With a database (DATABASE_URL) people sign in and this page works.
    </Empty>
  );
}
