"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Download,
  Eye,
  Lock,
  RefreshCw,
  UserX,
  X,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberStatusBadge, VerificationBadge } from "@/components/status-badge";
import {
  ApiError,
  fetchTeamMemberDetail,
  queryKeys,
  STALE_TIMES,
} from "@/lib/queries";
import {
  buildCalendarCells,
  computeDailySummaries,
  computeMonthlyBreakdown,
  computePeriodSummary,
  formatDurationMs,
  formatMinutesAsClock,
  formatMonthLabel,
  formatShortMonthLabel,
  getCurrentMonthKey,
  getLocalDateKey,
  getMonthKeyFromDateKey,
  getWorkingDaysInMonth,
  isValidMonthKey,
} from "@/lib/attendance-report";
import { formatCoord, formatDistance } from "@/lib/geo";
import type { AttendanceRecord } from "@/lib/types";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function TeamMemberDetailView({ memberId }: { memberId: string }) {
  const searchParams = useSearchParams();
  const currentMonth = useMemo(() => getCurrentMonthKey(), []);
  const initialParam = searchParams.get("month");

  const [viewMode, setViewMode] = useState<"month" | "all">(
    initialParam === "all" ? "all" : "month"
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(
    isValidMonthKey(initialParam) ? initialParam : currentMonth
  );
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [inspectedRecord, setInspectedRecord] =
    useState<AttendanceRecord | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);

  const detailRes = useQuery({
    queryKey: queryKeys.teamMemberDetail(memberId),
    queryFn: ({ signal }) => fetchTeamMemberDetail(memberId, signal),
    staleTime: STALE_TIMES.team,
  });

  const forbidden =
    detailRes.error instanceof ApiError && detailRes.error.status === 403;
  const notFound =
    detailRes.error instanceof ApiError && detailRes.error.status === 404;

  const member = detailRes.data?.member ?? null;
  const allRecords = useMemo(
    () => detailRes.data?.records ?? [],
    [detailRes.data]
  );

  const isCurrentMonth = selectedMonth === currentMonth;

  const monthlyBreakdown = useMemo(
    () => computeMonthlyBreakdown(allRecords),
    [allRecords]
  );

  const allTimeSummary = useMemo(
    () => computePeriodSummary(allRecords),
    [allRecords]
  );

  const periodRecords = useMemo(() => {
    if (viewMode === "all") return allRecords;
    return allRecords.filter(
      (r) => getMonthKeyFromDateKey(getLocalDateKey(r.timestamp)) === selectedMonth
    );
  }, [allRecords, viewMode, selectedMonth]);

  const dailySummaries = useMemo(
    () => computeDailySummaries(periodRecords),
    [periodRecords]
  );

  const periodSummary = useMemo(
    () => computePeriodSummary(periodRecords),
    [periodRecords]
  );

  const calendarCells = useMemo(
    () => buildCalendarCells(selectedMonth),
    [selectedMonth]
  );

  const workingDaysElapsed = useMemo(
    () => getWorkingDaysInMonth(selectedMonth, true),
    [selectedMonth]
  );

  const workingDaysTotal = useMemo(
    () => getWorkingDaysInMonth(selectedMonth, false),
    [selectedMonth]
  );

  const visibleRecords = useMemo(() => {
    if (viewMode === "month" && selectedDay) {
      return periodRecords.filter(
        (r) => getLocalDateKey(r.timestamp) === selectedDay
      );
    }
    return periodRecords;
  }, [periodRecords, viewMode, selectedDay]);

  const handleSelectMonth = (monthKey: string) => {
    setSelectedMonth(monthKey);
    setViewMode("month");
    setSelectedDay(null);
  };

  const openInspector = (rec: AttendanceRecord) => {
    setInspectedRecord(rec);
    dialogRef.current?.showModal();
  };

  const exportCsv = () => {
    if (!member) return;
    const headers = [
      "ID",
      "Employee",
      "Role",
      "Office",
      "Type",
      "Timestamp",
      "Status",
      "Distance (m)",
      "Radius (m)",
      "Accuracy (m)",
      "Latitude",
      "Longitude",
      "Source",
      "Reason",
    ];
    const escape = (v: string | number | undefined) =>
      `"${String(v ?? "").replaceAll('"', '""')}"`;

    const rows = visibleRecords.map((r) =>
      [
        r.id,
        r.employeeName,
        r.employeeRole,
        r.officeName,
        r.type,
        r.timestamp,
        r.status,
        r.distanceMeters,
        r.radiusMeters,
        r.accuracyMeters,
        r.coords.lat,
        r.coords.lng,
        r.source,
        r.reason ?? "",
      ]
        .map(escape)
        .join(",")
    );

    const periodTag =
      viewMode === "all"
        ? "all-time"
        : selectedDay
          ? selectedDay
          : selectedMonth;
    const safeName = member.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `presently-${safeName}-${periodTag}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (forbidden) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16">
        <div className="border border-border bg-card p-6 flex flex-col items-start gap-3">
          <div className="size-9 border border-border bg-muted/50 flex items-center justify-center text-muted-foreground">
            <Lock className="size-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Project Manager access required
            </h2>
            <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
              Individual team member attendance reports are restricted to Project Managers.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16">
        <div className="border border-border bg-card p-6 flex flex-col items-start gap-3">
          <div className="size-9 border border-border bg-muted/50 flex items-center justify-center text-muted-foreground">
            <UserX className="size-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Team member not found
            </h2>
            <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
              This team member could not be found. They may have been removed.
            </p>
          </div>
          <Link
            href="/team"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline underline-offset-2 mt-1"
          >
            <ArrowLeft className="size-3.5" />
            Back to Team
          </Link>
        </div>
      </div>
    );
  }

  const loading = detailRes.isPending;
  const activeSummary = viewMode === "all" ? allTimeSummary : periodSummary;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      {/* Back navigation */}
      <div>
        <Link
          href="/team"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="size-3.5" />
          Back to Team
        </Link>
      </div>

      {/* Member header & period selector */}
      <div className="border border-border bg-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start sm:items-center gap-4 min-w-0">
          {loading ? (
            <Skeleton className="size-12 shrink-0" />
          ) : (
            <div className="size-12 bg-secondary border border-border text-sm font-mono font-semibold flex items-center justify-center shrink-0 text-foreground">
              {member?.initials}
            </div>
          )}
          <div className="min-w-0">
            {loading ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-6 w-48" />
                <Skeleton className="h-4 w-64" />
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h2 className="text-xl font-semibold tracking-tight text-foreground">
                    {member?.name}
                  </h2>
                  {member && <MemberStatusBadge status={member.currentStatus} />}
                </div>
                <p className="text-xs text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>{member?.role}</span>
                  <span aria-hidden>·</span>
                  <span>{member?.department}</span>
                  <span aria-hidden>·</span>
                  <span className="font-mono">{member?.email}</span>
                </p>
              </>
            )}
          </div>
        </div>

        {/* Period controls: Month switcher + All time toggle + Export */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <MonthPicker
            value={selectedMonth}
            maxMonth={currentMonth}
            disabledNext={isCurrentMonth && viewMode === "month"}
            onChange={handleSelectMonth}
            ariaLabel="Select attendance month"
            className="bg-background"
          />

          <Button
            type="button"
            variant={viewMode === "all" ? "default" : "outline"}
            size="sm"
            onClick={() => {
              setViewMode((prev) => (prev === "all" ? "month" : "all"));
              setSelectedDay(null);
            }}
            className="h-9 px-3"
          >
            <Calendar className="size-3.5" />
            {viewMode === "all" ? "Showing all time" : "All time"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={exportCsv}
            disabled={loading || visibleRecords.length === 0}
            className="h-9 px-3"
          >
            <Download className="size-3.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {detailRes.isError && (
        <div
          role="alert"
          className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          <span>
            {detailRes.error instanceof Error
              ? detailRes.error.message
              : "Could not load member attendance history."}
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            onClick={() => void detailRes.refetch()}
            className="text-red-900 dark:text-red-200 underline underline-offset-2 shrink-0 px-0"
          >
            <RefreshCw className="size-3" /> Retry
          </Button>
        </div>
      )}

      {/* KPI summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 border border-border bg-card divide-y lg:divide-y-0 lg:divide-x divide-border">
        <div className="px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Days present
          </span>
          {loading ? (
            <Skeleton className="h-7 w-20 mt-1" />
          ) : (
            <>
              <span className="text-2xl font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {activeSummary.daysPresent}
              </span>
              <span className="block text-[11px] text-muted-foreground mt-0.5 font-mono">
                {viewMode === "all"
                  ? `across ${monthlyBreakdown.length} ${monthlyBreakdown.length === 1 ? "month" : "months"}`
                  : `${workingDaysElapsed} of ${workingDaysTotal} workdays elapsed`}
              </span>
            </>
          )}
        </div>

        <div className="px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Total hours
          </span>
          {loading ? (
            <Skeleton className="h-7 w-24 mt-1" />
          ) : (
            <>
              <span className="text-2xl font-semibold font-mono tabular-nums text-foreground">
                {formatDurationMs(activeSummary.totalMs)}
              </span>
              <span className="block text-[11px] text-muted-foreground mt-0.5 font-mono">
                {viewMode === "all"
                  ? "all recorded shifts"
                  : formatMonthLabel(selectedMonth)}
              </span>
            </>
          )}
        </div>

        <div className="px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Check events
          </span>
          {loading ? (
            <Skeleton className="h-7 w-16 mt-1" />
          ) : (
            <>
              <span className="text-2xl font-semibold font-mono tabular-nums text-foreground">
                {activeSummary.totalChecks}
              </span>
              <span className="block text-[11px] text-muted-foreground mt-0.5 font-mono">
                {activeSummary.checkIns} in · {activeSummary.checkOuts} out
              </span>
            </>
          )}
        </div>

        <div className="px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Avg. check-in
          </span>
          {loading ? (
            <Skeleton className="h-7 w-20 mt-1" />
          ) : (
            <>
              <span className="text-2xl font-semibold font-mono tabular-nums text-foreground">
                {formatMinutesAsClock(activeSummary.averageCheckInMinutes)}
              </span>
              <span className="block text-[11px] text-muted-foreground mt-0.5 font-mono">
                first verified entry/day
              </span>
            </>
          )}
        </div>
      </div>

      {/* Month Calendar View (when viewing a single month) */}
      {viewMode === "month" && (
        <section
          aria-labelledby="calendar-heading"
          className="border border-border bg-card"
        >
          <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/30">
            <div>
              <h3
                id="calendar-heading"
                className="text-sm font-semibold tracking-tight text-foreground"
              >
                {formatMonthLabel(selectedMonth)}
              </h3>
              <p className="text-xs text-muted-foreground">
                Click any highlighted day to filter the attendance records below.
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 bg-emerald-500/20 border border-emerald-500/60" />
                Present
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="size-2.5 bg-background border border-primary" />
                Today
              </span>
              {selectedDay && (
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={() => setSelectedDay(null)}
                  className="text-primary px-0 h-auto"
                >
                  Clear day filter
                </Button>
              )}
            </div>
          </div>

          <div className="p-3 sm:p-4">
            <div className="grid grid-cols-7 gap-1.5 mb-1.5">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[10px] font-mono uppercase tracking-wider text-muted-foreground py-1"
                >
                  {wd}
                </div>
              ))}
            </div>
            {loading ? (
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: 35 }).map((_, idx) => (
                  <Skeleton key={idx} className="h-14 w-full" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-7 gap-1.5">
                {calendarCells.map((cell) => {
                  const summary = cell.inMonth
                    ? dailySummaries.get(cell.dateKey)
                    : undefined;
                  const isPresent = Boolean(summary);
                  const isSelected = selectedDay === cell.dateKey;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      disabled={!cell.inMonth || !isPresent}
                      onClick={() =>
                        setSelectedDay((prev) =>
                          prev === cell.dateKey ? null : cell.dateKey
                        )
                      }
                      className={[
                        "h-14 sm:h-16 p-1.5 border text-left flex flex-col justify-between transition-colors",
                        !cell.inMonth
                          ? "bg-muted/20 border-border/40 text-muted-foreground/40 cursor-default"
                          : isPresent
                            ? isSelected
                              ? "bg-emerald-600 text-white border-emerald-700"
                              : "bg-emerald-50 border-emerald-300 text-emerald-950 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
                            : cell.isWeekend
                              ? "bg-muted/35 border-border/60 text-muted-foreground cursor-default"
                              : "bg-background border-border text-foreground cursor-default",
                        cell.isToday && !isSelected
                          ? "ring-1 ring-inset ring-primary"
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                    >
                      <span className="font-mono text-[11px] font-medium leading-none">
                        {cell.day}
                      </span>
                      {isPresent && summary && (
                        <span
                          className={[
                            "font-mono text-[10px] leading-tight truncate tabular-nums",
                            isSelected
                              ? "text-emerald-50"
                              : "text-emerald-800 dark:text-emerald-300",
                          ].join(" ")}
                        >
                          {summary.totalMs > 0
                            ? formatDurationMs(summary.totalMs)
                            : `${summary.recordCount} check`}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Monthly breakdown table (in All time mode) */}
      {viewMode === "all" && (
        <section
          aria-labelledby="monthly-breakdown-heading"
          className="border border-border bg-card"
        >
          <div className="px-4 py-3 border-b border-border bg-muted/30">
            <h3
              id="monthly-breakdown-heading"
              className="text-sm font-semibold tracking-tight text-foreground"
            >
              Monthly breakdown
            </h3>
            <p className="text-xs text-muted-foreground">
              Total days present and hours logged for every month in history.
            </p>
          </div>
          <div className="responsive-table-region">
            <table className="responsive-table">
              <thead>
                <tr>
                  <th scope="col">Month</th>
                  <th scope="col">Days present</th>
                  <th scope="col">Total hours</th>
                  <th scope="col">Check events</th>
                  <th scope="col" className="text-right">
                    View
                  </th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  [1, 2, 3].map((row) => (
                    <tr key={row}>
                      <th scope="row">
                        <Skeleton className="h-4 w-28" />
                      </th>
                      <td data-label="Days present">
                        <Skeleton className="h-4 w-16" />
                      </td>
                      <td data-label="Total hours">
                        <Skeleton className="h-4 w-16" />
                      </td>
                      <td data-label="Check events">
                        <Skeleton className="h-4 w-20" />
                      </td>
                      <td data-label="View" className="text-right">
                        <Skeleton className="h-7 w-20 ml-auto" />
                      </td>
                    </tr>
                  ))
                ) : monthlyBreakdown.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="text-center py-8 text-muted-foreground"
                    >
                      No attendance history recorded yet.
                    </td>
                  </tr>
                ) : (
                  monthlyBreakdown.map((row) => (
                    <tr key={row.month}>
                      <th scope="row" className="font-medium text-foreground">
                        {formatShortMonthLabel(row.month)}
                      </th>
                      <td
                        data-label="Days present"
                        className="font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-400 font-medium"
                      >
                        {row.daysPresent} {row.daysPresent === 1 ? "day" : "days"}
                      </td>
                      <td
                        data-label="Total hours"
                        className="font-mono text-xs tabular-nums text-foreground"
                      >
                        {formatDurationMs(row.totalMs)}
                      </td>
                      <td
                        data-label="Check events"
                        className="font-mono text-xs tabular-nums text-muted-foreground"
                      >
                        {row.totalChecks} ({row.checkIns} in / {row.checkOutCount} out)
                      </td>
                      <td data-label="View" className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => handleSelectMonth(row.month)}
                        >
                          Open month
                        </Button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Attendance Records Table */}
      <section
        aria-labelledby="records-heading"
        className="border border-border bg-card"
      >
        <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/30">
          <div>
            <h3
              id="records-heading"
              className="text-sm font-semibold tracking-tight text-foreground"
            >
              Attendance records
            </h3>
            <p className="text-xs text-muted-foreground">
              {viewMode === "all"
                ? `All verified check-ins and check-outs (${visibleRecords.length}).`
                : selectedDay
                  ? `Showing records for ${new Date(`${selectedDay}T00:00:00`).toLocaleDateString(undefined, { dateStyle: "medium" })} (${visibleRecords.length}).`
                  : `Verified check-ins and check-outs for ${formatMonthLabel(selectedMonth)} (${visibleRecords.length}).`}
            </p>
          </div>
          {selectedDay && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => setSelectedDay(null)}
            >
              <X className="size-3" />
              Show full month
            </Button>
          )}
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="records-heading"
          className="responsive-table-region max-h-[60vh]"
          onScroll={(e) => {
            e.currentTarget.dataset.scrolledX =
              e.currentTarget.scrollLeft > 0 ? "true" : "false";
          }}
        >
          <table className="responsive-table">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Event</th>
                <th scope="col">Time</th>
                <th scope="col">Office</th>
                <th scope="col">Distance</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right">
                  Inspect
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4].map((row) => (
                  <tr key={row}>
                    <th scope="row">
                      <Skeleton className="h-4 w-24" />
                    </th>
                    <td data-label="Event">
                      <Skeleton className="h-5 w-16" />
                    </td>
                    <td data-label="Time">
                      <Skeleton className="h-4 w-14" />
                    </td>
                    <td data-label="Office">
                      <Skeleton className="h-4 w-28" />
                    </td>
                    <td data-label="Distance">
                      <Skeleton className="h-4 w-16" />
                    </td>
                    <td data-label="Accuracy">
                      <Skeleton className="h-4 w-12" />
                    </td>
                    <td data-label="Status">
                      <Skeleton className="h-5 w-16" />
                    </td>
                    <td data-label="Inspect" className="text-right">
                      <Skeleton className="h-7 w-7 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : visibleRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="text-center py-10 text-muted-foreground"
                  >
                    {viewMode === "all"
                      ? "No verified attendance records found for this member."
                      : `No attendance records found for ${formatMonthLabel(selectedMonth)}.`}
                  </td>
                </tr>
              ) : (
                visibleRecords.map((rec) => {
                  const dt = new Date(rec.timestamp);
                  return (
                    <tr key={rec.id}>
                      <th
                        scope="row"
                        className="font-mono text-xs tabular-nums text-foreground whitespace-nowrap"
                      >
                        {dt.toLocaleDateString(undefined, {
                          weekday: "short",
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </th>
                      <td data-label="Event">
                        <span className="font-mono text-[11px] uppercase border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                          {rec.type === "check_in" ? "Check in" : "Check out"}
                        </span>
                      </td>
                      <td
                        data-label="Time"
                        className="font-mono text-xs tabular-nums text-foreground whitespace-nowrap"
                      >
                        {dt.toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
                      </td>
                      <td data-label="Office" className="text-foreground">
                        {rec.officeName}
                      </td>
                      <td
                        data-label="Distance"
                        className="font-mono text-xs tabular-nums"
                      >
                        {formatDistance(rec.distanceMeters)}
                        <span className="text-muted-foreground">
                          {" "}
                          / {rec.radiusMeters}m
                        </span>
                      </td>
                      <td
                        data-label="Accuracy"
                        className="font-mono text-xs tabular-nums text-muted-foreground"
                      >
                        ±{rec.accuracyMeters} m
                      </td>
                      <td data-label="Status">
                        <VerificationBadge status={rec.status} />
                      </td>
                      <td data-label="Inspect" className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openInspector(rec)}
                          aria-label={`Inspect record ${rec.id}`}
                          title="Inspect"
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <Eye className="size-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Native <dialog> record inspector */}
      <dialog
        ref={dialogRef}
        aria-labelledby="member-inspector-title"
        closedby="any"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = "";
        }}
        className="w-full max-w-md"
      >
        {inspectedRecord && (
          <div>
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 bg-muted/40">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                  Verification record · {inspectedRecord.id}
                </p>
                <h1
                  id="member-inspector-title"
                  className="text-base font-semibold tracking-tight text-foreground mt-0.5"
                >
                  {inspectedRecord.employeeName}
                </h1>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Close inspector"
                onClick={() => dialogRef.current?.close()}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </Button>
            </div>

            <div className="p-5 flex flex-col gap-4 text-[13px]">
              <div className="flex items-center justify-between">
                <VerificationBadge status={inspectedRecord.status} />
                <span className="font-mono text-xs text-muted-foreground uppercase">
                  {inspectedRecord.source === "simulated"
                    ? "Simulated fix"
                    : "Live GPS"}
                </span>
              </div>

              <p className="text-xs text-foreground bg-muted/40 border border-border p-3 leading-relaxed">
                {inspectedRecord.reason}
              </p>

              <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs border-t border-border pt-3">
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Event
                  </dt>
                  <dd className="font-medium mt-0.5">
                    {inspectedRecord.type === "check_in"
                      ? "Check in"
                      : "Check out"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Office
                  </dt>
                  <dd className="font-medium mt-0.5">
                    {inspectedRecord.officeName}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Distance / Radius
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatDistance(inspectedRecord.distanceMeters)} /{" "}
                    {inspectedRecord.radiusMeters} m
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Signal accuracy
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    ±{inspectedRecord.accuracyMeters} m
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Captured coordinates
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatCoord(inspectedRecord.coords.lat, "lat")},{" "}
                    {formatCoord(inspectedRecord.coords.lng, "lng")}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Recorded at
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {new Date(inspectedRecord.timestamp).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <form method="dialog" className="pt-2 flex justify-end">
                <Button type="submit" variant="outline" size="sm" autoFocus>
                  Close
                </Button>
              </form>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
