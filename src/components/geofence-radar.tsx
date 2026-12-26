"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { Loader2, Map, Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { GeofenceOffice, GeoPoint, GeoValidationResult } from "@/lib/types";
import { formatCoord, formatDistance, offsetCoordinate } from "@/lib/geo";
import { cn } from "@/lib/utils";

const GeofenceMap = dynamic(
  () => import("@/components/geofence-map").then((mod) => mod.GeofenceMap),
  {
    ssr: false,
    loading: () => (
      <div className="radar-grid-bg flex-1 min-h-[340px] flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" />
        Loading map...
      </div>
    ),
  }
);

interface GeofenceRadarProps {
  office: GeofenceOffice | null;
  point: GeoPoint | null;
  validation: GeoValidationResult | null;
  source: "gps" | "simulated" | null;
  compact?: boolean;
  interactive?: boolean;
  onPointChange?: (next: GeoPoint) => void;
}

export function GeofenceRadar({
  office,
  point,
  validation,
  source,
  compact = false,
  interactive = false,
  onPointChange,
}: GeofenceRadarProps) {
  const [viewMode, setViewMode] = useState<"map" | "radar">("map");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);
  const size = compact ? 140 : 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxPlotRadius = compact ? 52 : 124;

  // Determine meter-to-pixel scale so both the fence and the user dot stay visible
  const fenceMeters = office?.radiusMeters ?? 150;
  const userDistance = validation?.distanceMeters ?? 0;
  const viewMeters = Math.max(fenceMeters * 1.65, userDistance * 1.25);
  const scale = maxPlotRadius / viewMeters;

  const fencePx = Math.max(14, fenceMeters * scale);

  let userX = cx;
  let userY = cy;
  let accuracyPx = 0;

  if (point && validation) {
    const bearingRad = ((validation.bearingDeg - 90) * Math.PI) / 180;
    const distPx = Math.min(maxPlotRadius, validation.distanceMeters * scale);
    userX = cx + Math.cos(bearingRad) * distPx;
    userY = cy + Math.sin(bearingRad) * distPx;
    accuracyPx = Math.min(
      maxPlotRadius * 0.48,
      Math.max(5, point.accuracyMeters * scale)
    );
  }

  const statusColor =
    validation?.status === "verified"
      ? "#047857" // emerald-700
      : validation?.status === "rejected"
        ? "#b91c1c" // red-700
        : validation?.status === "low_accuracy"
          ? "#b45309" // amber-700
          : "#52525b";

  const statusFill =
    validation?.status === "verified"
      ? "rgba(5, 150, 105, 0.08)"
      : validation?.status === "rejected"
        ? "rgba(185, 28, 28, 0.05)"
        : "rgba(113, 113, 122, 0.06)";

  // Scale bar rounded value
  const scaleBarMeters = Math.round((viewMeters * 0.45) / 10) * 10 || 10;
  const scaleBarPx = scaleBarMeters * scale;

  if (compact) {
    return (
      <div className="radar-grid-bg border border-border flex items-center justify-center shrink-0 size-[104px] relative overflow-hidden">
        <svg
          width={104}
          height={104}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={
            office ? `Geofence preview for ${office.name}` : "Geofence preview"
          }
        >
          <line
            x1={cx}
            y1={8}
            x2={cx}
            y2={size - 8}
            stroke="#d4d4d8"
            strokeWidth={1}
          />
          <line
            x1={8}
            y1={cy}
            x2={size - 8}
            y2={cy}
            stroke="#d4d4d8"
            strokeWidth={1}
          />
          <circle
            cx={cx}
            cy={cy}
            r={fencePx}
            fill="rgba(5, 150, 105, 0.08)"
            stroke="#047857"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
          <rect
            x={cx - 4}
            y={cy - 4}
            width={8}
            height={8}
            fill="#18181b"
          />
        </svg>
        <span className="absolute bottom-1 right-1.5 font-mono text-[9px] text-muted-foreground tabular-nums">
          {fenceMeters}m
        </span>
      </div>
    );
  }

  const updatePointFromSvgEvent = (
    event: React.PointerEvent<SVGSVGElement>
  ) => {
    if (!interactive || !onPointChange || !office || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const svgX = ((event.clientX - rect.left) / rect.width) * size;
    const svgY = ((event.clientY - rect.top) / rect.height) * size;
    const dx = svgX - cx;
    const dy = svgY - cy;
    const distPx = Math.hypot(dx, dy);
    const distanceMeters = Math.min(viewMeters, Math.max(0, distPx / scale));
    const bearingDeg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    const coords = offsetCoordinate(
      office.lat,
      office.lng,
      distanceMeters,
      bearingDeg
    );
    const accuracyMeters = Math.min(
      point?.accuracyMeters ?? 9,
      office.maxAccuracyMeters
    );
    onPointChange({
      lat: coords.lat,
      lng: coords.lng,
      accuracyMeters: Math.max(5, Math.round(accuracyMeters)),
    });
  };

  return (
    <div className="rounded-lg border border-border/80 bg-card shadow-xs flex flex-col h-full min-w-0 overflow-hidden">
      {/* Instrument header */}
      <div className="px-4 py-2 border-b border-border flex items-center justify-between gap-2 bg-muted/40 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground truncate">
            {viewMode === "map" ? "Geofence map" : "Geofence plot"}
          </span>
          {office && (
            <span className="font-mono text-[11px] text-foreground border border-border bg-card px-1.5 py-0.5 shrink-0">
              {office.code}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground tabular-nums">
            r = {office ? formatDistance(office.radiusMeters) : "—"}
          </span>
          <div
            role="tablist"
            aria-label="Visualization mode"
            className="inline-flex border border-border bg-background"
          >
            <Button
              type="button"
              role="tab"
              variant="ghost"
              size="xs"
              aria-selected={viewMode === "map"}
              onClick={() => setViewMode("map")}
              className={cn(
                "px-2 py-1 text-[11px] font-mono transition-colors",
                viewMode === "map"
                  ? "bg-foreground text-background hover:bg-foreground hover:text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Map className="size-3" />
              Map
            </Button>
            <Button
              type="button"
              role="tab"
              variant="ghost"
              size="xs"
              aria-selected={viewMode === "radar"}
              onClick={() => setViewMode("radar")}
              className={cn(
                "px-2 py-1 text-[11px] font-mono transition-colors border-l border-border",
                viewMode === "radar"
                  ? "bg-foreground text-background hover:bg-foreground hover:text-background"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Radar className="size-3" />
              Radar
            </Button>
          </div>
        </div>
      </div>

      {viewMode === "map" ? (
        <GeofenceMap
          office={office}
          point={point}
          validation={validation}
          source={source}
          interactive={interactive}
          onPointChange={onPointChange}
        />
      ) : (
        /* SVG coordinate plane */
        <div className="radar-grid-bg relative flex flex-1 items-center justify-center p-4 sm:p-6 min-h-[340px]">
        {/* Corner telemetry labels */}
        <span className="absolute top-2.5 left-3 font-mono text-[10px] text-muted-foreground uppercase tracking-wider">
          N ↑ 000°
        </span>
        <span className="absolute top-2.5 right-3 font-mono text-[10px] text-muted-foreground tabular-nums">
          {source === "simulated"
            ? "SIMULATED FIX"
            : source === "gps"
              ? "LIVE GPS FIX"
              : "AWAITING FIX"}
        </span>

        <svg
          ref={svgRef}
          width="100%"
          height="100%"
          viewBox={`0 0 ${size} ${size}`}
          className={cn(
            "max-w-[340px] max-h-[340px] overflow-visible select-none",
            interactive && "cursor-crosshair touch-none"
          )}
          onPointerDown={(e) => {
            if (!interactive || !office) return;
            draggingRef.current = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePointFromSvgEvent(e);
          }}
          onPointerMove={(e) => {
            if (!draggingRef.current) return;
            updatePointFromSvgEvent(e);
          }}
          onPointerUp={() => {
            draggingRef.current = false;
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          role="img"
          aria-label={
            office
              ? `Coordinate map showing ${office.name} geofence with ${office.radiusMeters} meter radius`
              : "Coordinate geofence map"
          }
        >
          {/* Reference axis crosshairs */}
          <line
            x1={cx}
            y1={16}
            x2={cx}
            y2={size - 16}
            stroke="#d4d4d8"
            strokeWidth={1}
          />
          <line
            x1={16}
            y1={cy}
            x2={size - 16}
            y2={cy}
            stroke="#d4d4d8"
            strokeWidth={1}
          />

          {/* Outer reference ring */}
          <circle
            cx={cx}
            cy={cy}
            r={maxPlotRadius}
            fill="none"
            stroke="#e4e4e7"
            strokeWidth={1}
          />
          <circle
            cx={cx}
            cy={cy}
            r={maxPlotRadius * 0.5}
            fill="none"
            stroke="#e4e4e7"
            strokeWidth={1}
            strokeDasharray="2 4"
          />

          {/* Active geofence boundary */}
          <circle
            cx={cx}
            cy={cy}
            r={fencePx}
            fill={statusFill}
            stroke={statusColor}
            strokeWidth={1.5}
            strokeDasharray="5 3"
          />

          {/* Fence perimeter label */}
          <text
            x={cx}
            y={Math.max(24, cy - fencePx - 7)}
            textAnchor="middle"
            className="font-mono fill-zinc-600"
            fontSize="10"
          >
            {formatDistance(fenceMeters)} boundary
          </text>

          {/* Distance vector line */}
          {point && validation && (
            <>
              <line
                x1={cx}
                y1={cy}
                x2={userX}
                y2={userY}
                stroke={statusColor}
                strokeWidth={1.25}
                strokeDasharray="3 3"
              />
              {/* Accuracy halo */}
              <circle
                cx={userX}
                cy={userY}
                r={accuracyPx}
                fill={statusColor}
                fillOpacity={0.12}
                stroke={statusColor}
                strokeOpacity={0.35}
                strokeWidth={1}
              />
              {/* User position point */}
              <circle
                cx={userX}
                cy={userY}
                r={5}
                fill={statusColor}
                stroke="#ffffff"
                strokeWidth={2}
              />
              {/* User label pill */}
              <g
                transform={`translate(${
                  userX > cx + 40 ? userX - 66 : userX + 10
                }, ${userY > cy + 40 ? userY - 22 : userY + 10})`}
              >
                <rect
                  x={0}
                  y={-11}
                  width={58}
                  height={16}
                  fill="#18181b"
                  opacity={0.92}
                />
                <text
                  x={29}
                  y={0}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontSize="9.5"
                  className="font-mono"
                >
                  {formatDistance(validation.distanceMeters)}
                </text>
              </g>
            </>
          )}

          {/* Office center marker (crisp square architectural pin) */}
          <rect
            x={cx - 5}
            y={cy - 5}
            width={10}
            height={10}
            fill="#18181b"
            stroke="#ffffff"
            strokeWidth={1.5}
          />
        </svg>

        {/* Scale bar */}
        <div className="absolute bottom-2.5 left-3 flex flex-col gap-0.5">
          <div
            className="h-1.5 border-x border-b border-zinc-500"
            style={{ width: `${Math.max(36, Math.min(110, scaleBarPx))}px` }}
          />
          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
            {formatDistance(scaleBarMeters)}
          </span>
        </div>

        {/* Legend */}
        <div className="absolute bottom-2.5 right-3 flex items-center gap-3 text-[10px] font-mono text-muted-foreground">
          <span className="flex items-center gap-1">
            <span className="size-2 bg-foreground inline-block" /> Office
          </span>
          <span className="flex items-center gap-1">
            <span
              className="size-2 inline-block"
              style={{ backgroundColor: statusColor }}
            />
            You
          </span>
        </div>
      </div>
      )}

      {/* Coordinate telemetry footer */}
      <div className="grid grid-cols-2 divide-x divide-border border-t border-border bg-muted/20 text-[11px] font-mono min-w-0">
        <div className="px-3.5 py-2.5 min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
            Office origin
          </span>
          <span className="block text-foreground tabular-nums truncate">
            {office
              ? `${formatCoord(office.lat, "lat")}, ${formatCoord(office.lng, "lng")}`
              : "—"}
          </span>
        </div>
        <div className="px-3.5 py-2.5 min-w-0">
          <span className="block text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
            Your fix
          </span>
          <span className="block text-foreground tabular-nums truncate">
            {point
              ? `${formatCoord(point.lat, "lat")}, ${formatCoord(point.lng, "lng")}`
              : "Not captured"}
          </span>
        </div>
      </div>
    </div>
  );
}
