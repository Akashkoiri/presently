"use client";

import { useEffect } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error("[app-error]", error);
  }, [error]);

  const message =
    process.env.NODE_ENV !== "production" &&
    error instanceof Error &&
    error.message
      ? error.message
      : "An unexpected error occurred while loading this page.";

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="w-full max-w-sm border border-border bg-card p-6 flex flex-col items-center gap-3">
        <div className="size-10 border border-destructive/30 bg-destructive/10 text-destructive flex items-center justify-center">
          <AlertTriangle className="size-5" />
        </div>
        <p className="text-[10px] font-mono uppercase tracking-[0.1em] text-muted-foreground">
          Runtime Error
        </p>
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          Something went wrong
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">{message}</p>
        <div className="mt-2 flex w-full items-center gap-2">
          <Button type="button" onClick={() => retry()} className="flex-1 gap-1.5">
            <RotateCcw className="size-3.5" />
            Try again
          </Button>
          <Link
            href="/"
            className="inline-flex h-8 flex-1 items-center justify-center border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
