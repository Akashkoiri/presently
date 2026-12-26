"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Download,
  FileText,
  Lock,
  MoreHorizontal,
  RefreshCw,
  Search,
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
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMemberDetail(memberId) }),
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
          (m.lastOfficeName ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [teamRes.data, query, statusFilter]);

  const counts = useMemo(() => {
    const team = teamRes.data?.team ?? [];
    return {
      in_office: team.filter((m) => m.currentStatus === "in_office").length,
      clocked_out: team.filter((m) => m.currentStatus === "clocked_out").length,
      pending: team.filter((m) => m.currentStatus === "pending").length,
    };
  }, [teamRes.data]);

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

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Team
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Live presence status, monthly attendance counts, and access roles.
          </p>
        </div>

        {/* Month selector & payroll export */}
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <MonthPicker
            value={selectedMonth}
            maxMonth={currentMonth}
            onChange={setSelectedMonth}
            ariaLabel="Report month"
          />
          <a
            href={`/api/exports/payroll?month=${encodeURIComponent(selectedMonth)}&format=csv`}
            className="inline-flex h-9 items-center gap-1.5 border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            <Download className="size-3.5" />
            Payroll CSV
          </a>
        </div>
      </div>

      {displayError && (
        <div
          role="alert"
          className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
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

      {/* Status summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-border/80 bg-card shadow-xs px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            In office
          </span>
          {loading ? (
            <Skeleton className="h-6 w-10 mt-1" />
          ) : (
            <span className="text-lg font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {counts.in_office}
            </span>
          )}
        </div>
        <div className="rounded-lg border border-border/80 bg-card shadow-xs px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Checked out
          </span>
          {loading ? (
            <Skeleton className="h-6 w-10 mt-1" />
          ) : (
            <span className="text-lg font-semibold font-mono tabular-nums text-foreground">
              {counts.clocked_out}
            </span>
          )}
        </div>
        <div className="rounded-lg border border-border/80 bg-card shadow-xs px-4 py-3.5">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Pending
          </span>
          {loading ? (
            <Skeleton className="h-6 w-10 mt-1" />
          ) : (
            <span className="text-lg font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400">
              {counts.pending}
            </span>
          )}
        </div>
      </div>

      {/* Toolbar */}
      <div className="rounded-lg border border-border/80 bg-card shadow-xs p-3 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, role, or department..."
            aria-label="Search team"
            className="pl-8"
          />
        </div>
        <Select
          items={[
            { value: "all", label: "All statuses" },
            { value: "in_office", label: "In office" },
            { value: "clocked_out", label: "Checked out" },
            { value: "pending", label: "Pending" },
          ]}
          value={statusFilter}
          onValueChange={(value) => {
            if (typeof value === "string") setStatusFilter(value);
          }}
        >
          <SelectTrigger aria-label="Filter by status" className="sm:w-44 shrink-0">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="in_office">In office</SelectItem>
            <SelectItem value="clocked_out">Checked out</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Team table */}
      <div className="rounded-lg border border-border/80 bg-card shadow-xs overflow-hidden">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="team-caption"
          className="responsive-table-region"
          onScroll={(e) => {
            e.currentTarget.dataset.scrolledX =
              e.currentTarget.scrollLeft > 0 ? "true" : "false";
          }}
        >
          <table className="responsive-table">
            <caption id="team-caption" className="sr-only">
              Live team presence status, monthly attendance for{" "}
              {formatMonthLabel(selectedMonth)}, and access roles
            </caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Access role</th>
                <th scope="col">Department</th>
                <th scope="col">Status</th>
                <th scope="col">Present ({formatMonthLabel(selectedMonth).split(" ")[0].slice(0, 3)})</th>
                <th scope="col">Last office</th>
                <th scope="col">Last check</th>
                <th scope="col" className="text-right">
                  Distance
                </th>
                <th scope="col" className="text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [1, 2, 3, 4, 5].map((row) => (
                  <tr key={row}>
                    <th scope="row">
                      <div className="flex items-center gap-2.5">
                        <Skeleton className="size-7 shrink-0" />
                        <div className="flex flex-col gap-1.5">
                          <Skeleton className="h-4 w-28" />
                          <Skeleton className="h-3 w-36" />
                        </div>
                      </div>
                    </th>
                    <td data-label="Access role">
                      <Skeleton className="h-8 w-32" />
                    </td>
                    <td data-label="Department">
                      <Skeleton className="h-4 w-20" />
                    </td>
                    <td data-label="Status">
                      <Skeleton className="h-5 w-16" />
                    </td>
                    <td data-label="Present">
                      <Skeleton className="h-4 w-16" />
                    </td>
                    <td data-label="Last office">
                      <Skeleton className="h-4 w-24" />
                    </td>
                    <td data-label="Last check">
                      <Skeleton className="h-4 w-12" />
                    </td>
                    <td data-label="Distance" className="text-right">
                      <Skeleton className="h-4 w-12 ml-auto" />
                    </td>
                    <td data-label="Actions" className="text-right">
                      <Skeleton className="h-7 w-7 ml-auto" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="text-center py-10 text-muted-foreground"
                  >
                    No team members match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const stat = monthlyStats[m.id];
                  const daysPresent = stat?.daysPresent ?? 0;
                  const totalMs = stat?.totalMs ?? 0;
                  return (
                    <tr key={m.id}>
                      <th scope="row">
                        <div className="flex items-center gap-2.5">
                          <div className="size-7 bg-secondary border border-border text-[11px] font-mono font-medium flex items-center justify-center shrink-0">
                            {m.initials}
                          </div>
                          <div className="flex flex-col leading-tight">
                            <span className="font-medium text-foreground">
                              {m.name}
                            </span>
                            <span className="text-xs text-muted-foreground font-normal">
                              {m.email}
                            </span>
                          </div>
                        </div>
                      </th>
                      <td data-label="Access role">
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
                            className="w-36 font-medium"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent align="start">
                            <SelectItem value="project_manager">
                              Project Manager
                            </SelectItem>
                            <SelectItem value="developer">Developer</SelectItem>
                          </SelectContent>
                        </Select>
                      </td>
                      <td
                        data-label="Department"
                        className="text-muted-foreground"
                      >
                        {m.department}
                      </td>
                      <td data-label="Status">
                        <MemberStatusBadge status={m.currentStatus} />
                      </td>
                      <td data-label="Present" className="whitespace-nowrap">
                        <div className="flex flex-col leading-tight">
                          <span className="font-mono text-xs font-medium tabular-nums text-foreground">
                            {daysPresent} {daysPresent === 1 ? "day" : "days"}
                          </span>
                          {totalMs > 0 && (
                            <span className="font-mono text-[10px] tabular-nums text-muted-foreground mt-0.5">
                              {formatDurationMs(totalMs)}
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Last office" className="text-foreground">
                        {m.lastOfficeName ?? "—"}
                      </td>
                      <td
                        data-label="Last check"
                        className="font-mono text-xs tabular-nums text-muted-foreground"
                      >
                        {m.lastCheckTime
                          ? new Date(m.lastCheckTime).toLocaleTimeString(
                              undefined,
                              {
                                hour: "2-digit",
                                minute: "2-digit",
                                hour12: false,
                              }
                            )
                          : "—"}
                      </td>
                      <td
                        data-label="Distance"
                        className="font-mono text-xs tabular-nums text-right"
                      >
                        {typeof m.lastDistanceMeters === "number"
                          ? formatDistance(m.lastDistanceMeters)
                          : "—"}
                      </td>
                      <td data-label="Actions" className="text-right">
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
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
