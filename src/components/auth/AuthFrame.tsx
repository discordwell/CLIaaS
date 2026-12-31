import Link from "next/link";

/** The way in: one narrow column, nothing else. */
export default function AuthFrame({ title, children, foot }: { title: string; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <main className="mx-auto min-h-dvh w-full max-w-[400px] px-5 pb-16 pt-[max(48px,14vh)] text-[14px]">
      <Link href="/" className="text-[15px] font-bold tracking-[-0.02em] text-ink">CLIaaS</Link>
      <h1 className="mt-6 text-[22px] font-semibold leading-7 tracking-[-0.015em] text-ink">{title}</h1>
      {children}
      {foot && <p className="mt-6 text-dim">{foot}</p>}
    </main>
  );
}

export function NoAccounts() {
  return (
    <AuthFrame title="This desk needs no account">
      <p className="mt-2 text-dim">It is kept in files on one machine. Accounts come with a database (DATABASE_URL).</p>
      <Link href="/tickets" className="btn btn-main mt-5">Open the inbox</Link>
    </AuthFrame>
  );
}

export function WithGoogle() {
  return (
    <>
      <a href="/api/auth/google/login" className="btn mt-6 w-full">
        <svg className="size-4" viewBox="0 0 24 24" aria-hidden>
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
          <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
          <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05" />
          <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
        </svg>
        Continue with Google
      </a>
      <p className="mt-4 text-center text-[13px] text-dim">or</p>
    </>
  );
}
