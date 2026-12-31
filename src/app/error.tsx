"use client";

import Link from "next/link";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error); }, [error]);
  return (
    <div className="page" role="alert">
      <h1>This page broke</h1>
      <p className="mt-1.5 max-w-[52ch] text-dim">Your tickets are safe: a page only shows them. Try again, and if it breaks once more, look into the log of the program{error.digest ? <> for <span className="mono text-ink">{error.digest}</span></> : ""}.</p>
      <div className="mt-4 flex gap-2">
        <button className="btn btn-main" onClick={reset}>Try again</button>
        <Link className="btn" href="/tickets">Inbox</Link>
      </div>
    </div>
  );
}
