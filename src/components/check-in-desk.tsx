"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  LocateFixed,
  LogIn,
  LogOut,
  MapPin,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { GeofenceRadar } from "@/components/geofence-radar";
import { VerificationBadge } from "@/components/status-badge";
import {
  getCached,
  invalidateCache,
  setCached,
} from "@/lib/client-cache";
import {
  formatDistance,
  formatDuration,
  formatDurationCompact,
  offsetCoordinate,
  validateLocationAgainstOffice,
} from "@/lib/geo";
import { captureAccuratePosition } from "@/lib/geolocation";
import type {
  AttendanceRecord,
  CheckType,
  GeofenceOffice,
  GeoPoint,
  TeamMember,
} from "@/lib/types";
import { cn } from "@/lib/utils";

interface BootstrapResponse {
  currentUser: TeamMember;
  offices: GeofenceOffice[];
  activeSession: AttendanceRecord | null;
  todayRecords: AttendanceRecord[];
  recentRecords: AttendanceRecord[];
  metrics: {
    inOfficeCount: number;
    totalTeamCount: number;
    flaggedTodayCount: number;
    verifiedTodayCount: number;
    weeklyMs: number;
    verificationRate: number;
    officeCount: number;
  };
}

type SimPreset = "inside" | "edge" | "outside" | "low_accuracy";

export function CheckInDesk() {
  const cached = getCached<BootstrapResponse>("bootstrap");
  const [data, setData] = useState<BootstrapResponse | null>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedOfficeId, setSelectedOfficeId] = useState<string>(() => {
    if (!cached) return "";
    return (
      cached.activeSession?.officeId ??
      cached.offices.find((s) => s.isDefault)?.id ??
      cached.offices[0]?.id ??
      ""
    );
  });
  const [point, setPoint] = useState<GeoPoint | null>(null);
  const [source, setSource] = useState<"gps" | "simulated" | null>(null);
  const [locating, setLocating] = useState(false);
  const [liveAccuracy, setLiveAccuracy] = useState<number | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const cancelCaptureRef = useRef<(() => void) | null>(null);

  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: "success" | "error";
    title: string;
    detail: string;
  } | null>(null);

  const [showSim, setShowSim] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch("/api/bootstrap", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load workspace data.");
      const json = (await res.json()) as BootstrapResponse;
      setCached("bootstrap", json);
      setData(json);
      setSelectedOfficeId((prev) => {
        if (prev && json.offices.some((s) => s.id === prev)) return prev;
        return (
          json.activeSession?.officeId ??
          json.offices.find((s) => s.isDefault)?.id ??
          json.offices[0]?.id ??
          ""
        );
      });
      setLoadError(null);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Could not load attendance data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/bootstrap", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load workspace data.");
        return res.json() as Promise<BootstrapResponse>;
      })
      .then((json) => {
        if (!active) return;
        setCached("bootstrap", json);
        setData(json);
        setSelectedOfficeId((prev) => {
          if (prev && json.offices.some((s) => s.id === prev)) return prev;
          return (
            json.activeSession?.officeId ??
            json.offices.find((s) => s.isDefault)?.id ??
            json.offices[0]?.id ??
            ""
          );
        });
        setLoadError(null);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Could not load attendance data."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
    () => data?.offices.find((s) => s.id === selectedOfficeId) ?? null,
    [data, selectedOfficeId]
  );

  const validation = useMemo(() => {
    if (!selectedOffice || !point) return null;
    return validateLocationAgainstOffice(point, selectedOffice);
  }, [selectedOffice, point]);

  const activeSessionElapsedMs =
    data?.activeSession && nowMs
      ? Math.max(0, nowMs - new Date(data.activeSession.timestamp).getTime())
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
          note: note.trim() || undefined,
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
        setNote("");
      } else {
        setFeedback({
          kind: "error",
          title: "Attendance blocked",
          detail: json.validation?.reason ?? json.error,
        });
      }

      invalidateCache("bootstrap", "attendance", "team", "offices");
      await fetchBootstrap();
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

  if (loading) {
    return (
      <div className="p-6 max-w-6xl mx-auto">
        <div className="border border-border bg-card h-20 animate-pulse mb-6" />
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 border border-border bg-card h-96 animate-pulse" />
          <div className="lg:col-span-6 border border-border bg-card h-96 animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError || !data) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <div className="border border-red-200 bg-red-50 p-5 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200">
          <p className="font-medium mb-1">Could not load Check-in desk</p>
          <p className="text-red-800/80 dark:text-red-300/80 mb-4">{loadError}</p>
          <Button variant="outline" onClick={fetchBootstrap}>
            <RefreshCw className="size-3.5" /> Retry
          </Button>
        </div>
      </div>
    );
  }

  const isClockedIn = Boolean(data.activeSession);
  const nextAction: CheckType = isClockedIn ? "check_out" : "check_in";

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
      {/* Top quiet KPI strip separated by structural hairlines */}
      <section
        aria-label="Daily attendance summary"
        className="grid grid-cols-2 lg:grid-cols-4 border border-border bg-card divide-y lg:divide-y-0 divide-x divide-border"
      >
        <div className="px-4 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Your status
          </p>
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "size-2 shrink-0",
                isClockedIn ? "bg-emerald-600" : "bg-zinc-400"
              )}
              aria-hidden
            />
            <span className="text-base font-semibold tracking-tight text-foreground">
              {isClockedIn ? "On shift" : "Checked out"}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1 font-mono tabular-nums truncate">
            {isClockedIn && data.activeSession
              ? `${formatDuration(activeSessionElapsedMs)} elapsed`
              : todayDateStr || "Ready to check in"}
          </p>
        </div>

        <div className="px-4 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Team in office
          </p>
          <p className="text-base font-semibold font-mono tabular-nums text-foreground">
            {data.metrics.inOfficeCount}{" "}
            <span className="text-muted-foreground font-normal text-sm">
              / {data.metrics.totalTeamCount}
            </span>
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Across {data.metrics.officeCount} active offices
          </p>
        </div>

        <div className="px-4 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Weekly hours
          </p>
          <p className="text-base font-semibold font-mono tabular-nums text-foreground">
            {formatDurationCompact(data.metrics.weeklyMs)}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            Last 7 rolling days
          </p>
        </div>

        <div className="px-4 py-3.5">
          <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground mb-1">
            Geofence pass rate
          </p>
          <p className="text-base font-semibold font-mono tabular-nums text-foreground">
            {data.metrics.verificationRate}%
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {data.metrics.flaggedTodayCount > 0
              ? `${data.metrics.flaggedTodayCount} flagged today`
              : "No flagged attempts today"}
          </p>
        </div>
      </section>

      {/* Main two-column operational desk */}
      <div className="grid lg:grid-cols-12 gap-6 items-stretch">
        {/* LEFT COLUMN: Action & location validation controls */}
        <div className="lg:col-span-6 flex flex-col gap-4">
          <section className="border border-border bg-card h-full flex flex-col">
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                  {todayDateStr || "Today"}
                </p>
                <h2 className="text-lg font-semibold tracking-tight text-foreground mt-0.5">
                  {isClockedIn
                    ? `Active shift at ${data.activeSession?.officeName}`
                    : "Record your attendance"}
                </h2>
              </div>
              {isClockedIn && data.activeSession && (
                <div className="text-right shrink-0">
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                    Since
                  </span>
                  <span className="font-mono text-sm font-medium tabular-nums text-emerald-700">
                    {new Date(data.activeSession.timestamp).toLocaleTimeString(
                      undefined,
                      { hour: "2-digit", minute: "2-digit", hour12: false }
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="p-5 flex flex-col gap-5 flex-1">
              {/* Step 1: Office selector */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="office-select"
                    className="text-xs font-medium text-foreground"
                  >
                    1. Assigned location
                  </label>
                  <Link
                    href="/offices"
                    className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                  >
                    Manage offices
                  </Link>
                </div>
                <div className="relative">
                  <MapPin className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    id="office-select"
                    value={selectedOfficeId}
                    onChange={(e) => {
                      setSelectedOfficeId(e.target.value);
                      setFeedback(null);
                    }}
                    className="w-full h-9 pl-8 pr-3 bg-background border border-input text-[13px] text-foreground focus:outline-none focus:border-ring focus:ring-1 focus:ring-ring/40"
                  >
                    {data.offices.map((office) => (
                      <option key={office.id} value={office.id}>
                        {office.name} ({office.code}) — {office.radiusMeters} m radius
                      </option>
                    ))}
                  </select>
                </div>
                {selectedOffice && (
                  <p className="text-xs text-muted-foreground">
                    {selectedOffice.address || "No street address provided"}
                  </p>
                )}
              </div>

              {/* Step 2: Location verification */}
              <div className="flex flex-col gap-2.5 pt-4 border-t border-border">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    2. Verify your location
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSim((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-muted-foreground hover:text-foreground"
                  >
                    <SlidersHorizontal className="size-3" />
                    {showSim ? "Hide test mode" : "Test mode"}
                  </button>
                </div>

                {/* Inline privacy explanation (Modern Web Guidance) */}
                <p className="text-xs text-muted-foreground leading-relaxed flex items-start gap-2">
                  <ShieldCheck className="size-3.5 text-primary shrink-0 mt-0.5" />
                  <span>
                    We request a one-time GPS read only when you click verify to
                    confirm you are inside the selected office boundary. Location is
                    never tracked in the background.
                  </span>
                </p>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant={point ? "outline" : "default"}
                    onClick={captureGpsLocation}
                    disabled={locating}
                    className="h-9 px-3.5"
                  >
                    <LocateFixed
                      className={cn("size-3.5", locating && "animate-pulse")}
                    />
                    {locating
                      ? liveAccuracy !== null
                        ? `Refining GPS... (±${liveAccuracy} m)`
                        : "Acquiring GPS fix..."
                      : point
                        ? "Refresh GPS location"
                        : "Use my current location"}
                  </Button>
                </div>

                {/* Optional test position simulator */}
                {showSim && (
                  <div className="border border-dashed border-border bg-muted/40 p-3 flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                        Simulate coordinates (desktop testing)
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <button
                        type="button"
                        onClick={() => applySimulatedPreset("inside")}
                        className="h-8 px-2 text-xs font-medium bg-card border border-border hover:border-emerald-600 hover:text-emerald-800 dark:hover:border-emerald-500 dark:hover:text-emerald-300 transition-colors"
                      >
                        Inside zone
                      </button>
                      <button
                        type="button"
                        onClick={() => applySimulatedPreset("edge")}
                        className="h-8 px-2 text-xs font-medium bg-card border border-border hover:border-emerald-600 hover:text-emerald-800 dark:hover:border-emerald-500 dark:hover:text-emerald-300 transition-colors"
                      >
                        Near edge
                      </button>
                      <button
                        type="button"
                        onClick={() => applySimulatedPreset("outside")}
                        className="h-8 px-2 text-xs font-medium bg-card border border-border hover:border-red-600 hover:text-red-800 dark:hover:border-red-500 dark:hover:text-red-300 transition-colors"
                      >
                        Outside zone
                      </button>
                      <button
                        type="button"
                        onClick={() => applySimulatedPreset("low_accuracy")}
                        className="h-8 px-2 text-xs font-medium bg-card border border-border hover:border-amber-600 hover:text-amber-800 dark:hover:border-amber-500 dark:hover:text-amber-300 transition-colors"
                      >
                        Weak GPS
                      </button>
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

                {/* Validation verdict readout */}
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

              {/* Step 3: Optional note + submit */}
              <div className="flex flex-col gap-3 pt-4 border-t border-border mt-auto">
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="check-note"
                    className="text-xs font-medium text-foreground"
                  >
                    3. Shift note{" "}
                    <span className="text-muted-foreground font-normal">
                      (optional)
                    </span>
                  </label>
                  <input
                    id="check-note"
                    type="text"
                    maxLength={180}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={
                      isClockedIn
                        ? "e.g., Wrapping up release handoff"
                        : "e.g., Working from 3rd floor desk"
                    }
                    className="h-9 px-3 bg-background border border-input text-[13px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none focus:border-ring focus:ring-1 focus:ring-ring/40"
                  />
                </div>

                <Button
                  type="button"
                  size="lg"
                  disabled={
                    !point || submitting || validation?.status !== "verified"
                  }
                  onClick={() => handleCheck(nextAction)}
                  variant={
                    validation && validation.status !== "verified"
                      ? "outline"
                      : "default"
                  }
                  className={cn(
                    "w-full h-10 text-[13px] font-medium disabled:opacity-50 disabled:cursor-not-allowed disabled:select-none",
                    validation?.status === "rejected" &&
                      "border-red-200 text-red-700 disabled:opacity-55 dark:border-red-800/70 dark:bg-red-950/25 dark:text-red-300 dark:disabled:opacity-55",
                    validation?.status === "low_accuracy" &&
                      "border-amber-200 text-amber-800 disabled:opacity-55 dark:border-amber-800/70 dark:bg-amber-950/25 dark:text-amber-300 dark:disabled:opacity-55"
                  )}
                >
                  {isClockedIn ? (
                    <LogOut className="size-4" />
                  ) : (
                    <LogIn className="size-4" />
                  )}
                  {submitting
                    ? "Validating on server..."
                    : !point
                      ? "Verify location to continue"
                      : validation?.status === "verified"
                        ? isClockedIn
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

        {/* RIGHT COLUMN: Geofence radar */}
        <div className="lg:col-span-6 flex flex-col gap-6">
          <GeofenceRadar
            office={selectedOffice}
            point={point}
            validation={validation}
            source={source}
          />
        </div>
      </div>

      {/* Full-width recent activity ledger */}
      <section className="w-full border border-border bg-card">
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
        <ul className="divide-y divide-border">
          {data.recentRecords.slice(0, 5).map((rec) => (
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
      </section>
    </div>
  );
}
