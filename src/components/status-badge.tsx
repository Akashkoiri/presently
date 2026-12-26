import { CheckCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { VerificationStatus } from "@/lib/types";

export function VerificationBadge({
  status,
  className,
}: {
  status: VerificationStatus;
  className?: string;
}) {
  const styles: Record<VerificationStatus, string> = {
    verified:
      "bg-emerald-50 text-emerald-800 border-emerald-200/90 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
    rejected:
      "bg-red-50 text-red-800 border-red-200/90 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60",
    low_accuracy:
      "bg-amber-50 text-amber-800 border-amber-200/90 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
  };

  const dots: Record<VerificationStatus, string> = {
    verified: "bg-emerald-600 dark:bg-emerald-400",
    rejected: "bg-red-600 dark:bg-red-400",
    low_accuracy: "bg-amber-600 dark:bg-amber-400",
  };

  const labels: Record<VerificationStatus, string> = {
    verified: "Verified",
    rejected: "Out of zone",
    low_accuracy: "Low accuracy",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border whitespace-nowrap",
        styles[status],
        className
      )}
    >
      {status === "verified" ? (
        <CheckCheck className="size-3 shrink-0" strokeWidth={2.25} aria-hidden />
      ) : (
        <span className={cn("size-1.5 rounded-full shrink-0", dots[status])} aria-hidden />
      )}
      {labels[status]}
    </span>
  );
}

export function MemberStatusBadge({
  status,
}: {
  status: "in_office" | "clocked_out" | "flagged" | "pending";
}) {
  const config = {
    in_office: {
      label: "In office",
      cls: "bg-emerald-50 text-emerald-800 border-emerald-200/90 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60",
      dot: "bg-emerald-600 dark:bg-emerald-400",
    },
    clocked_out: {
      label: "Checked out",
      cls: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800/70 dark:text-zinc-300 dark:border-zinc-700",
      dot: "bg-zinc-500 dark:bg-zinc-400",
    },
    flagged: {
      label: "Flagged",
      cls: "bg-red-50 text-red-800 border-red-200/90 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800/60",
      dot: "bg-red-600 dark:bg-red-400",
    },
    pending: {
      label: "Pending",
      cls: "bg-amber-50 text-amber-800 border-amber-200/90 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
      dot: "bg-amber-600 dark:bg-amber-400",
    },
  }[status];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium border whitespace-nowrap",
        config.cls
      )}
    >
      <span className={cn("size-1.5 rounded-full shrink-0", config.dot)} aria-hidden />
      {config.label}
    </span>
  );
}
