"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global-error]", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full border border-border bg-card p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold tracking-tight">
            Unexpected application error
          </h1>
          <p className="text-sm text-muted-foreground">
            Something went wrong while rendering this page. Please try again.
          </p>
          {error.digest && (
            <p className="text-[11px] font-mono text-muted-foreground">
              Error ID: {error.digest}
            </p>
          )}
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="inline-flex h-9 items-center justify-center bg-foreground text-background px-4 text-sm font-medium hover:opacity-90 transition-opacity"
            >
              Try again
            </button>
            <Link
              href="/"
              className="inline-flex h-9 items-center justify-center border border-border px-4 text-sm font-medium hover:bg-muted transition-colors"
            >
              Go home
            </Link>
          </div>
        </div>
      </body>
    </html>
  );
}
