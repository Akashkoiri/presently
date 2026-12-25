"use client";

import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-background text-foreground">
      <div className="max-w-sm w-full border border-border bg-card p-6 flex flex-col gap-4">
        <div className="size-10 bg-muted border border-border flex items-center justify-center">
          <WifiOff className="size-5 text-muted-foreground" />
        </div>
        <div>
          <h1 className="text-lg font-semibold tracking-tight">You&apos;re offline</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Presently requires a connection to validate attendance against the
            server. Check your signal and try again.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="inline-flex h-9 items-center justify-center bg-foreground text-background px-4 text-sm font-medium hover:opacity-90 transition-opacity cursor-pointer"
        >
          Retry connection
        </button>
      </div>
    </div>
  );
}
