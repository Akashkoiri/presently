import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type KpiTone = "default" | "success" | "warning" | "danger";

const VALUE_TONE_CLASS: Record<KpiTone, string> = {
  default: "text-foreground",
  success: "text-emerald-700 dark:text-emerald-400",
  warning: "text-amber-700 dark:text-amber-400",
  danger: "text-red-700 dark:text-red-400",
};

interface KpiGridProps {
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
}

export function KpiGrid({ children, ariaLabel, className }: KpiGridProps) {
  return (
    <section
      aria-label={ariaLabel}
      className={cn("grid grid-cols-2 lg:grid-cols-4 gap-3", className)}
    >
      {children}
    </section>
  );
}

interface KpiCardProps {
  label: string;
  value?: ReactNode;
  subtitle?: ReactNode;
  tone?: KpiTone;
  leading?: ReactNode;
  loading?: boolean;
  error?: boolean;
  errorLabel?: string;
  onRetry?: () => void;
  onClick?: () => void;
  active?: boolean;
  className?: string;
}

export function KpiCard({
  label,
  value,
  tone = "default",
  leading,
  loading = false,
  error = false,
  errorLabel = "Retry",
  onRetry,
  onClick,
  active = false,
  className,
}: KpiCardProps) {
  const cardClassName = cn(
    "rounded-xl border border-border/75 bg-card px-4 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-2 min-w-0 text-left",
    onClick &&
      "transition-colors hover:border-border hover:bg-accent/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
    active && "border-primary/60 bg-accent/40 ring-1 ring-primary/25",
    className
  );

  const content = (
    <>
      <span className="text-[12px] sm:text-[13px] font-medium text-muted-foreground leading-none truncate">
        {label}
      </span>

      {loading ? (
        <span className="flex flex-col gap-2 pt-0.5" aria-busy="true">
          <Skeleton className="h-6 sm:h-7 w-20 rounded-md" />
        </span>
      ) : error ? (
        <span className="flex items-center min-h-[28px]">
          {onRetry ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={onRetry}
              className="text-red-700 dark:text-red-400 px-0 h-auto"
            >
              <RefreshCw className="size-3" />
              {errorLabel}
            </Button>
          ) : (
            <span className="text-xs text-muted-foreground">Unavailable</span>
          )}
        </span>
      ) : (
        <span className="flex flex-col gap-1 min-w-0">
          <span
            className={cn(
              "flex items-center gap-2 text-[21px] sm:text-2xl font-semibold tracking-tight leading-tight tabular-nums min-w-0",
              VALUE_TONE_CLASS[tone]
            )}
          >
            {leading}
            <span className="truncate">{value}</span>
          </span>
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        aria-pressed={active}
        onClick={onClick}
        className={cardClassName}
      >
        {content}
      </button>
    );
  }

  return <div className={cardClassName}>{content}</div>;
}
