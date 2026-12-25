"use client";

import { useMemo, useRef, useState } from "react";
import { Download, Eye, RefreshCw, Search, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MonthPicker } from "@/components/ui/month-picker";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { VerificationBadge } from "@/components/status-badge";
import {
  formatMonthLabel,
  getCurrentMonthKey,
  getLocalDateKey,
  getMonthKeyFromDateKey,
} from "@/lib/attendance-report";
import {
  fetchAttendance,
  fetchMe,
  fetchOffices,
  queryKeys,
  STALE_TIMES,
} from "@/lib/queries";
import { formatCoord, formatDistance } from "@/lib/geo";
import type { AttendanceRecord } from "@/lib/types";

export function HistoryView() {
  // Each data dependency fetches independently via React Query and renders immediately when ready.
  const recordsRes = useQuery({
    queryKey: queryKeys.attendance,
    queryFn: ({ signal }) => fetchAttendance(signal),
    staleTime: STALE_TIMES.attendance,
  });

  const officesRes = useQuery({
    queryKey: queryKeys.offices,
    queryFn: ({ signal }) => fetchOffices(signal),
    staleTime: STALE_TIMES.offices,
  });

  const meRes = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: STALE_TIMES.me,
  });

  const offices = useMemo(() => officesRes.data ?? [], [officesRes.data]);
  const isPm = meRes.data?.appRole === "project_manager";

  const todayKey = useMemo(() => getLocalDateKey(new Date()), []);
  const currentMonth = useMemo(() => getCurrentMonthKey(), []);

  const [viewMode, setViewMode] = useState<"today" | "month" | "all">("today");
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [query, setQuery] = useState("");
  const [officeFilter, setOfficeFilter] = useState("all");
  const [selected, setSelected] = useState<AttendanceRecord | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);

  const officeItems = useMemo(
    () => [
      { value: "all", label: "All offices" },
      ...offices.map((s) => ({ value: s.id, label: s.name })),
    ],
    [offices]
  );

  const viewModeLabel =
    viewMode === "today"
      ? `Today · ${new Date(`${todayKey}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`
      : viewMode === "month"
        ? formatMonthLabel(selectedMonth)
        : "All time";

  const filtered = useMemo(() => {
    const records = recordsRes.data ?? [];
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (viewMode === "today") {
        if (getLocalDateKey(r.timestamp) !== todayKey) return false;
      } else if (viewMode === "month") {
        if (getMonthKeyFromDateKey(getLocalDateKey(r.timestamp)) !== selectedMonth)
          return false;
      }
      if (officeFilter !== "all" && r.officeId !== officeFilter) return false;
      if (q) {
        return (
          r.employeeName.toLowerCase().includes(q) ||
          r.officeName.toLowerCase().includes(q) ||
          (r.reason ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [recordsRes.data, query, officeFilter, viewMode, todayKey, selectedMonth]);

  const openInspector = (rec: AttendanceRecord) => {
    setSelected(rec);
    dialogRef.current?.showModal();
  };

  const exportCsv = () => {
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

    const rows = filtered.map((r) =>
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
      viewMode === "today"
        ? todayKey
        : viewMode === "month"
          ? selectedMonth
          : "all-time";
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `presently-attendance-${periodTag}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const verifiedCount = filtered.filter((r) => r.status === "verified").length;
  const recordsLoading = recordsRes.isPending;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Attendance log
          </h2>
          {meRes.isPending ? (
            <Skeleton className="h-4 w-64 mt-1.5" />
          ) : (
            <p className="text-sm text-muted-foreground mt-0.5">
              {isPm
                ? "Verified check-ins and check-outs across the team."
                : "Your verified check-ins and check-outs."}
              {" "}
              <span className="font-mono text-xs text-foreground">
                ({viewModeLabel})
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <div
            role="tablist"
            aria-label="Attendance date range"
            className="inline-flex border border-border bg-card h-9"
          >
            <Button
              type="button"
              role="tab"
              variant="ghost"
              size="sm"
              aria-selected={viewMode === "today"}
              onClick={() => setViewMode("today")}
              className={
                viewMode === "today"
                  ? "h-full px-3 text-xs font-medium bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"
                  : "h-full px-3 text-xs font-medium text-muted-foreground hover:text-foreground"
              }
            >
              Today
            </Button>
            <Button
              type="button"
              role="tab"
              variant="ghost"
              size="sm"
              aria-selected={viewMode === "month"}
              onClick={() => setViewMode("month")}
              className={
                viewMode === "month"
                  ? "h-full px-3 text-xs font-medium border-l border-border bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"
                  : "h-full px-3 text-xs font-medium border-l border-border text-muted-foreground hover:text-foreground"
              }
            >
              Monthly
            </Button>
            <Button
              type="button"
              role="tab"
              variant="ghost"
              size="sm"
              aria-selected={viewMode === "all"}
              onClick={() => setViewMode("all")}
              className={
                viewMode === "all"
                  ? "h-full px-3 text-xs font-medium border-l border-border bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground"
                  : "h-full px-3 text-xs font-medium border-l border-border text-muted-foreground hover:text-foreground"
              }
            >
              All time
            </Button>
          </div>

          {recordsLoading ? (
            <Skeleton className="h-9 w-36" />
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={filtered.length === 0}
              className="h-9 px-3"
            >
              <Download className="size-3.5" />
              Export CSV ({filtered.length})
            </Button>
          )}
        </div>
      </div>

      {/* Filters toolbar */}
      <div className="border border-border bg-card p-3 flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee or office..."
            aria-label="Search attendance records"
            className="pl-8"
          />
        </div>

        {viewMode === "month" && (
          <MonthPicker
            value={selectedMonth}
            maxMonth={currentMonth}
            onChange={setSelectedMonth}
            ariaLabel="Filter attendance by month"
            className="bg-background shrink-0"
          />
        )}

        {officesRes.isPending ? (
          <Skeleton className="h-9 w-48 shrink-0" />
        ) : (
          <Select
            items={officeItems}
            value={officeFilter}
            onValueChange={(value) => {
              if (typeof value === "string") setOfficeFilter(value);
            }}
          >
            <SelectTrigger
              aria-label="Filter by office"
              className="md:w-48 shrink-0"
            >
              <SelectValue placeholder="All offices" />
            </SelectTrigger>
            <SelectContent align="end">
              {officeItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}

        <div className="hidden lg:flex items-center gap-3 pl-3 border-l border-border text-xs font-mono text-muted-foreground shrink-0">
          {recordsLoading ? (
            <Skeleton className="h-4 w-20" />
          ) : (
            <span>
              <strong className="text-foreground font-medium tabular-nums">
                {verifiedCount}
              </strong>{" "}
              verified
            </span>
          )}
        </div>
      </div>

      {/* Responsive @container table */}
      <div className="border border-border bg-card">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="attendance-table-caption"
          className="responsive-table-region max-h-[65vh]"
          onScroll={(e) => {
            e.currentTarget.dataset.scrolledX =
              e.currentTarget.scrollLeft > 0 ? "true" : "false";
          }}
        >
          <table className="responsive-table">
            <caption id="attendance-table-caption" className="sr-only">
              Attendance check-in and check-out verification log
            </caption>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Event</th>
                <th scope="col">Office</th>
                <th scope="col">Timestamp</th>
                <th scope="col">Distance</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right">
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {recordsLoading ? (
                [1, 2, 3, 4, 5, 6].map((row) => (
                  <tr key={row}>
                    <th scope="row">
                      <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-3 w-20" />
                      </div>
                    </th>
                    <td data-label="Event">
                      <Skeleton className="h-5 w-16" />
                    </td>
                    <td data-label="Office">
                      <Skeleton className="h-4 w-28" />
                    </td>
                    <td data-label="Timestamp">
                      <Skeleton className="h-4 w-24" />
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
                    <td data-label="Details" className="text-right">
                      <Skeleton className="h-7 w-7 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : recordsRes.isError ? (
                <tr>
                  <td colSpan={8} className="text-center py-10">
                    <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground">
                      <span>
                        {recordsRes.error instanceof Error
                          ? recordsRes.error.message
                          : "Could not load attendance log."}
                      </span>
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        onClick={() => void recordsRes.refetch()}
                        className="text-foreground hover:text-primary underline underline-offset-2"
                      >
                        <RefreshCw className="size-3" /> Retry
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="text-center py-10 text-muted-foreground"
                  >
                    {viewMode === "today"
                      ? "No attendance records logged today."
                      : viewMode === "month"
                        ? `No attendance records found for ${formatMonthLabel(selectedMonth)}.`
                        : "No records match your current filters."}
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const dt = new Date(rec.timestamp);
                  return (
                    <tr key={rec.id}>
                      <th scope="row">
                        <div className="flex flex-col">
                          <span className="text-foreground font-medium">
                            {rec.employeeName}
                          </span>
                          <span className="text-xs text-muted-foreground font-normal">
                            {rec.employeeRole}
                          </span>
                        </div>
                      </th>
                      <td data-label="Event">
                        <span className="font-mono text-[11px] uppercase border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                          {rec.type === "check_in" ? "Check in" : "Check out"}
                        </span>
                      </td>
                      <td data-label="Office" className="text-foreground">
                        {rec.officeName}
                      </td>
                      <td
                        data-label="Timestamp"
                        className="font-mono text-xs tabular-nums text-foreground whitespace-nowrap"
                      >
                        {dt.toLocaleDateString(undefined, {
                          day: "2-digit",
                          month: "short",
                        })}{" "}
                        ·{" "}
                        {dt.toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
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
                      <td data-label="Details" className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => openInspector(rec)}
                          aria-label={`Inspect record for ${rec.employeeName}`}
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
      </div>

      {/* Native <dialog> record inspector */}
      <dialog
        ref={dialogRef}
        aria-labelledby="inspector-title"
        closedby="any"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = "";
        }}
        className="w-full max-w-md"
      >
        {selected && (
          <div>
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 bg-muted/40">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                  Verification record · {selected.id}
                </p>
                <h1
                  id="inspector-title"
                  className="text-base font-semibold tracking-tight text-foreground mt-0.5"
                >
                  {selected.employeeName}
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
                <VerificationBadge status={selected.status} />
                <span className="font-mono text-xs text-muted-foreground uppercase">
                  {selected.source === "simulated" ? "Simulated fix" : "Live GPS"}
                </span>
              </div>

              <p className="text-xs text-foreground bg-muted/40 border border-border p-3 leading-relaxed">
                {selected.reason}
              </p>

              <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs border-t border-border pt-3">
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Event
                  </dt>
                  <dd className="font-medium mt-0.5">
                    {selected.type === "check_in" ? "Check in" : "Check out"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Office
                  </dt>
                  <dd className="font-medium mt-0.5">{selected.officeName}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Distance / Radius
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatDistance(selected.distanceMeters)} /{" "}
                    {selected.radiusMeters} m
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Signal accuracy
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    ±{selected.accuracyMeters} m
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Captured coordinates
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatCoord(selected.coords.lat, "lat")},{" "}
                    {formatCoord(selected.coords.lng, "lng")}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Recorded at
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {new Date(selected.timestamp).toLocaleString()}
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
