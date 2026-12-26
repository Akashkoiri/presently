"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { GeofenceRadar } from "@/components/geofence-radar";
import { VerificationBadge } from "@/components/status-badge";
import {
  fetchActiveSession,
  fetchOffices,
  fetchPassRate,
  fetchRecentActivity,
  fetchTeamMetrics,
  fetchWeeklyHours,
  queryKeys,
  STALE_TIMES,
} from "@/lib/queries";
import {
  formatDistance,
  formatDuration,
  formatDurationCompact,
  offsetCoordinate,
  validateLocationAgainstOffice,
} from "@/lib/geo";
import { captureAccuratePosition } from "@/lib/geolocation";
import type { CheckType, GeoPoint } from "@/lib/types";
import { cn } from "@/lib/utils";

type SimPreset = "inside" | "edge" | "outside" | "low_accuracy";

export function CheckInDesk() {
  const queryClient = useQueryClient();
  const [selectedOfficeId, setSelectedOfficeId] = useState<string>("");

  // Each data slice fetches independently via React Query and renders immediately when ready.
  const officesRes = useQuery({
    queryKey: queryKeys.offices,
    queryFn: ({ signal }) => fetchOffices(signal),
    staleTime: STALE_TIMES.offices,
  });

  const activeSessionRes = useQuery({
    queryKey: queryKeys.activeSession,
    queryFn: ({ signal }) => fetchActiveSession(signal),
    staleTime: STALE_TIMES.activeSession,
  });

  const teamMetricsRes = useQuery({
    queryKey: queryKeys.teamMetrics,
    queryFn: ({ signal }) => fetchTeamMetrics(signal),
    staleTime: STALE_TIMES.teamMetrics,
  });

  const weeklyHoursRes = useQuery({
    queryKey: queryKeys.weeklyHours,
    queryFn: ({ signal }) => fetchWeeklyHours(signal),
    staleTime: STALE_TIMES.weeklyHours,
  });

  const passRateRes = useQuery({
    queryKey: queryKeys.passRate,
    queryFn: ({ signal }) => fetchPassRate(signal),
    staleTime: STALE_TIMES.passRate,
  });

  const recentActivityRes = useQuery({
    queryKey: queryKeys.recentActivity,
    queryFn: ({ signal }) => fetchRecentActivity(signal),
    staleTime: STALE_TIMES.recentActivity,
  });

  const offices = officesRes.data;
  const activeSession = activeSessionRes.data ?? null;

  // Derive the active office without calling setState inside an effect.
  const effectiveOfficeId = useMemo(() => {
    if (!offices || offices.length === 0) return "";
    if (selectedOfficeId && offices.some((s) => s.id === selectedOfficeId)) {
      return selectedOfficeId;
    }
    return (
      activeSession?.officeId ??
      offices.find((s) => s.isDefault)?.id ??
      offices[0]?.id ??
      ""
    );
  }, [offices, selectedOfficeId, activeSession?.officeId]);

  const [point, setPoint] = useState<GeoPoint | null>(null);
  const [source, setSource] = useState<"gps" | "simulated" | null>(null);
  const [locating, setLocating] = useState(false);
  const [liveAccuracy, setLiveAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const cancelCaptureRef = useRef<(() => void) | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    title: string;
    detail: string;
  } | null>(null);

  const [showSim, setShowSim] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    const initTimer = window.setTimeout(() => setNowMs(Date.now()), 0);
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(id);
      cancelCaptureRef.current?.();
      cancelCaptureRef.current = null;
    };
  }, []);

  const selectedOffice = useMemo(
    () => offices?.find((s) => s.id === effectiveOfficeId) ?? null,
    [offices, effectiveOfficeId]
  );

  const validation = useMemo(() => {
    if (!selectedOffice || !point) return null;
    return validateLocationAgainstOffice(point, selectedOffice);
  }, [selectedOffice, point]);

  const activeSessionElapsedMs =
    activeSession && nowMs
      ? Math.max(0, nowMs - new Date(activeSession.timestamp).getTime())
      : 0;

  const captureGpsLocation = () => {
    cancelCaptureRef.current?.();
    cancelCaptureRef.current = null;
    setGeoError(null);
    setFeedback(null);
    setLiveAccuracy(null);
    setLocating(true);

    cancelCaptureRef.current = captureAccuratePosition({
      targetAccuracyMeters: selectedOffice?.maxAccuracyMeters ?? 100,
      maxWaitMs: 10000,
      settleMs: 2000,
      onUpdate: (best) => {
        setLiveAccuracy(Math.round(best.accuracyMeters));
        setPoint(best);
        setSource("gps");
      },
      onComplete: (best) => {
        cancelCaptureRef.current = null;
        setPoint(best);
        setSource("gps");
        setLiveAccuracy(null);
        setLocating(false);
      },
      onError: (code) => {
        cancelCaptureRef.current = null;
        setLiveAccuracy(null);
        setLocating(false);
        if (code === "unsupported") {
          setGeoError(
            "Geolocation is not supported in this browser. Open this app in Chrome or Safari on your smartphone, or use Test mode."
          );
        } else if (code === "insecure") {
          setGeoError(
            "Smartphone GPS requires HTTPS. Open this app over https:// so your browser can access precise location."
          );
        } else if (code === "denied") {
          setGeoError(
            "Location permission was denied. Allow Precise Location for this site in your browser settings, then try again."
          );
        } else if (code === "unavailable") {
          setGeoError(
            "Unable to determine a GPS fix right now. Ensure Location Services are on and move near a window or outdoors."
          );
        } else {
          setGeoError(
            "GPS signal timed out. Make sure Location Services and Precise Location are enabled on your phone, then retry."
          );
        }
        setShowSim(true);
      },
    });
  };

  const handleSimulatedPointChange = (next: GeoPoint) => {
    cancelCaptureRef.current?.();
    cancelCaptureRef.current = null;
    setLocating(false);
    setLiveAccuracy(null);
    setGeoError(null);
    setFeedback(null);
    setPoint(next);
    setSource("simulated");
  };

  const applySimulatedPreset = (preset: SimPreset) => {
    if (!selectedOffice) return;
    setGeoError(null);
    setFeedback(null);

    let distance = 22;
    let accuracy = 9;
    let bearing = 42;

    if (preset === "inside") {
      distance = Math.round(selectedOffice.radiusMeters * 0.18);
      accuracy = 9;
      bearing = 35;
    } else if (preset === "edge") {
      distance = Math.round(selectedOffice.radiusMeters * 0.88);
      accuracy = 12;
      bearing = 128;
    } else if (preset === "outside") {
      distance = selectedOffice.radiusMeters + 260;
      accuracy = 14;
      bearing = 64;
    } else if (preset === "low_accuracy") {
      distance = Math.round(selectedOffice.radiusMeters * 0.4);
      accuracy = selectedOffice.maxAccuracyMeters + 65;
      bearing = 210;
    }

    const coords = offsetCoordinate(
      selectedOffice.lat,
      selectedOffice.lng,
      distance,
      bearing
    );
    setPoint({
      lat: coords.lat,
      lng: coords.lng,
      accuracyMeters: accuracy,
    });
    setSource("simulated");
  };

  const handleCheck = async (type: CheckType) => {
    if (!selectedOffice || !point || validation?.status !== "verified") return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/attendance/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          officeId: selectedOffice.id,
          type,
          lat: point.lat,
          lng: point.lng,
          accuracyMeters: point.accuracyMeters,
          source: source ?? "gps",
        }),
      });

      const json = await res.json();
      if (!res.ok && res.status !== 422) {
        throw new Error(json.error || "Unable to record attendance.");
      }

      if (json.accepted) {
        setFeedback({
          kind: "success",
          title:
            type === "check_in"
              ? `Checked in at ${selectedOffice.name}`
              : `Checked out from ${selectedOffice.name}`,
          detail: json.validation.reason,
        });
      } else {
        setFeedback({
          kind: "error",
          title: "Attendance blocked",
          detail: json.validation?.reason ?? json.error,
        });
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.activeSession }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
        queryClient.invalidateQueries({ queryKey: queryKeys.weeklyHours }),
        queryClient.invalidateQueries({ queryKey: queryKeys.passRate }),
        queryClient.invalidateQueries({ queryKey: queryKeys.recentActivity }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
        queryClient.invalidateQueries({ queryKey: queryKeys.team }),
        queryClient.invalidateQueries({ queryKey: queryKeys.officeStats }),
      ]);
    } catch (err) {
      setFeedback({
        kind: "error",
        title: "Validation failed",
        detail: err instanceof Error ? err.message : "Network error.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const todayDateStr = nowMs
    ? new Date(nowMs).toLocaleDateString(undefined, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "";

  const isClockedIn = Boolean(activeSession);
  const nextAction: CheckType = isClockedIn ? "check_out" : "check_in";

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
      {/* Top quiet KPI strip — each card loads and resolves independently */}
      <section
        aria-label="Daily attendance summary"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        {/* KPI 1: Your status */}
        <div className="px-4 py-3.5 rounded-lg bg-card border border-border/80 shadow-xs">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Your status
          </p>
          {activeSessionRes.isPending ? (
            <div className="flex flex-col gap-1.5 pt-0.5" aria-busy="true">
              <Skeleton className="h-5 w-28" />
              <Skeleton className="h-3.5 w-36" />
            </div>
          ) : activeSessionRes.isError ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void activeSessionRes.refetch()}
              className="text-red-700 dark:text-red-400 px-0 h-auto mt-0.5"
            >
              <RefreshCw className="size-3" /> Retry status
            </Button>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "size-2 shrink-0",
                    isClockedIn ? "bg-emerald-600 status-dot-live" : "bg-zinc-400"
                  )}
                  aria-hidden
                />
                <span className="text-base font-semibold tracking-tight text-foreground">
                  {isClockedIn ? "On shift" : "Checked out"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1 font-mono tabular-nums truncate">
                {isClockedIn && activeSession
                  ? `${formatDuration(activeSessionElapsedMs)} elapsed`
                  : todayDateStr || "Ready to check in"}
              </p>
            </>
          )}
        </div>

        {/* KPI 2: Team in office */}
        <div className="px-4 py-3.5 rounded-lg bg-card border border-border/80 shadow-xs">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Team in office
          </p>
          {teamMetricsRes.isPending ? (
            <div className="flex flex-col gap-1.5 pt-0.5" aria-busy="true">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-3.5 w-32" />
            </div>
          ) : teamMetricsRes.isError || !teamMetricsRes.data ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void teamMetricsRes.refetch()}
              className="text-red-700 dark:text-red-400 px-0 h-auto mt-0.5"
            >
              <RefreshCw className="size-3" /> Retry metrics
            </Button>
          ) : (
            <>
              <p className="text-base font-semibold font-mono tabular-nums text-foreground">
                {teamMetricsRes.data.inOfficeCount}{" "}
                <span className="text-muted-foreground font-normal text-sm">
                  / {teamMetricsRes.data.totalTeamCount}
                </span>
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Across {teamMetricsRes.data.officeCount} active offices
              </p>
            </>
          )}
        </div>

        {/* KPI 3: Weekly hours */}
        <div className="px-4 py-3.5 rounded-lg bg-card border border-border/80 shadow-xs">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Weekly hours
          </p>
          {weeklyHoursRes.isPending ? (
            <div className="flex flex-col gap-1.5 pt-0.5" aria-busy="true">
              <Skeleton className="h-5 w-20" />
              <Skeleton className="h-3.5 w-28" />
            </div>
          ) : weeklyHoursRes.isError || weeklyHoursRes.data === undefined ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void weeklyHoursRes.refetch()}
              className="text-red-700 dark:text-red-400 px-0 h-auto mt-0.5"
            >
              <RefreshCw className="size-3" /> Retry hours
            </Button>
          ) : (
            <>
              <p className="text-base font-semibold font-mono tabular-nums text-foreground">
                {formatDurationCompact(weeklyHoursRes.data)}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                Last 7 rolling days
              </p>
            </>
          )}
        </div>

        {/* KPI 4: Geofence pass rate */}
        <div className="px-4 py-3.5 rounded-lg bg-card border border-border/80 shadow-xs">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Geofence pass rate
          </p>
          {passRateRes.isPending ? (
            <div className="flex flex-col gap-1.5 pt-0.5" aria-busy="true">
              <Skeleton className="h-5 w-14" />
              <Skeleton className="h-3.5 w-36" />
            </div>
          ) : passRateRes.isError || !passRateRes.data ? (
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void passRateRes.refetch()}
              className="text-red-700 dark:text-red-400 px-0 h-auto mt-0.5"
            >
              <RefreshCw className="size-3" /> Retry pass rate
            </Button>
          ) : (
            <>
              <p className="text-base font-semibold font-mono tabular-nums text-foreground">
                {passRateRes.data.verificationRate}%
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {passRateRes.data.flaggedTodayCount > 0
                  ? `${passRateRes.data.flaggedTodayCount} flagged today`
                  : "No flagged attempts today"}
              </p>
            </>
          )}
        </div>
      </section>

      {/* Main two-column operational desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* LEFT COLUMN: Action & location validation controls */}
        <div className="min-w-0 lg:col-span-6 flex flex-col gap-4">
          <section className="rounded-lg border border-border/80 bg-card shadow-xs h-full flex flex-col min-w-0 overflow-hidden">
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                  {todayDateStr || "Today"}
                </p>
                {activeSessionRes.isPending ? (
                  <Skeleton className="h-6 w-52 mt-1" />
                ) : (
                  <h2 className="text-lg font-semibold tracking-tight text-foreground mt-0.5">
                    {isClockedIn
                      ? `Active shift at ${activeSession?.officeName}`
                      : "Record your attendance"}
                  </h2>
                )}
              </div>
              {isClockedIn && activeSession && (
                <div className="text-right shrink-0">
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    Since
                  </span>
                  <span className="font-mono text-sm font-medium tabular-nums text-emerald-700">
                    {new Date(activeSession.timestamp).toLocaleTimeString(
                      undefined,
                      { hour: "2-digit", minute: "2-digit", hour12: false }
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="p-5 flex flex-col gap-5 flex-1">
              {/* Step 1: Office selector — loads independently from /api/offices */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="office-select"
                    className="text-xs font-medium text-foreground"
                  >
                    Office location
                  </label>
                  <Link
                    href="/offices"
                    className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                  >
                    Manage offices
                  </Link>
                </div>
                {officesRes.isPending ? (
                  <div className="flex flex-col gap-1.5" aria-busy="true">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-3.5 w-2/3" />
                  </div>
                ) : officesRes.isError || !offices ? (
                  <div className="border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200 flex items-center justify-between gap-2">
                    <span>Could not load office locations.</span>
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      onClick={() => void officesRes.refetch()}
                      className="text-red-900 dark:text-red-200 underline underline-offset-2 shrink-0 px-0 h-auto"
                    >
                      <RefreshCw className="size-3" /> Retry
                    </Button>
                  </div>
                ) : (
                  <>
                  <div className="relative min-w-0">
                    <MapPin className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none z-10" />
                    <Select
                      items={offices.map((office) => ({
                        value: office.id,
                        label: `${office.name} (${office.code}) — ${office.radiusMeters} m radius`,
                      }))}
                      value={effectiveOfficeId}
                      onValueChange={(value) => {
                        if (typeof value === "string") {
                          setSelectedOfficeId(value);
                          setFeedback(null);
                        }
                      }}
                    >
                      <SelectTrigger
                        id="office-select"
                        className="pl-8"
                      >
                        <SelectValue placeholder="Select an office" />
                      </SelectTrigger>
                      <SelectContent align="start">
                        {offices.map((office) => (
                          <SelectItem key={office.id} value={office.id}>
                            {office.name} ({office.code}) — {office.radiusMeters} m radius
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                    {selectedOffice && (
                      <p className="text-xs text-muted-foreground">
                        {selectedOffice.address || "No street address provided"}
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* Step 2: Location verification */}
              <div className="flex flex-col gap-2.5 pt-4 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Location check
                  </span>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => setShowSim((v) => !v)}
                    className="font-mono text-[11px] text-muted-foreground hover:text-foreground px-0 h-auto"
                  >
                    <SlidersHorizontal className="size-3" />
                    {showSim ? "Hide test mode" : "Test mode"}
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-primary shrink-0" />
                  <span>One-time GPS check — never tracked in the background.</span>
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={point ? "outline" : "default"}
                    onClick={captureGpsLocation}
                    disabled={locating || !selectedOffice}
                    className="h-9 px-3.5"
                  >
                    {locating ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <LocateFixed className="size-3.5" />
                    )}
                    {point ? "Refresh GPS location" : "Use my current location"}
                    {locating && liveAccuracy !== null
                      ? ` (±${liveAccuracy} m)`
                      : ""}
                  </Button>
                </div>

                {showSim && (
                  <div className="border border-dashed border-border bg-muted/40 p-3 flex flex-col gap-2">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                        Simulate coordinates (desktop testing)
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Click a preset, click anywhere on the map, or drag your location dot to move it.
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!selectedOffice}
                        onClick={() => applySimulatedPreset("inside")}
                        className="h-8 px-2 bg-card hover:border-emerald-600 hover:text-emerald-800 dark:hover:border-emerald-500 dark:hover:text-emerald-300"
                      >
                        Inside zone
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!selectedOffice}
                        onClick={() => applySimulatedPreset("edge")}
                        className="h-8 px-2 bg-card hover:border-emerald-600 hover:text-emerald-800 dark:hover:border-emerald-500 dark:hover:text-emerald-300"
                      >
                        Near edge
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!selectedOffice}
                        onClick={() => applySimulatedPreset("outside")}
                        className="h-8 px-2 bg-card hover:border-red-600 hover:text-red-800 dark:hover:border-red-500 dark:hover:text-red-300"
                      >
                        Outside zone
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!selectedOffice}
                        onClick={() => applySimulatedPreset("low_accuracy")}
                        className="h-8 px-2 bg-card hover:border-amber-600 hover:text-amber-800 dark:hover:border-amber-500 dark:hover:text-amber-300"
                      >
                        Weak GPS
                      </Button>
                    </div>
                  </div>
                )}

                {geoError && (
                  <div
                    role="alert"
                    className="border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900 flex items-start gap-2 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                  >
                    <AlertCircle className="size-3.5 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" />
                    <span>{geoError}</span>
                  </div>
                )}

                {validation && (
                  <div
                    className={cn(
                      "border p-3.5 flex flex-col gap-2",
                      validation.status === "verified" &&
                        "border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/25",
                      validation.status === "rejected" &&
                        "border-red-200 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/25",
                      validation.status === "low_accuracy" &&
                        "border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/25"
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <VerificationBadge status={validation.status} />
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {source === "simulated" ? "Simulated" : "GPS"} · ±
                        {validation.accuracyMeters} m
                      </span>
                    </div>
                    <p className="text-xs text-foreground leading-relaxed">
                      {validation.reason}
                    </p>
                    {validation.status === "low_accuracy" &&
                      validation.accuracyMeters >= 1000 && (
                        <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
                          This looks like a coarse network/IP location rather
                          than GPS. On a smartphone, turn on Precise Location
                          for your browser and move near a window or outdoors.
                        </p>
                      )}
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-border/70 font-mono text-[11px]">
                      <div>
                        <span className="block text-[10px] text-muted-foreground uppercase">
                          Distance
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatDistance(validation.distanceMeters)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-muted-foreground uppercase">
                          Allowed
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatDistance(validation.radiusMeters)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] text-muted-foreground uppercase">
                          Accuracy
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          ±{validation.accuracyMeters} m
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Step 3: Submit */}
              <div className="flex flex-col gap-3 pt-4 border-t border-border mt-auto">
                <Button
                  type="button"
                  size="lg"
                  disabled={
                    !point ||
                    !selectedOffice ||
                    submitting ||
                    activeSessionRes.isPending ||
                    activeSessionRes.isError ||
                    validation?.status !== "verified"
                  }
                  onClick={() => handleCheck(nextAction)}
                  variant={
                    validation && validation.status !== "verified"
                      ? "outline"
                      : "default"
                  }
                  className={cn(
                    "w-full min-h-10 h-auto py-2.5 px-4 text-[13px] font-medium whitespace-normal text-center leading-snug disabled:opacity-50 disabled:cursor-not-allowed disabled:select-none",
                    validation?.status === "rejected" &&
                      "border-red-200 text-red-700 disabled:opacity-55 dark:border-red-800/70 dark:bg-red-950/25 dark:text-red-300 dark:disabled:opacity-55",
                    validation?.status === "low_accuracy" &&
                      "border-amber-200 text-amber-800 disabled:opacity-55 dark:border-amber-800/70 dark:bg-amber-950/25 dark:text-amber-300 dark:disabled:opacity-55"
                  )}
                >
                  {submitting ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : isClockedIn ? (
                    <LogOut className="size-4" />
                  ) : (
                    <LogIn className="size-4" />
                  )}
                  {!point
                    ? "Verify location to continue"
                    : validation?.status === "verified"
                      ? activeSessionRes.isPending
                        ? "Checking active shift..."
                        : isClockedIn
                          ? "Check out now"
                          : "Check in now"
                      : validation?.status === "low_accuracy"
                        ? "GPS accuracy too low — cannot mark attendance"
                        : "Outside office boundary — cannot mark attendance"}
                </Button>

                {feedback && (
                  <div
                    role="status"
                    className={cn(
                      "border px-3.5 py-2.5 text-xs flex items-start gap-2.5",
                      feedback.kind === "success"
                        ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200"
                        : "border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
                    )}
                  >
                    {feedback.kind === "success" ? (
                      <CheckCircle2 className="size-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
                    ) : (
                      <AlertCircle className="size-4 shrink-0 mt-0.5 text-red-700 dark:text-red-400" />
                    )}
                    <div>
                      <p className="font-medium">{feedback.title}</p>
                      <p className="opacity-85 mt-0.5">{feedback.detail}</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* RIGHT COLUMN: Geofence radar — loads independently with offices */}
        <div className="min-w-0 lg:col-span-6 flex flex-col gap-6">
          {officesRes.isPending ? (
            <div
              aria-busy="true"
              className="border border-border bg-card h-full min-h-[380px] p-5 flex flex-col gap-4"
            >
              <div className="flex items-center justify-between">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-4 w-20" />
              </div>
              <Skeleton className="flex-1 w-full min-h-[280px]" />
              <div className="flex items-center justify-between">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-3.5 w-24" />
              </div>
            </div>
          ) : (
            <GeofenceRadar
              office={selectedOffice}
              point={point}
              validation={validation}
              source={source}
              interactive={showSim}
              onPointChange={handleSimulatedPointChange}
            />
          )}
        </div>
      </div>

      {/* Full-width recent activity ledger — loads independently */}
      <section className="w-full rounded-lg border border-border/80 bg-card shadow-xs overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <h3 className="text-xs font-mono uppercase tracking-[0.06em] text-muted-foreground">
            Recent check-in activity
          </h3>
          <Link
            href="/history"
            className="inline-flex items-center gap-1 text-xs font-medium text-foreground hover:text-primary transition-colors"
          >
            Full log <ArrowRight className="size-3" />
          </Link>
        </div>

        {recentActivityRes.isPending ? (
          <ul className="divide-y divide-border" aria-busy="true">
            {[1, 2, 3, 4, 5].map((row) => (
              <li
                key={row}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-8" />
                  </div>
                  <Skeleton className="h-3.5 w-48" />
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <Skeleton className="h-5 w-16" />
                  <Skeleton className="h-3.5 w-12" />
                </div>
              </li>
            ))}
          </ul>
        ) : recentActivityRes.isError ? (
          <div className="px-4 py-6 flex items-center justify-center gap-3 text-xs text-muted-foreground">
            <span>Could not load recent activity.</span>
            <Button
              type="button"
              variant="link"
              size="xs"
              onClick={() => void recentActivityRes.refetch()}
              className="text-foreground hover:text-primary underline underline-offset-2 px-0 h-auto"
            >
              <RefreshCw className="size-3" /> Retry
            </Button>
          </div>
        ) : (recentActivityRes.data?.length ?? 0) === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            No check-in activity recorded yet.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {recentActivityRes.data!.slice(0, 5).map((rec) => (
              <li
                key={rec.id}
                className="px-4 py-3 flex items-center justify-between gap-3 text-[13px] hover:bg-muted/30 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-foreground truncate">
                      {rec.employeeName}
                    </span>
                    <span className="font-mono text-[10px] uppercase text-muted-foreground border border-border px-1 py-px shrink-0">
                      {rec.type === "check_in" ? "IN" : "OUT"}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5 truncate">
                    {rec.officeName} ·{" "}
                    <span className="font-mono tabular-nums">
                      {formatDistance(rec.distanceMeters)}
                    </span>
                    {rec.source === "simulated" && " · simulated"}
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <VerificationBadge status={rec.status} />
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {new Date(rec.timestamp).toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    })}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
