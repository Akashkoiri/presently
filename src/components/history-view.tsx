"use client";

import { useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  LogIn,
  LogOut,
  MapPin,
  QrCode,
  RefreshCw,
  RotateCcw,
  Satellite,
  Search,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";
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
import { VerificationRecordDialog } from "@/components/verification-record-dialog";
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
import { formatDistance } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type {
  AttendanceRecord,
  AttendanceSource,
  CheckType,
  VerificationStatus,
} from "@/lib/types";

type ViewMode = "today" | "month" | "all";
type StatusFilter = "all" | VerificationStatus;
type EventFilter = "all" | CheckType;
type SourceFilter = "all" | AttendanceSource;

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getSourceInfo(source: AttendanceSource) {
  switch (source) {
    case "qr_kiosk":
      return {
        label: "QR Kiosk",
        short: "QR",
        Icon: QrCode,
        cls: "text-blue-700 bg-blue-50 border-blue-200 dark:text-blue-300 dark:bg-blue-950/40 dark:border-blue-800/60",
      };
    case "simulated":
      return {
        label: "Simulated",
        short: "SIM",
        Icon: SlidersHorizontal,
        cls: "text-amber-700 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800/60",
      };
    default:
      return {
        label: "Live GPS",
        short: "GPS",
        Icon: Satellite,
        cls: "text-muted-foreground bg-muted/60 border-border",
      };
  }
}

function ProximityMeter({
  distanceMeters,
  radiusMeters,
  status,
  className,
}: {
  distanceMeters: number;
  radiusMeters: number;
  status: VerificationStatus;
  className?: string;
}) {
  const ratio = radiusMeters > 0 ? (distanceMeters / radiusMeters) * 100 : 0;
  const width = Math.max(4, Math.min(100, ratio));
  const barColor =
    status === "verified"
      ? "bg-emerald-500"
      : status === "rejected"
        ? "bg-red-500"
        : "bg-amber-500";

  return (
    <div
      className={cn("h-1 w-full bg-muted overflow-hidden", className)}
      aria-hidden
    >
      <div className={cn("h-full transition-all", barColor)} style={{ width: `${width}%` }} />
    </div>
  );
}

export function HistoryView() {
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

  const [viewMode, setViewMode] = useState<ViewMode>("today");
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [query, setQuery] = useState("");
  const [officeFilter, setOfficeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [eventFilter, setEventFilter] = useState<EventFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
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
      ? `Today · ${new Date(`${todayKey}T00:00:00`).toLocaleDateString(undefined, {
          day: "numeric",
          month: "short",
          year: "numeric",
        })}`
      : viewMode === "month"
        ? formatMonthLabel(selectedMonth)
        : "All time";

  // Records inside the selected date range (before secondary filters)
  const periodRecords = useMemo(() => {
    const records = recordsRes.data ?? [];
    return records.filter((r) => {
      if (viewMode === "today") {
        return getLocalDateKey(r.timestamp) === todayKey;
      }
      if (viewMode === "month") {
        return getMonthKeyFromDateKey(getLocalDateKey(r.timestamp)) === selectedMonth;
      }
      return true;
    });
  }, [recordsRes.data, viewMode, todayKey, selectedMonth]);

  // Period summary stats (for KPI strip & status pill counts)
  const stats = useMemo(() => {
    let verified = 0;
    let rejected = 0;
    let lowAccuracy = 0;
    let checkIns = 0;
    let checkOuts = 0;
    let gps = 0;
    let qr = 0;
    let simulated = 0;
    let totalDistance = 0;

    for (const r of periodRecords) {
      if (r.status === "verified") verified++;
      else if (r.status === "rejected") rejected++;
      else lowAccuracy++;

      if (r.type === "check_in") checkIns++;
      else checkOuts++;

      if (r.source === "qr_kiosk") qr++;
      else if (r.source === "simulated") simulated++;
      else gps++;

      totalDistance += r.distanceMeters;
    }

    const total = periodRecords.length;
    const passRate = total > 0 ? Math.round((verified / total) * 100) : 0;
    const avgDistance = total > 0 ? Math.round(totalDistance / total) : 0;

    return {
      total,
      verified,
      rejected,
      lowAccuracy,
      flagged: rejected + lowAccuracy,
      checkIns,
      checkOuts,
      gps,
      qr,
      simulated,
      passRate,
      avgDistance,
    };
  }, [periodRecords]);

  // Filtered records shown in the ledger
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return periodRecords.filter((r) => {
      if (officeFilter !== "all" && r.officeId !== officeFilter) return false;
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (eventFilter !== "all" && r.type !== eventFilter) return false;
      if (sourceFilter !== "all" && r.source !== sourceFilter) return false;
      if (q) {
        return (
          r.employeeName.toLowerCase().includes(q) ||
          r.officeName.toLowerCase().includes(q) ||
          (r.employeeRole ?? "").toLowerCase().includes(q) ||
          (r.reason ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [periodRecords, query, officeFilter, statusFilter, eventFilter, sourceFilter]);

  const activeFilterCount =
    (query.trim() ? 1 : 0) +
    (officeFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (eventFilter !== "all" ? 1 : 0) +
    (sourceFilter !== "all" ? 1 : 0);

  const resetFilters = () => {
    setQuery("");
    setOfficeFilter("all");
    setStatusFilter("all");
    setEventFilter("all");
    setSourceFilter("all");
  };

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

  const recordsLoading = recordsRes.isPending;

  const statusTabs: Array<{
    value: StatusFilter;
    label: string;
    count: number;
    dot?: string;
  }> = [
    { value: "all", label: "All", count: stats.total },
    {
      value: "verified",
      label: "Verified",
      count: stats.verified,
      dot: "bg-emerald-500",
    },
    {
      value: "rejected",
      label: "Out of zone",
      count: stats.rejected,
      dot: "bg-red-500",
    },
    {
      value: "low_accuracy",
      label: "Low accuracy",
      count: stats.lowAccuracy,
      dot: "bg-amber-500",
    },
  ];

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-5 sm:py-6 flex flex-col gap-5">
      {/* Header row */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Attendance log
            </h2>
            <span className="font-mono text-[10px] uppercase tracking-[0.08em] px-1.5 py-0.5 border border-border bg-muted/50 text-muted-foreground">
              {viewModeLabel}
            </span>
          </div>
          {meRes.isPending ? (
            <Skeleton className="h-4 w-64 mt-1.5" />
          ) : (
            <p className="text-sm text-muted-foreground mt-0.5">
              {isPm
                ? "Audit verified check-ins, check-outs, and flagged geofence attempts across the team."
                : "Review your verified check-ins, check-outs, and GPS validation telemetry."}
            </p>
          )}
        </div>

        {/* Range switcher + Refresh + Export */}
        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <div
            role="tablist"
            aria-label="Attendance date range"
            className="inline-flex rounded-md border border-border bg-card h-9 overflow-hidden"
          >
            {(
              [
                { id: "today", label: "Today" },
                { id: "month", label: "Monthly" },
                { id: "all", label: "All time" },
              ] as const
            ).map((tab, idx) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={viewMode === tab.id}
                onClick={() => setViewMode(tab.id)}
                className={cn(
                  "h-full px-3 text-xs font-medium transition-colors whitespace-nowrap",
                  idx > 0 && "border-l border-border",
                  viewMode === tab.id
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted/60"
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => void recordsRes.refetch()}
            disabled={recordsRes.isFetching}
            aria-label="Refresh attendance log"
            title="Refresh"
            className="size-9"
          >
            <RefreshCw
              className={cn("size-3.5", recordsRes.isFetching && "animate-spin")}
            />
          </Button>

          {recordsLoading ? (
            <Skeleton className="h-9 w-32" />
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={exportCsv}
              disabled={filtered.length === 0}
              className="h-9 px-3"
            >
              <Download className="size-3.5" />
              Export CSV
            </Button>
          )}
        </div>
      </div>

      {/* Period summary KPI strip */}
      <section
        aria-label="Attendance summary metrics"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {/* Total events */}
        <div className="rounded-lg bg-card border border-border/80 shadow-xs px-4 py-3.5 flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
            Total events
          </span>
          {recordsLoading ? (
            <>
              <Skeleton className="h-7 w-14 mt-0.5" />
              <Skeleton className="h-3.5 w-24" />
            </>
          ) : (
            <>
              <span className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-foreground leading-tight">
                {stats.total}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                {stats.checkIns} in · {stats.checkOuts} out
              </span>
            </>
          )}
        </div>

        {/* Pass rate */}
        <div className="rounded-lg bg-card border border-border/80 shadow-xs px-4 py-3.5 flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
            Verification rate
          </span>
          {recordsLoading ? (
            <>
              <Skeleton className="h-7 w-16 mt-0.5" />
              <Skeleton className="h-3.5 w-28" />
            </>
          ) : (
            <>
              <span
                className={cn(
                  "text-xl sm:text-2xl font-semibold font-mono tabular-nums leading-tight",
                  stats.total === 0
                    ? "text-muted-foreground"
                    : stats.passRate >= 90
                      ? "text-emerald-700 dark:text-emerald-400"
                      : stats.passRate >= 70
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-red-700 dark:text-red-400"
                )}
              >
                {stats.total > 0 ? `${stats.passRate}%` : "—"}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                {stats.verified} of {stats.total} verified
              </span>
            </>
          )}
        </div>

        {/* Flagged attempts */}
        <div className="rounded-lg bg-card border border-border/80 shadow-xs px-4 py-3.5 flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
            Flagged attempts
          </span>
          {recordsLoading ? (
            <>
              <Skeleton className="h-7 w-12 mt-0.5" />
              <Skeleton className="h-3.5 w-32" />
            </>
          ) : (
            <>
              <span
                className={cn(
                  "text-xl sm:text-2xl font-semibold font-mono tabular-nums leading-tight inline-flex items-center gap-1.5",
                  stats.flagged > 0
                    ? "text-red-700 dark:text-red-400"
                    : "text-foreground"
                )}
              >
                {stats.flagged}
                {stats.flagged > 0 && (
                  <TriangleAlert className="size-4 shrink-0" aria-hidden />
                )}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground">
                {stats.rejected} outside · {stats.lowAccuracy} weak GPS
              </span>
            </>
          )}
        </div>

        {/* Avg distance & channel split */}
        <div className="rounded-lg bg-card border border-border/80 shadow-xs px-4 py-3.5 flex flex-col gap-1">
          <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
            Avg. distance
          </span>
          {recordsLoading ? (
            <>
              <Skeleton className="h-7 w-20 mt-0.5" />
              <Skeleton className="h-3.5 w-28" />
            </>
          ) : (
            <>
              <span className="text-xl sm:text-2xl font-semibold font-mono tabular-nums text-foreground leading-tight">
                {stats.total > 0 ? formatDistance(stats.avgDistance) : "—"}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-muted-foreground truncate">
                {stats.gps} GPS · {stats.qr} QR
                {stats.simulated > 0 ? ` · ${stats.simulated} sim` : ""}
              </span>
            </>
          )}
        </div>
      </section>

      {/* Filters toolbar */}
      <div className="rounded-lg border border-border/80 bg-card shadow-xs flex flex-col overflow-hidden">
        {/* Top row: status quick-filter pills + month picker */}
        <div className="px-3 pt-2.5 pb-2 border-b border-border flex flex-wrap items-center justify-between gap-2.5 bg-muted/20">
          <div
            role="group"
            aria-label="Filter by verification status"
            className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5"
          >
            {statusTabs.map((tab) => {
              const active = statusFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatusFilter(tab.value)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full h-7 px-2.5 text-xs font-medium border whitespace-nowrap transition-colors shrink-0",
                    active
                      ? "bg-foreground text-background border-foreground"
                      : "bg-card text-muted-foreground border-border hover:text-foreground hover:bg-muted/60"
                  )}
                >
                  {tab.dot && (
                    <span
                      aria-hidden
                      className={cn("size-1.5 shrink-0", tab.dot)}
                    />
                  )}
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      "font-mono text-[10px] tabular-nums",
                      active ? "opacity-80" : "text-muted-foreground"
                    )}
                  >
                    {recordsLoading ? "–" : tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {viewMode === "month" && (
            <MonthPicker
              value={selectedMonth}
              maxMonth={currentMonth}
              onChange={setSelectedMonth}
              ariaLabel="Filter attendance by month"
              className="bg-background shrink-0 h-8"
            />
          )}
        </div>

        {/* Bottom row: search + dropdown filters */}
        <div className="p-3 flex flex-col lg:flex-row gap-2.5 items-stretch lg:items-center">
          <div className="relative flex-1 min-w-0">
            <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search employee, office, role, or reason..."
              aria-label="Search attendance records"
              className="pl-8"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 shrink-0 lg:flex lg:items-center">
            {officesRes.isPending ? (
              <Skeleton className="h-9 lg:w-44" />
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
                  className="lg:w-44"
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

            <Select
              items={[
                { value: "all", label: "All events" },
                { value: "check_in", label: "Check in" },
                { value: "check_out", label: "Check out" },
              ]}
              value={eventFilter}
              onValueChange={(value) => {
                if (
                  value === "all" ||
                  value === "check_in" ||
                  value === "check_out"
                ) {
                  setEventFilter(value);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by event type" className="lg:w-36">
                <SelectValue placeholder="All events" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All events</SelectItem>
                <SelectItem value="check_in">Check in</SelectItem>
                <SelectItem value="check_out">Check out</SelectItem>
              </SelectContent>
            </Select>

            <Select
              items={[
                { value: "all", label: "All channels" },
                { value: "gps", label: "Live GPS" },
                { value: "qr_kiosk", label: "QR Kiosk" },
                { value: "simulated", label: "Simulated" },
              ]}
              value={sourceFilter}
              onValueChange={(value) => {
                if (
                  value === "all" ||
                  value === "gps" ||
                  value === "qr_kiosk" ||
                  value === "simulated"
                ) {
                  setSourceFilter(value);
                }
              }}
            >
              <SelectTrigger aria-label="Filter by channel" className="lg:w-36">
                <SelectValue placeholder="All channels" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All channels</SelectItem>
                <SelectItem value="gps">Live GPS</SelectItem>
                <SelectItem value="qr_kiosk">QR Kiosk</SelectItem>
                <SelectItem value="simulated">Simulated</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {activeFilterCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              className="h-9 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0 self-start lg:self-auto"
            >
              <X className="size-3.5" />
              Clear ({activeFilterCount})
            </Button>
          )}
        </div>
      </div>

      {/* Ledger Container */}
      <div className="rounded-lg border border-border/80 bg-card shadow-xs overflow-hidden">
        {/* Ledger status header */}
        <div className="px-4 py-2.5 border-b border-border bg-muted/25 flex items-center justify-between gap-2 text-xs">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
            {recordsLoading
              ? "Loading records…"
              : `${filtered.length} ${filtered.length === 1 ? "record" : "records"} shown`}
            {!recordsLoading && filtered.length !== stats.total && (
              <span className="text-foreground/70"> of {stats.total}</span>
            )}
          </span>
          <span className="hidden sm:inline text-[11px] text-muted-foreground">
            Click any row to inspect GPS telemetry
          </span>
        </div>

        {/* Loading State */}
        {recordsLoading ? (
          <div className="divide-y divide-border" aria-busy="true">
            {[1, 2, 3, 4, 5, 6].map((row) => (
              <div
                key={row}
                className="px-4 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <Skeleton className="size-8 shrink-0" />
                  <div className="flex flex-col gap-1.5 min-w-0">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-3 w-44" />
                  </div>
                </div>
                <Skeleton className="h-5 w-16 hidden sm:block" />
                <Skeleton className="h-4 w-24 hidden md:block" />
                <Skeleton className="h-5 w-20" />
              </div>
            ))}
          </div>
        ) : recordsRes.isError ? (
          <div className="px-4 py-12 flex flex-col items-center justify-center gap-2.5 text-center">
            <TriangleAlert className="size-5 text-destructive" aria-hidden />
            <p className="text-xs text-muted-foreground max-w-sm">
              {recordsRes.error instanceof Error
                ? recordsRes.error.message
                : "Could not load attendance log."}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void recordsRes.refetch()}
            >
              <RefreshCw className="size-3.5" /> Retry
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-4 py-14 flex flex-col items-center justify-center gap-3 text-center">
            <div className="size-10 border border-border bg-muted/40 flex items-center justify-center text-muted-foreground">
              {activeFilterCount > 0 ? (
                <Search className="size-4" aria-hidden />
              ) : (
                <CheckCircle2 className="size-4" aria-hidden />
              )}
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-sm font-medium text-foreground">
                {activeFilterCount > 0
                  ? "No matching records"
                  : viewMode === "today"
                    ? "No attendance logged today"
                    : viewMode === "month"
                      ? `No records for ${formatMonthLabel(selectedMonth)}`
                      : "No attendance records yet"}
              </p>
              <p className="text-xs text-muted-foreground max-w-sm">
                {activeFilterCount > 0
                  ? "Try clearing or adjusting your active search and filter criteria."
                  : "Verified check-ins and check-outs will appear here automatically as they are recorded."}
              </p>
            </div>
            {activeFilterCount > 0 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={resetFilters}
              >
                <RotateCcw className="size-3.5" />
                Reset filters
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop table (md+) */}
            <div className="hidden md:block overflow-x-auto max-h-[65vh]">
              <table className="w-full border-separate border-spacing-0 text-[13px]">
                <caption className="sr-only">
                  Attendance check-in and check-out verification log
                </caption>
                <thead className="sticky top-0 z-10 bg-muted/95 backdrop-blur-sm">
                  <tr className="text-[11px] font-mono uppercase tracking-[0.04em] text-muted-foreground">
                    <th
                      scope="col"
                      className="text-left font-medium px-4 py-2.5 border-b border-border"
                    >
                      Employee
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border"
                    >
                      Event
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border"
                    >
                      Office
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border"
                    >
                      Channel
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border"
                    >
                      Recorded
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border min-w-[140px]"
                    >
                      Geofence
                    </th>
                    <th
                      scope="col"
                      className="text-left font-medium px-3 py-2.5 border-b border-border"
                    >
                      Status
                    </th>
                    <th
                      scope="col"
                      className="text-right font-medium px-4 py-2.5 border-b border-border w-12"
                    >
                      <span className="sr-only">Inspect</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((rec) => {
                    const dt = new Date(rec.timestamp);
                    const sourceInfo = getSourceInfo(rec.source);
                    const SourceIcon = sourceInfo.Icon;
                    const isCheckIn = rec.type === "check_in";

                    return (
                      <tr
                        key={rec.id}
                        onClick={() => openInspector(rec)}
                        className="group cursor-pointer hover:bg-muted/45 transition-colors"
                      >
                        <td className="px-4 py-3 border-b border-border">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="size-8 shrink-0 rounded-full border border-border bg-secondary text-[11px] font-mono font-medium text-foreground flex items-center justify-center">
                              {getInitials(rec.employeeName)}
                            </div>
                            <div className="min-w-0">
                              <p className="font-medium text-foreground truncate leading-tight">
                                {rec.employeeName}
                              </p>
                              <p className="text-[11px] text-muted-foreground truncate mt-0.5 leading-tight">
                                {rec.employeeRole || "Member"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 border-b border-border whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono uppercase border",
                              isCheckIn
                                ? "text-emerald-800 bg-emerald-50/70 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/30 dark:border-emerald-800/60"
                                : "text-muted-foreground bg-muted/50 border-border"
                            )}
                          >
                            {isCheckIn ? (
                              <LogIn className="size-3 shrink-0" aria-hidden />
                            ) : (
                              <LogOut className="size-3 shrink-0" aria-hidden />
                            )}
                            {isCheckIn ? "In" : "Out"}
                          </span>
                        </td>
                        <td className="px-3 py-3 border-b border-border text-foreground max-w-[200px]">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <MapPin
                              className="size-3.5 text-muted-foreground shrink-0"
                              aria-hidden
                            />
                            <span className="truncate">{rec.officeName}</span>
                          </div>
                        </td>
                        <td className="px-3 py-3 border-b border-border whitespace-nowrap">
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono uppercase border",
                              sourceInfo.cls
                            )}
                          >
                            <SourceIcon className="size-3 shrink-0" aria-hidden />
                            {sourceInfo.short}
                          </span>
                        </td>
                        <td className="px-3 py-3 border-b border-border whitespace-nowrap">
                          <div className="flex flex-col font-mono tabular-nums leading-tight">
                            <span className="text-xs font-medium text-foreground">
                              {dt.toLocaleTimeString(undefined, {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              })}
                            </span>
                            <span className="text-[10px] text-muted-foreground mt-0.5">
                              {dt.toLocaleDateString(undefined, {
                                day: "2-digit",
                                month: "short",
                                year: "numeric",
                              })}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 border-b border-border">
                          <div className="flex flex-col gap-1 min-w-[120px] max-w-[160px]">
                            <div className="flex items-baseline justify-between gap-2 font-mono text-[11px] tabular-nums">
                              <span className="font-medium text-foreground">
                                {formatDistance(rec.distanceMeters)}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                ±{rec.accuracyMeters}m / {rec.radiusMeters}m
                              </span>
                            </div>
                            <ProximityMeter
                              distanceMeters={rec.distanceMeters}
                              radiusMeters={rec.radiusMeters}
                              status={rec.status}
                            />
                          </div>
                        </td>
                        <td className="px-3 py-3 border-b border-border whitespace-nowrap">
                          <VerificationBadge status={rec.status} />
                        </td>
                        <td className="px-4 py-3 border-b border-border text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              openInspector(rec);
                            }}
                            aria-label={`Inspect record for ${rec.employeeName}`}
                            title="Inspect telemetry"
                            className="text-muted-foreground group-hover:text-foreground"
                          >
                            <Eye className="size-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile stacked cards (< md) */}
            <ul className="md:hidden divide-y divide-border">
              {filtered.map((rec) => {
                const dt = new Date(rec.timestamp);
                const sourceInfo = getSourceInfo(rec.source);
                const SourceIcon = sourceInfo.Icon;
                const isCheckIn = rec.type === "check_in";

                return (
                  <li key={rec.id}>
                    <button
                      type="button"
                      onClick={() => openInspector(rec)}
                      className="w-full text-left px-4 py-3.5 flex flex-col gap-2.5 hover:bg-muted/40 active:bg-muted/60 transition-colors"
                    >
                      {/* Row 1: Avatar + Employee + Time */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="size-8 shrink-0 rounded-full border border-border bg-secondary text-[11px] font-mono font-medium text-foreground flex items-center justify-center">
                            {getInitials(rec.employeeName)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground truncate leading-tight">
                              {rec.employeeName}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate mt-0.5 leading-tight">
                              {rec.employeeRole || "Member"}
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0 font-mono tabular-nums leading-tight">
                          <span className="block text-xs font-medium text-foreground">
                            {dt.toLocaleTimeString(undefined, {
                              hour: "2-digit",
                              minute: "2-digit",
                              hour12: false,
                            })}
                          </span>
                          <span className="block text-[10px] text-muted-foreground mt-0.5">
                            {dt.toLocaleDateString(undefined, {
                              day: "2-digit",
                              month: "short",
                            })}
                          </span>
                        </div>
                      </div>

                      {/* Row 2: Event + Office + Channel */}
                      <div className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono uppercase border shrink-0",
                            isCheckIn
                              ? "text-emerald-800 bg-emerald-50/70 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/30 dark:border-emerald-800/60"
                              : "text-muted-foreground bg-muted/50 border-border"
                          )}
                        >
                          {isCheckIn ? (
                            <LogIn className="size-3 shrink-0" aria-hidden />
                          ) : (
                            <LogOut className="size-3 shrink-0" aria-hidden />
                          )}
                          {isCheckIn ? "In" : "Out"}
                        </span>

                        <span
                          className={cn(
                            "inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono uppercase border shrink-0",
                            sourceInfo.cls
                          )}
                        >
                          <SourceIcon className="size-3 shrink-0" aria-hidden />
                          {sourceInfo.short}
                        </span>

                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground min-w-0">
                          <MapPin className="size-3 shrink-0" aria-hidden />
                          <span className="truncate">{rec.officeName}</span>
                        </span>
                      </div>

                      {/* Row 3: Proximity meter + Status badge + Chevron */}
                      <div className="flex items-center justify-between gap-3 pt-0.5">
                        <div className="flex-1 min-w-0 flex flex-col gap-1">
                          <div className="flex items-baseline justify-between gap-2 font-mono text-[10px] tabular-nums text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {formatDistance(rec.distanceMeters)}
                            </span>
                            <span>
                              ±{rec.accuracyMeters}m · {rec.radiusMeters}m limit
                            </span>
                          </div>
                          <ProximityMeter
                            distanceMeters={rec.distanceMeters}
                            radiusMeters={rec.radiusMeters}
                            status={rec.status}
                          />
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <VerificationBadge status={rec.status} />
                          <ChevronRight
                            className="size-4 text-muted-foreground/70"
                            aria-hidden
                          />
                        </div>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>

      {/* Native <dialog> record inspector */}
      <VerificationRecordDialog
        dialogRef={dialogRef}
        record={selected}
        titleId="inspector-title"
      />
    </div>
  );
}
