"use client";

import * as React from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  formatMonthLabel,
  getCurrentMonthKey,
  parseMonthKey,
  shiftMonthKey,
} from "@/lib/attendance-report";

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface MonthPickerProps {
  value: string; // YYYY-MM
  onChange: (monthKey: string) => void;
  maxMonth?: string; // YYYY-MM
  disabledNext?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function MonthPicker({
  value,
  onChange,
  maxMonth,
  disabledNext,
  ariaLabel = "Select month",
  className,
}: MonthPickerProps) {
  const [open, setOpen] = React.useState(false);
  const currentMonth = React.useMemo(() => getCurrentMonthKey(), []);
  const effectiveMax = maxMonth ?? currentMonth;
  const maxParsed = React.useMemo(
    () => parseMonthKey(effectiveMax),
    [effectiveMax]
  );

  const valueParsed = React.useMemo(() => parseMonthKey(value), [value]);
  const [viewYear, setViewYear] = React.useState(valueParsed.year);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setViewYear(valueParsed.year);
    }
    setOpen(nextOpen);
  };

  const canGoNextMonth = disabledNext !== undefined ? !disabledNext : value < effectiveMax;
  const canGoNextYear = viewYear < maxParsed.year;

  const handleSelectMonth = (monthIndex: number) => {
    const key = `${viewYear}-${String(monthIndex + 1).padStart(2, "0")}`;
    if (key > effectiveMax) return;
    onChange(key);
    setOpen(false);
  };

  const handleJumpCurrent = () => {
    onChange(currentMonth);
    setOpen(false);
  };

  return (
    <div
      className={cn(
        "inline-flex items-center h-9 rounded-md border border-border bg-card select-none overflow-hidden",
        className
      )}
    >
      <button
        type="button"
        onClick={() => onChange(shiftMonthKey(value, -1))}
        aria-label="Previous month"
        className="h-full w-9 inline-flex items-center justify-center border-r border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronLeft className="size-4" />
      </button>

      <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <PopoverPrimitive.Trigger
          aria-label={ariaLabel}
          className="h-full px-3 min-w-[162px] inline-flex items-center justify-between gap-2.5 text-xs font-mono font-medium text-foreground hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset aria-expanded:bg-muted/70"
        >
          <span className="truncate tabular-nums">
            {formatMonthLabel(value)}
          </span>
          <Calendar className="size-3.5 text-muted-foreground shrink-0" />
        </PopoverPrimitive.Trigger>

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Positioner
            side="bottom"
            align="center"
            sideOffset={6}
            collisionPadding={8}
            className="isolate z-50 outline-none"
          >
            <PopoverPrimitive.Popup
              data-slot="month-picker-popover"
              className="w-[268px] rounded-lg border border-border bg-popover text-popover-foreground shadow-lg outline-none overflow-hidden origin-(--transform-origin) duration-120 data-[side=bottom]:slide-in-from-top-1.5 data-[side=top]:slide-in-from-bottom-1.5 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
            >
              {/* Year header */}
              <div className="flex items-center justify-between px-2 py-2 border-b border-border bg-muted/40">
                <button
                  type="button"
                  onClick={() => setViewYear((y) => y - 1)}
                  aria-label="Previous year"
                  className="size-7 inline-flex items-center justify-center border border-transparent hover:border-border hover:bg-background text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <span className="font-mono text-xs font-semibold tabular-nums tracking-wide text-foreground">
                  {viewYear}
                </span>
                <button
                  type="button"
                  disabled={!canGoNextYear}
                  onClick={() => setViewYear((y) => y + 1)}
                  aria-label="Next year"
                  className="size-7 inline-flex items-center justify-center border border-transparent hover:border-border hover:bg-background text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>

              {/* 4x3 Month grid */}
              <div
                role="grid"
                aria-label={`Months in ${viewYear}`}
                className="grid grid-cols-3 gap-1.5 p-2.5"
              >
                {SHORT_MONTHS.map((label, monthIndex) => {
                  const key = `${viewYear}-${String(monthIndex + 1).padStart(2, "0")}`;
                  const isSelected = key === value;
                  const isTodayMonth = key === currentMonth;
                  const isFuture = key > effectiveMax;

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={isFuture}
                      aria-pressed={isSelected}
                      aria-label={`${formatMonthLabel(key)}${isTodayMonth ? " (current month)" : ""}`}
                      onClick={() => handleSelectMonth(monthIndex)}
                      className={cn(
                        "h-9 rounded-md text-xs font-mono transition-colors border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                        isSelected
                          ? "bg-primary text-primary-foreground border-primary font-semibold"
                          : isTodayMonth
                            ? "bg-primary/10 text-primary border-primary/50 hover:bg-primary/20 font-medium"
                            : "bg-background text-foreground border-border/70 hover:bg-accent hover:text-accent-foreground hover:border-border",
                        isFuture &&
                          "opacity-35 pointer-events-none bg-muted/30 text-muted-foreground border-border/40"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {/* Footer quick actions */}
              <div className="flex items-center justify-between px-2.5 py-2 border-t border-border bg-muted/25">
                <button
                  type="button"
                  onClick={handleJumpCurrent}
                  className="text-[11px] font-mono font-medium text-primary hover:underline underline-offset-2 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  This month
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-[11px] font-mono text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  Close
                </button>
              </div>
            </PopoverPrimitive.Popup>
          </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>

      <button
        type="button"
        disabled={!canGoNextMonth}
        onClick={() => onChange(shiftMonthKey(value, 1))}
        aria-label="Next month"
        className="h-full w-9 inline-flex items-center justify-center border-l border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-35 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}
