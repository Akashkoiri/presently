"use client";

import { useState, type RefObject } from "react";
import {
  Building2,
  Check,
  Clock,
  Copy,
  Crosshair,
  ExternalLink,
  LogIn,
  LogOut,
  MapPin,
  QrCode,
  Satellite,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { VerificationBadge } from "@/components/status-badge";
import { formatCoord, formatDistance } from "@/lib/geo";
import { cn } from "@/lib/utils";
import type { AttendanceRecord, AttendanceSource, VerificationStatus } from "@/lib/types";

const STATUS_META: Record<
  VerificationStatus,
  {
    accentBar: string;
    headerTint: string;
    callout: string;
    meterFill: string;
    iconColor: string;
    Icon: typeof ShieldCheck;
  }
> = {
  verified: {
    accentBar: "bg-emerald-500",
    headerTint: "bg-emerald-500/[0.045] dark:bg-emerald-500/[0.06]",
    callout:
      "border-l-emerald-500 bg-emerald-500/[0.05] dark:bg-emerald-500/[0.07]",
    meterFill: "bg-emerald-500",
    iconColor: "text-emerald-600 dark:text-emerald-400",
    Icon: ShieldCheck,
  },
  rejected: {
    accentBar: "bg-red-500",
    headerTint: "bg-red-500/[0.045] dark:bg-red-500/[0.06]",
    callout: "border-l-red-500 bg-red-500/[0.05] dark:bg-red-500/[0.07]",
    meterFill: "bg-red-500",
    iconColor: "text-red-600 dark:text-red-400",
    Icon: ShieldAlert,
  },
  low_accuracy: {
    accentBar: "bg-amber-500",
    headerTint: "bg-amber-500/[0.045] dark:bg-amber-500/[0.06]",
    callout:
      "border-l-amber-500 bg-amber-500/[0.05] dark:bg-amber-500/[0.07]",
    meterFill: "bg-amber-500",
    iconColor: "text-amber-600 dark:text-amber-400",
    Icon: TriangleAlert,
  },
};

function getSourceMeta(source: AttendanceSource) {
  switch (source) {
    case "qr_kiosk":
      return { label: "QR Kiosk", Icon: QrCode };
    case "simulated":
      return { label: "Simulated", Icon: SlidersHorizontal };
    default:
      return { label: "Live GPS", Icon: Satellite };
  }
}

function getAccuracyQuality(meters: number) {
  if (meters <= 25) {
    return { label: "Strong", cls: "text-emerald-600 dark:text-emerald-400" };
  }
  if (meters <= 75) {
    return { label: "Good", cls: "text-foreground/80" };
  }
  return { label: "Coarse", cls: "text-amber-600 dark:text-amber-400" };
}

function formatDateTime(iso: string) {
  const date = new Date(iso);
  return {
    date: date.toLocaleDateString(undefined, {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    time: date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    }),
  };
}

export function VerificationRecordDialog({
  dialogRef,
  record,
  titleId = "inspector-title",
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  record: AttendanceRecord | null;
  titleId?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopyCoords = async (lat: number, lng: number) => {
    const value = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be unavailable in insecure contexts
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      closedby="any"
      onClose={() => {
        setCopied(false);
        if (dialogRef.current) dialogRef.current.returnValue = "";
      }}
      className="w-[calc(100%-2rem)] max-w-[460px] overflow-hidden"
    >
      {record &&
        (() => {
          const meta = STATUS_META[record.status];
          const StatusIcon = meta.Icon;
          const sourceMeta = getSourceMeta(record.source);
          const SourceIcon = sourceMeta.Icon;
          const accuracy = getAccuracyQuality(record.accuracyMeters);
          const dt = formatDateTime(record.timestamp);
          const ratio =
            record.radiusMeters > 0
              ? (record.distanceMeters / record.radiusMeters) * 100
              : 0;
          const barWidth = Math.max(4, Math.min(100, ratio));
          const isOutside = record.distanceMeters > record.radiusMeters;
          const mapsUrl = `https://www.google.com/maps?q=${record.coords.lat},${record.coords.lng}`;

          return (
            <div className="flex flex-col">
              {/* Top status accent hairline */}
              <div className={cn("h-0.5 w-full", meta.accentBar)} aria-hidden />

              {/* Header */}
              <div
                className={cn(
                  "px-5 pt-4 pb-4 border-b border-border flex items-start justify-between gap-4",
                  meta.headerTint
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="font-mono text-[10px] font-medium uppercase tracking-[0.06em] px-1.5 py-0.5 border border-border bg-background/80 text-muted-foreground">
                      {record.id}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.05em] text-muted-foreground">
                      <SourceIcon className="size-3 shrink-0" aria-hidden />
                      {sourceMeta.label}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-baseline flex-wrap gap-x-2.5 gap-y-1">
                    <h2
                      id={titleId}
                      className="text-lg font-semibold tracking-tight text-foreground leading-tight truncate"
                    >
                      {record.employeeName}
                    </h2>
                    {record.employeeRole && (
                      <span className="text-xs text-muted-foreground truncate">
                        {record.employeeRole}
                      </span>
                    )}
                  </div>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Close inspector"
                  onClick={() => dialogRef.current?.close()}
                  className="text-muted-foreground hover:text-foreground -mr-1 -mt-0.5 shrink-0"
                >
                  <X className="size-4" />
                </Button>
              </div>

              {/* Body */}
              <div className="p-5 flex flex-col gap-4">
                {/* Status + Reason Callout */}
                <div
                  className={cn(
                    "border border-border/80 border-l-2 px-3.5 py-3 flex items-start gap-3",
                    meta.callout
                  )}
                >
                  <StatusIcon
                    className={cn("size-4 shrink-0 mt-0.5", meta.iconColor)}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <VerificationBadge status={record.status} />
                      <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                        {isOutside
                          ? `+${formatDistance(record.distanceMeters - record.radiusMeters)} over`
                          : `${Math.round(ratio)}% of radius`}
                      </span>
                    </div>
                    {record.reason && (
                      <p className="text-xs text-foreground/90 leading-relaxed">
                        {record.reason}
                      </p>
                    )}
                  </div>
                </div>

                {/* Geofence proximity meter */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                      Geofence distance
                    </span>
                    <span className="font-mono tabular-nums text-[12px]">
                      <strong className="font-semibold text-foreground">
                        {formatDistance(record.distanceMeters)}
                      </strong>
                      <span className="text-muted-foreground">
                        {" "}
                        / {formatDistance(record.radiusMeters)} limit
                      </span>
                    </span>
                  </div>
                  <div
                    className="h-1.5 w-full bg-muted overflow-hidden"
                    role="progressbar"
                    aria-valuenow={Math.min(100, Math.round(ratio))}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Distance relative to office geofence radius"
                  >
                    <div
                      className={cn("h-full transition-all", meta.meterFill)}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>
                </div>

                {/* Structured hairline telemetry grid */}
                <dl className="border border-border divide-y divide-border text-xs">
                  <div className="grid grid-cols-2 divide-x divide-border">
                    <div className="p-3">
                      <dt className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                        {record.type === "check_in" ? (
                          <LogIn className="size-3 shrink-0" aria-hidden />
                        ) : (
                          <LogOut className="size-3 shrink-0" aria-hidden />
                        )}
                        Event
                      </dt>
                      <dd className="font-medium text-foreground mt-1">
                        {record.type === "check_in" ? "Check in" : "Check out"}
                      </dd>
                    </div>
                    <div className="p-3">
                      <dt className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                        <Building2 className="size-3 shrink-0" aria-hidden />
                        Office
                      </dt>
                      <dd className="font-medium text-foreground mt-1 truncate">
                        {record.officeName}
                      </dd>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 divide-x divide-border">
                    <div className="p-3">
                      <dt className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                        <Clock className="size-3 shrink-0" aria-hidden />
                        Recorded at
                      </dt>
                      <dd className="mt-1 flex flex-col">
                        <span className="font-mono tabular-nums font-medium text-foreground">
                          {dt.time}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {dt.date}
                        </span>
                      </dd>
                    </div>
                    <div className="p-3">
                      <dt className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                        <Crosshair className="size-3 shrink-0" aria-hidden />
                        Accuracy
                      </dt>
                      <dd className="mt-1 flex flex-col">
                        <span className="font-mono tabular-nums font-medium text-foreground">
                          ±{record.accuracyMeters} m
                        </span>
                        <span className={cn("text-[11px]", accuracy.cls)}>
                          {accuracy.label} signal
                        </span>
                      </dd>
                    </div>
                  </div>

                  <div className="p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <dt className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-muted-foreground">
                        <MapPin className="size-3 shrink-0" aria-hidden />
                        Coordinates
                      </dt>
                      <dd className="font-mono tabular-nums text-[12px] text-foreground mt-1 truncate">
                        {formatCoord(record.coords.lat, "lat")},{" "}
                        {formatCoord(record.coords.lng, "lng")}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon-sm"
                        onClick={() =>
                          handleCopyCoords(record.coords.lat, record.coords.lng)
                        }
                        aria-label={
                          copied ? "Coordinates copied" : "Copy coordinates"
                        }
                        title={copied ? "Copied!" : "Copy coordinates"}
                        className="size-7 text-muted-foreground hover:text-foreground"
                      >
                        {copied ? (
                          <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="size-3.5" />
                        )}
                      </Button>
                      <a
                        href={mapsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Open coordinates in Google Maps"
                        title="Open in Google Maps"
                        className="inline-flex size-7 items-center justify-center border border-border bg-background text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      >
                        <ExternalLink className="size-3.5" />
                      </a>
                    </div>
                  </div>
                </dl>
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-border bg-muted/30 flex items-center justify-end">
                <form method="dialog">
                  <Button type="submit" variant="outline" size="sm" autoFocus>
                    Close
                  </Button>
                </form>
              </div>
            </div>
          );
        })()}
    </dialog>
  );
}
