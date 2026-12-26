"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronRight,
  Clock,
  Download,
  FileText,
  Lock,
  MapPin,
  MoreHorizontal,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { MemberStatusBadge } from "@/components/status-badge";
import { cn } from "@/lib/utils";
import {
  ApiError,
  fetchTeamWithStats,
  queryKeys,
  STALE_TIMES,
  type TeamWithStatsResponse,
} from "@/lib/queries";
import {
  formatDurationMs,
  formatMonthLabel,
  getCurrentMonthKey,
} from "@/lib/attendance-report";
import { formatDistance } from "@/lib/geo";
import type { AppRole, TeamMember } from "@/lib/types";

const STATUS_DOT_STYLES: Record<TeamMember["currentStatus"], string> = {
  in_office: "bg-emerald-500 ring-2 ring-card",
  clocked_out: "bg-zinc-400 dark:bg-zinc-500 ring-2 ring-card",
  pending: "bg-amber-500 ring-2 ring-card",
  flagged: "bg-red-500 ring-2 ring-card",
};

const AVATAR_STYLES: Record<TeamMember["currentStatus"], string> = {
  in_office:
    "bg-emerald-500/12 text-emerald-700 border-emerald-500/25 dark:text-emerald-300",
  clocked_out:
    "bg-muted text-foreground border-border",
  pending:
    "bg-amber-500/12 text-amber-700 border-amber-500/25 dark:text-amber-300",
  flagged:
    "bg-red-500/12 text-red-700 border-red-500/25 dark:text-red-300",
};

export function TeamView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const currentMonth = useMemo(() => getCurrentMonthKey(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [actionError, setActionError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const teamRes = useQuery({
    queryKey: queryKeys.teamMonthly(selectedMonth),
    queryFn: ({ signal }) => fetchTeamWithStats(selectedMonth, signal),
    staleTime: STALE_TIMES.team,
    placeholderData: keepPreviousData,
  });

  const forbidden =
    teamRes.error instanceof ApiError && teamRes.error.status === 403;
  const loading = teamRes.isPending;
  const monthlyStats = teamRes.data?.monthlyStats ?? {};

  const isCurrentMonth = selectedMonth === currentMonth;
  const shortMonthLabel = formatMonthLabel(selectedMonth)
    .split(" ")[0]
    .slice(0, 3);

  const handleRoleChange = async (memberId: string, nextRole: AppRole) => {
    setUpdatingId(memberId);
    setActionError(null);
    try {
      const res = await fetch(`/api/team/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appRole: nextRole }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        member?: TeamMember;
      };
      if (!res.ok || !json.member) {
        throw new Error(json.error || "Could not update role.");
      }
      const updatedMember = json.member;
      queryClient.setQueryData<TeamWithStatsResponse>(
        queryKeys.teamMonthly(selectedMonth),
        (prev) =>
          prev
            ? {
                ...prev,
                team: prev.team.map((m) =>
                  m.id === memberId ? updatedMember : m
                ),
              }
            : prev
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.team }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.teamMemberDetail(memberId),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.me }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not update role."
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const openMemberDetails = (memberId: string) => {
    const href = isCurrentMonth
      ? `/team/${memberId}`
      : `/team/${memberId}?month=${encodeURIComponent(selectedMonth)}`;
    router.push(href);
  };

  const toggleStatusFilter = (next: string) => {
    setStatusFilter((prev) => (prev === next ? "all" : next));
  };

  const filtered = useMemo(() => {
    const team = teamRes.data?.team ?? [];
    const q = query.trim().toLowerCase();
    return team.filter((m) => {
      if (statusFilter !== "all" && m.currentStatus !== statusFilter)
        return false;
      if (q) {
        return (
          m.name.toLowerCase().includes(q) ||
          m.role.toLowerCase().includes(q) ||
          m.department.toLowerCase().includes(q) ||
          m.appRole.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q) ||
          (m.lastOfficeName ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [teamRes.data, query, statusFilter]);

  const totalCount = teamRes.data?.team.length ?? 0;

  const counts = useMemo(() => {
    const team = teamRes.data?.team ?? [];
    return {
      in_office: team.filter((m) => m.currentStatus === "in_office").length,
      clocked_out: team.filter((m) => m.currentStatus === "clocked_out").length,
      pending: team.filter((m) => m.currentStatus === "pending").length,
    };
  }, [teamRes.data]);

  const formatCheckTime = (iso?: string | null) => {
    if (!iso) return null;
    return new Date(iso).toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  if (forbidden) {
    return (
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-16">
        <div className="rounded-xl border border-border bg-card p-6 flex flex-col items-start gap-3">
          <div className="size-10 rounded-lg border border-border bg-muted/50 flex items-center justify-center text-muted-foreground">
            <Lock className="size-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Project Manager access required
            </h2>
            <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
              Team and role management controls are restricted to Project Managers. You can still record attendance from the Check-in desk and inspect your own entries in the Attendance log.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const displayError =
    actionError ||
    (teamRes.error instanceof Error
      ? teamRes.error.message
      : teamRes.isError
        ? "Could not load team."
        : null);

  const hasActiveFilters = query.trim().length > 0 || statusFilter !== "all";
  const activeStatusLabel =
    statusFilter === "in_office"
      ? "In office"
      : statusFilter === "clocked_out"
        ? "Checked out"
        : statusFilter === "pending"
          ? "Pending"
          : null;

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-5 sm:py-7 flex flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-foreground">
              Team
            </h2>
            {!loading && totalCount > 0 && (
              <span className="inline-flex items-center rounded-full bg-muted/90 px-2.5 py-0.5 text-[11px] font-mono font-medium text-muted-foreground tabular-nums">
                {totalCount}
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground mt-0.5">
            Live presence, monthly attendance, and access roles.
          </p>
        </div>

        {/* Month selector & payroll export */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <MonthPicker
            value={selectedMonth}
            maxMonth={currentMonth}
            onChange={setSelectedMonth}
            ariaLabel="Report month"
            className="flex-1 sm:flex-none rounded-lg"
          />
          <a
            href={`/api/exports/payroll?month=${encodeURIComponent(selectedMonth)}&format=csv`}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 text-xs font-medium text-foreground shadow-xs hover:bg-muted transition-colors whitespace-nowrap"
          >
            <Download className="size-3.5 text-muted-foreground" />
            <span>Payroll CSV</span>
          </a>
        </div>
      </div>

      {displayError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          <span>{displayError}</span>
          {teamRes.isError && (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void teamRes.refetch()}
              className="text-red-900 dark:text-red-200 underline underline-offset-2 shrink-0 px-0"
            >
              <RefreshCw className="size-3" /> Retry
            </Button>
          )}
        </div>
      )}

      {/* Filter pills */}
      <div
        role="group"
        aria-label="Filter team by status"
        className="inline-flex flex-wrap items-center gap-1.5"
      >
        {[
          {
            key: "all",
            label: "All",
            count: totalCount,
            dot: null as string | null,
            badgeClass: "bg-muted text-muted-foreground",
            activeBadgeClass: "bg-foreground/10 text-foreground",
          },
          {
            key: "in_office",
            label: "In office",
            count: counts.in_office,
            dot: "bg-emerald-500",
            badgeClass:
              "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
            activeBadgeClass:
              "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
          },
          {
            key: "clocked_out",
            label: "Checked out",
            count: counts.clocked_out,
            dot: "bg-zinc-400 dark:bg-zinc-500",
            badgeClass: "bg-muted text-muted-foreground",
            activeBadgeClass: "bg-foreground/12 text-foreground",
          },
          {
            key: "pending",
            label: "Pending",
            count: counts.pending,
            dot: "bg-amber-500",
            badgeClass: "bg-amber-500/12 text-amber-700 dark:text-amber-400",
            activeBadgeClass:
              "bg-amber-500/20 text-amber-700 dark:text-amber-300",
          },
        ].map((item) => {
          const active = statusFilter === item.key;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() =>
                item.key === "all"
                  ? setStatusFilter("all")
                  : toggleStatusFilter(item.key)
              }
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
                active
                  ? "border-border bg-card text-foreground shadow-xs"
                  : "border-transparent bg-muted/45 text-muted-foreground hover:bg-muted/80 hover:text-foreground"
              )}
            >
              {item.dot && (
                <span
                  className={cn("size-2 rounded-full shrink-0", item.dot)}
                  aria-hidden
                />
              )}
              <span>{item.label}</span>
              {loading ? (
                <Skeleton className="h-4 w-5 rounded-full" />
              ) : (
                <span
                  className={cn(
                    "inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-mono font-medium tabular-nums leading-none",
                    active ? item.activeBadgeClass : item.badgeClass
                  )}
                >
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Unified directory card with integrated search toolbar */}
      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        {/* Clean integrated search header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-4 py-3 border-b border-border/70 bg-muted/20">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, email, or department..."
              aria-label="Search team"
              className="h-9 pl-9 pr-8 rounded-lg bg-background/80 border-border/80 shadow-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeStatusLabel && (
              <button
                type="button"
                onClick={() => setStatusFilter("all")}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted transition-colors"
              >
                <span>{activeStatusLabel}</span>
                <X className="size-3 text-muted-foreground" />
              </button>
            )}
            {!loading && totalCount > 0 && (
              <span className="text-xs font-mono tabular-nums text-muted-foreground px-1">
                {filtered.length === totalCount
                  ? `${totalCount} members`
                  : `${filtered.length} of ${totalCount}`}
              </span>
            )}
          </div>
        </div>

        {/* Empty state */}
        {!loading && filtered.length === 0 && (
          <div className="px-6 py-14 text-center flex flex-col items-center gap-2.5">
            <p className="text-sm font-medium text-foreground">
              No team members found
            </p>
            <p className="text-xs text-muted-foreground max-w-xs">
              {hasActiveFilters
                ? "Try adjusting your search or clearing the active status filter."
                : "No team members are available for this organization yet."}
            </p>
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  setStatusFilter("all");
                }}
                className="mt-1"
              >
                Clear filters
              </Button>
            )}
          </div>
        )}

        {/* Mobile / Tablet clean list view */}
        {(loading || filtered.length > 0) && (
          <div className="lg:hidden divide-y divide-border/60">
            {loading
              ? [1, 2, 3, 4, 5].map((row) => (
                  <div key={row} className="p-4 flex items-start gap-3">
                    <Skeleton className="size-10 rounded-full shrink-0" />
                    <div className="flex-1 min-w-0 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-col gap-1.5">
                          <Skeleton className="h-4 w-32" />
                          <Skeleton className="h-3 w-44" />
                        </div>
                        <Skeleton className="h-4 w-10" />
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <Skeleton className="h-5 w-16 rounded-full" />
                        <Skeleton className="h-7 w-32 rounded-md" />
                      </div>
                    </div>
                  </div>
                ))
              : filtered.map((m) => {
                  const stat = monthlyStats[m.id];
                  const daysPresent = stat?.daysPresent ?? 0;
                  const totalMs = stat?.totalMs ?? 0;
                  const checkTime = formatCheckTime(m.lastCheckTime);
                  const hasMeta = Boolean(
                    m.lastOfficeName ||
                      checkTime ||
                      typeof m.lastDistanceMeters === "number"
                  );

                  return (
                    <div
                      key={m.id}
                      className="px-4 py-3.5 flex flex-col gap-2.5 hover:bg-muted/25 transition-colors"
                    >
                      {/* Top clickable row: avatar + identity + monthly count */}
                      <button
                        type="button"
                        onClick={() => openMemberDetails(m.id)}
                        className="w-full flex items-center gap-3 text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded-lg"
                      >
                        <div className="relative shrink-0">
                          <div
                            className={cn(
                              "size-10 rounded-full border text-xs font-semibold flex items-center justify-center",
                              AVATAR_STYLES[m.currentStatus]
                            )}
                          >
                            {m.initials}
                          </div>
                          <span
                            className={cn(
                              "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full",
                              STATUS_DOT_STYLES[m.currentStatus]
                            )}
                            aria-hidden
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                            {m.name}
                          </span>
                          <p className="text-xs text-muted-foreground truncate mt-0.5">
                            {m.department} · {m.email}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 pl-2">
                          <div className="text-right leading-tight">
                            <div className="text-xs font-semibold font-mono tabular-nums text-foreground">
                              {daysPresent} {daysPresent === 1 ? "day" : "days"}
                            </div>
                            <div className="text-[10px] font-mono tabular-nums text-muted-foreground mt-0.5">
                              {totalMs > 0
                                ? formatDurationMs(totalMs)
                                : shortMonthLabel}
                            </div>
                          </div>
                          <ChevronRight className="size-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </button>

                      {/* Bottom compact controls & meta */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pl-[52px]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <MemberStatusBadge status={m.currentStatus} />
                          <Select
                            items={[
                              {
                                value: "project_manager",
                                label: "Project Manager",
                              },
                              { value: "developer", label: "Developer" },
                            ]}
                            value={m.appRole}
                            disabled={updatingId === m.id}
                            onValueChange={(value) => {
                              if (
                                value === "project_manager" ||
                                value === "developer"
                              ) {
                                void handleRoleChange(m.id, value);
                              }
                            }}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`Access role for ${m.name}`}
                              className="h-6 w-auto min-w-[122px] gap-1.5 rounded-full border-border/80 bg-muted/40 px-2.5 text-[11px] font-medium hover:bg-muted"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent align="start">
                              <SelectItem value="project_manager">
                                Project Manager
                              </SelectItem>
                              <SelectItem value="developer">
                                Developer
                              </SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {hasMeta && (
                          <div className="flex items-center gap-2.5 text-[11px] text-muted-foreground font-mono tabular-nums">
                            {m.lastOfficeName && (
                              <span className="inline-flex items-center gap-1 max-w-[130px] truncate">
                                <MapPin className="size-3 shrink-0" />
                                <span className="truncate">
                                  {m.lastOfficeName}
                                </span>
                              </span>
                            )}
                            {checkTime && (
                              <span className="inline-flex items-center gap-1 shrink-0">
                                <Clock className="size-3 shrink-0" />
                                {checkTime}
                              </span>
                            )}
                            {typeof m.lastDistanceMeters === "number" && (
                              <span className="shrink-0">
                                {formatDistance(m.lastDistanceMeters)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
          </div>
        )}

        {/* Desktop clean table view */}
        {(loading || filtered.length > 0) && (
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-border/70 bg-muted/15 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="text-left px-5 py-2.5 font-medium">
                    Member
                  </th>
                  <th scope="col" className="text-left px-4 py-2.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="text-left px-4 py-2.5 font-medium">
                    Access role
                  </th>
                  <th scope="col" className="text-left px-4 py-2.5 font-medium">
                    Department
                  </th>
                  <th scope="col" className="text-left px-4 py-2.5 font-medium">
                    Present ({shortMonthLabel})
                  </th>
                  <th scope="col" className="text-left px-4 py-2.5 font-medium">
                    Last seen
                  </th>
                  <th scope="col" className="text-right px-4 py-2.5 font-medium">
                    Distance
                  </th>
                  <th scope="col" className="text-right px-5 py-2.5 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {loading
                  ? [1, 2, 3, 4, 5].map((row) => (
                      <tr key={row}>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Skeleton className="size-9 rounded-full shrink-0" />
                            <div className="flex flex-col gap-1.5">
                              <Skeleton className="h-4 w-32" />
                              <Skeleton className="h-3 w-40" />
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <Skeleton className="h-5 w-20 rounded-full" />
                        </td>
                        <td className="px-4 py-3.5">
                          <Skeleton className="h-8 w-36 rounded-md" />
                        </td>
                        <td className="px-4 py-3.5">
                          <Skeleton className="h-4 w-24" />
                        </td>
                        <td className="px-4 py-3.5">
                          <Skeleton className="h-4 w-16" />
                        </td>
                        <td className="px-4 py-3.5">
                          <Skeleton className="h-4 w-28" />
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <Skeleton className="h-4 w-12 ml-auto" />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <Skeleton className="h-7 w-7 ml-auto rounded-md" />
                        </td>
                      </tr>
                    ))
                  : filtered.map((m) => {
                      const stat = monthlyStats[m.id];
                      const daysPresent = stat?.daysPresent ?? 0;
                      const totalMs = stat?.totalMs ?? 0;
                      const checkTime = formatCheckTime(m.lastCheckTime);

                      return (
                        <tr
                          key={m.id}
                          className="group hover:bg-muted/35 transition-colors"
                        >
                          <td className="px-5 py-3.5">
                            <button
                              type="button"
                              onClick={() => openMemberDetails(m.id)}
                              className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 rounded-md"
                            >
                              <div className="relative shrink-0">
                                <div
                                  className={cn(
                                    "size-9 rounded-full border text-xs font-semibold flex items-center justify-center",
                                    AVATAR_STYLES[m.currentStatus]
                                  )}
                                >
                                  {m.initials}
                                </div>
                                <span
                                  className={cn(
                                    "absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full",
                                    STATUS_DOT_STYLES[m.currentStatus]
                                  )}
                                  aria-hidden
                                />
                              </div>
                              <div className="flex flex-col leading-tight min-w-0">
                                <span className="font-medium text-foreground group-hover:text-primary transition-colors truncate">
                                  {m.name}
                                </span>
                                <span className="text-xs text-muted-foreground mt-0.5 truncate">
                                  {m.email}
                                </span>
                              </div>
                            </button>
                          </td>
                          <td className="px-4 py-3.5">
                            <MemberStatusBadge status={m.currentStatus} />
                          </td>
                          <td className="px-4 py-3.5">
                            <Select
                              items={[
                                {
                                  value: "project_manager",
                                  label: "Project Manager",
                                },
                                { value: "developer", label: "Developer" },
                              ]}
                              value={m.appRole}
                              disabled={updatingId === m.id}
                              onValueChange={(value) => {
                                if (
                                  value === "project_manager" ||
                                  value === "developer"
                                ) {
                                  void handleRoleChange(m.id, value);
                                }
                              }}
                            >
                              <SelectTrigger
                                size="sm"
                                aria-label={`Access role for ${m.name}`}
                                className="w-36 font-medium bg-background/60 border-border/80"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent align="start">
                                <SelectItem value="project_manager">
                                  Project Manager
                                </SelectItem>
                                <SelectItem value="developer">
                                  Developer
                                </SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="px-4 py-3.5 text-muted-foreground text-[13px]">
                            {m.department}
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            <div className="flex flex-col leading-tight">
                              <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                                {daysPresent}{" "}
                                {daysPresent === 1 ? "day" : "days"}
                              </span>
                              {totalMs > 0 && (
                                <span className="font-mono text-[10px] tabular-nums text-muted-foreground mt-0.5">
                                  {formatDurationMs(totalMs)}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 whitespace-nowrap">
                            {m.lastOfficeName || checkTime ? (
                              <div className="flex flex-col leading-tight">
                                <span className="text-[13px] text-foreground">
                                  {m.lastOfficeName ?? "—"}
                                </span>
                                {checkTime && (
                                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground mt-0.5">
                                    {checkTime}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3.5 font-mono text-xs tabular-nums text-right text-muted-foreground">
                            {typeof m.lastDistanceMeters === "number"
                              ? formatDistance(m.lastDistanceMeters)
                              : "—"}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    aria-label={`Actions for ${m.name}`}
                                    className="text-muted-foreground hover:text-foreground"
                                  />
                                }
                              >
                                <MoreHorizontal className="size-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent
                                align="end"
                                className="w-40"
                              >
                                <DropdownMenuGroup>
                                  <DropdownMenuLabel className="font-mono text-[10px] uppercase tracking-wider">
                                    {m.name}
                                  </DropdownMenuLabel>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onClick={() => openMemberDetails(m.id)}
                                  >
                                    <FileText className="size-3.5" />
                                    Details
                                  </DropdownMenuItem>
                                </DropdownMenuGroup>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
