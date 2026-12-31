"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "./globals.css";

/** When not even the frame around the pages could be drawn. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { Sentry.captureException(error); }, [error]);
  return (
    <html lang="en">
      <body>
        <div className="page" role="alert">
          <h1>CLIaaS could not start this page</h1>
          <p className="mt-1.5 text-dim">Try again. If it breaks once more, look into the log of the program{error.digest ? ` for ${error.digest}` : ""}.</p>
          <button className="btn btn-main mt-4" onClick={reset}>Try again</button>
        </div>
      </body>
    </html>
  );
}
