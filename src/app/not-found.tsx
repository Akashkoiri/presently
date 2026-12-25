import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="w-full max-w-sm border border-border bg-card p-6 flex flex-col items-center gap-3">
        <div className="size-10 border border-border bg-muted text-muted-foreground flex items-center justify-center">
          <Compass className="size-5" />
        </div>
        <p className="text-[10px] font-mono uppercase tracking-[0.1em] text-muted-foreground">
          404 · Not Found
        </p>
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          Page not found
        </h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          The page you are looking for does not exist or may have been moved.
        </p>
        <Link
          href="/"
          className="mt-2 inline-flex h-8 w-full items-center justify-center bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/85"
        >
          Return to dashboard
        </Link>
      </div>
    </div>
  );
}
