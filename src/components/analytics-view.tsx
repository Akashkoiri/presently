"use client";

import { useState } from "react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  RefreshCw,
  TrendingUp,
  Users,
} from "lucide-react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError, fetchAnalytics, queryKeys } from "@/lib/queries";
import { cn } from "@/lib/utils";

type RangeOption = "7d" | "14d" | "30d";

export function AnalyticsView() {
  const [range, setRange] = useState<RangeOption>("30d");

  const analyticsRes = useQuery({
    queryKey: queryKeys.analytics(range),
    queryFn: ({ signal }) => fetchAnalytics(range, signal),
    staleTime: 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const forbidden =
    analyticsRes.error instanceof ApiError && analyticsRes.error.status === 403;

  if (forbidden) {
    return (
      <div className="p-6 max-w-2xl">
        <div className="border border-border bg-card p-6 flex items-start gap-3">
          <Lock className="size-5 text-muted-foreground shrink-0 mt-0.5" />
          <div>
            <h2 className="text-sm font-semibold">Project Manager Access Required</h2>
            <p className="text-xs text-muted-foreground mt-1">
              Workforce analytics and occupancy insights are restricted to workspace
              Project Managers.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const data = analyticsRes.data;
  if (analyticsRes.isError && !data) {
    return (
      <div className="p-6 max-w-2xl">
        <div className="border border-destructive/30 bg-destructive/5 p-6 flex items-start gap-3">
          <AlertTriangle className="size-5 text-destructive shrink-0 mt-0.5" />
          <div className="flex flex-col gap-3">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Unable to load analytics
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                {analyticsRes.error instanceof Error
                  ? analyticsRes.error.message
                  : "Something went wrong while fetching analytics data."}
              </p>
            </div>
            <div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void analyticsRes.refetch()}
                className="gap-1.5"
              >
                <RefreshCw className="size-3.5" />
                Retry
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const maxDailyPresent = Math.max(
    1,
    ...(data?.dailyTrend.map((d) => d.presentCount) ?? [1])
  );
  const totalSourceChecks =
    (data?.summary.sourceSplit.gps ?? 0) +
    (data?.summary.sourceSplit.qrKiosk ?? 0) +
    (data?.summary.sourceSplit.simulated ?? 0);

  return (
    <div className="p-4 sm:p-6 flex flex-col gap-6 max-w-7xl mx-auto pb-24 md:pb-8">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Actionable Analytics
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {data ? `${data.orgName} · ` : ""}Occupancy patterns, hours, overtime,
            and check-in channel mix.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Analytics time range"
            className="flex items-center border border-border bg-card"
          >
            {(["7d", "14d", "30d"] as RangeOption[]).map((opt) => (
              <button
                key={opt}
                type="button"
                aria-pressed={range === opt}
                onClick={() => setRange(opt)}
                className={cn(
                  "px-3 h-8 text-xs font-mono uppercase transition-colors",
                  range === opt
                    ? "bg-foreground text-background font-medium"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                {opt}
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={() => void analyticsRes.refetch()}
            disabled={analyticsRes.isFetching}
            aria-label="Refresh analytics"
          >
            <RefreshCw
              className={cn("size-3.5", analyticsRes.isFetching && "animate-spin")}
            />
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            label: "Avg daily attendance",
            value: data ? `${data.summary.avgDailyAttendancePct}%` : null,
            sub: data ? `${data.summary.activeNow} / ${data.summary.totalMembers} active now` : "",
            icon: Users,
          },
          {
            label: "Total hours logged",
            value: data ? `${data.summary.totalHours}h` : null,
            sub: data ? `${data.summary.overtimeHours}h overtime` : "",
            icon: Clock,
          },
          {
            label: "Peak occupancy day",
            value: data ? data.summary.peakDayLabel : null,
            sub: data ? `${data.summary.peakDayCount} unique check-ins` : "",
            icon: TrendingUp,
          },
          {
            label: "Avg check-in time",
            value: data ? data.summary.avgCheckInTime : null,
            sub: `${totalSourceChecks} verified events`,
            icon: Building2,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="border border-border bg-card p-4 flex flex-col gap-1.5"
            >
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                <span className="truncate">{kpi.label}</span>
                <Icon className="size-3.5 shrink-0" />
              </div>
              {kpi.value === null ? (
                <Skeleton className="h-7 w-24 mt-1" />
              ) : (
                <p className="text-xl font-semibold font-mono tabular-nums tracking-tight text-foreground truncate">
                  {kpi.value}
                </p>
              )}
              <p className="text-[11px] text-muted-foreground truncate">{kpi.sub}</p>
            </div>
          );
        })}
      </div>

      {/* Actionable insights */}
      {data && data.insights.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <h3 className="text-[11px] font-mono uppercase tracking-[0.1em] text-muted-foreground">
            Actionable Insights
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.insights.map((insight) => (
              <div
                key={insight.id}
                className={cn(
                  "border p-4 bg-card flex items-start gap-3",
                  insight.severity === "warning"
                    ? "border-amber-500/40"
                    : insight.severity === "positive"
                      ? "border-primary/40"
                      : "border-border"
                )}
              >
                {insight.severity === "warning" ? (
                  <AlertTriangle className="size-4 text-amber-500 shrink-0 mt-0.5" />
                ) : insight.severity === "positive" ? (
                  <CheckCircle2 className="size-4 text-primary shrink-0 mt-0.5" />
                ) : (
                  <Info className="size-4 text-muted-foreground shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-foreground">
                      {insight.title}
                    </p>
                    {insight.metric && (
                      <span className="text-[11px] font-mono font-medium px-1.5 py-0.5 bg-muted border border-border">
                        {insight.metric}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    {insight.description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Daily trend + weekday occupancy */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 border border-border bg-card p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold">Daily Attendance Trend</h3>
              <p className="text-xs text-muted-foreground">
                Unique employees checked in per day ({range})
              </p>
            </div>
            <div className="flex items-center gap-3 text-[10px] font-mono uppercase text-muted-foreground">
              <span className="flex items-center gap-1">
                <span className="size-2 bg-primary inline-block" /> Present
              </span>
            </div>
          </div>

          {analyticsRes.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="h-48 flex items-end gap-1 sm:gap-1.5 pt-4 border-b border-border overflow-x-auto">
              {(data?.dailyTrend ?? []).map((day) => {
                const heightPct = Math.max(
                  day.presentCount > 0 ? 10 : 2,
                  (day.presentCount / maxDailyPresent) * 100
                );
                return (
                  <div
                    key={day.dateKey}
                    className="flex-1 min-w-[10px] flex flex-col items-center justify-end h-full group"
                    title={`${day.label}: ${day.presentCount} present · ${day.totalHours}h logged`}
                  >
                    <div
                      className={cn(
                        "w-full transition-[height,background-color] duration-500 ease-out motion-reduce:transition-none",
                        day.presentCount > 0
                          ? "bg-primary/85 group-hover:bg-primary"
                          : "bg-muted"
                      )}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                );
              })}
            </div>
          )}
          {data && data.dailyTrend.length > 0 && (
            <div className="flex items-center justify-between text-[10px] font-mono text-muted-foreground">
              <span>{data.dailyTrend[0].label}</span>
              <span>
                {data.dailyTrend[Math.floor(data.dailyTrend.length / 2)].label}
              </span>
              <span>{data.dailyTrend[data.dailyTrend.length - 1].label}</span>
            </div>
          )}
        </section>

        <section className="border border-border bg-card p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-sm font-semibold">Occupancy by Weekday</h3>
            <p className="text-xs text-muted-foreground">
              Plan hybrid seating & office operations
            </p>
          </div>
          {analyticsRes.isPending ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="flex flex-col gap-3">
              {(data?.weekdayOccupancy ?? []).map((w) => (
                <div key={w.day} className="flex items-center gap-3 text-xs">
                  <span
                    className={cn(
                      "w-8 font-mono uppercase",
                      w.isWorkday ? "text-foreground font-medium" : "text-muted-foreground"
                    )}
                  >
                    {w.day}
                  </span>
                  <div className="flex-1 h-2 bg-muted overflow-hidden">
                    <div
                      className={cn(
                        "h-full transition-[width] duration-500 ease-out motion-reduce:transition-none",
                        w.isWorkday ? "bg-primary" : "bg-muted-foreground/40"
                      )}
                      style={{ width: `${w.occupancyPct}%` }}
                    />
                  </div>
                  <span className="w-10 text-right font-mono tabular-nums text-muted-foreground">
                    {w.occupancyPct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Office Utilization + Channel Mix + Departments */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 border border-border bg-card overflow-hidden">
          <div className="p-4 border-b border-border">
            <h3 className="text-sm font-semibold">Office Utilization</h3>
            <p className="text-xs text-muted-foreground">
              Activity and average check-in distance per configured office
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/40 border-b border-border font-mono uppercase text-[10px] text-muted-foreground">
                <tr>
                  <th className="text-left px-4 py-2.5 font-medium">Office</th>
                  <th className="text-right px-4 py-2.5 font-medium">Active now</th>
                  <th className="text-right px-4 py-2.5 font-medium">Unique staff</th>
                  <th className="text-right px-4 py-2.5 font-medium">Checks</th>
                  <th className="text-right px-4 py-2.5 font-medium">Avg distance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data?.officeUtilization ?? []).map((o) => (
                  <tr key={o.officeId} className="hover:bg-muted/20">
                    <td className="px-4 py-3 font-medium text-foreground">
                      {o.officeName}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {o.activeNow}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {o.uniqueEmployees}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {o.totalChecks}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-muted-foreground">
                      {o.avgDistanceMeters} m / {o.radiusMeters} m
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="border border-border bg-card p-5 flex flex-col gap-4">
          <div>
            <h3 className="text-sm font-semibold">Check-in Channels</h3>
            <p className="text-xs text-muted-foreground">
              Verification method breakdown
            </p>
          </div>
          {data && (
            <div className="flex flex-col gap-3">
              {[
                {
                  label: "Live GPS Geofence",
                  count: data.summary.sourceSplit.gps,
                  color: "bg-primary",
                },
                {
                  label: "Reception QR Kiosk",
                  count: data.summary.sourceSplit.qrKiosk,
                  color: "bg-blue-500",
                },
                {
                  label: "Simulated GPS",
                  count: data.summary.sourceSplit.simulated,
                  color: "bg-amber-500",
                },
              ].map((ch) => {
                const pct =
                  totalSourceChecks > 0
                    ? Math.round((ch.count / totalSourceChecks) * 100)
                    : 0;
                return (
                  <div key={ch.label} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-foreground">{ch.label}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {ch.count} ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 bg-muted overflow-hidden">
                      <div
                        className={cn(
                          "h-full transition-[width] duration-500 ease-out motion-reduce:transition-none",
                          ch.color
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {data && data.departmentBreakdown.length > 0 && (
            <div className="pt-3 mt-1 border-t border-border flex flex-col gap-2">
              <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                By Department
              </p>
              {data.departmentBreakdown.map((dept) => (
                <div
                  key={dept.department}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="text-foreground truncate">
                    {dept.department}{" "}
                    <span className="text-muted-foreground font-mono text-[10px]">
                      ({dept.headcount})
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                    {dept.totalHours}h · {dept.avgAttendancePct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
