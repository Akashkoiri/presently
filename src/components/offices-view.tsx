"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Link2,
  Loader2,
  LocateFixed,
  Maximize2,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Skeleton } from "@/components/ui/skeleton";
import { GeofenceRadar } from "@/components/geofence-radar";

const OfficeAreaPickerMap = dynamic(
  () =>
    import("@/components/office-area-picker-map").then(
      (mod) => mod.OfficeAreaPickerMap
    ),
  {
    ssr: false,
    loading: () => (
      <div className="radar-grid-bg h-64 flex items-center justify-center gap-2 text-xs font-mono text-muted-foreground border border-border">
        <Loader2 className="size-3.5 animate-spin" />
        Loading area picker...
      </div>
    ),
  }
);
import {
  fetchMe,
  fetchOffices,
  fetchOfficeStats,
  queryKeys,
  STALE_TIMES,
} from "@/lib/queries";
import { formatCoord } from "@/lib/geo";
import { captureAccuratePosition } from "@/lib/geolocation";
import type { GeofenceOffice } from "@/lib/types";

interface OfficeFormState {
  id?: string;
  name: string;
  code: string;
  address: string;
  lat: string;
  lng: string;
  radiusMeters: string;
  maxAccuracyMeters: string;
}

const EMPTY_FORM: OfficeFormState = {
  name: "",
  code: "",
  address: "",
  lat: "12.97160",
  lng: "77.59460",
  radiusMeters: "150",
  maxAccuracyMeters: "100",
};

export function OfficesView() {
  const queryClient = useQueryClient();

  // Load offices, stats, and current user role independently via React Query.
  const officesRes = useQuery({
    queryKey: queryKeys.offices,
    queryFn: ({ signal }) => fetchOffices(signal),
    staleTime: STALE_TIMES.offices,
  });

  const statsRes = useQuery({
    queryKey: queryKeys.officeStats,
    queryFn: ({ signal }) => fetchOfficeStats(signal),
    staleTime: STALE_TIMES.officeStats,
  });

  const meRes = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => fetchMe(signal),
    staleTime: STALE_TIMES.me,
  });

  const offices = officesRes.data ?? [];
  const statsMap = statsRes.data;
  const isPm = meRes.data?.appRole === "project_manager";

  const [actionError, setActionError] = useState<string | null>(null);
  const [form, setForm] = useState<OfficeFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [mapFitTrigger, setMapFitTrigger] = useState(0);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const mapDialogRef = useRef<HTMLDialogElement>(null);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    setMapFitTrigger(0);
    setDialogOpen(true);
    dialogRef.current?.showModal();
  };

  const openEdit = (office: GeofenceOffice) => {
    setForm({
      id: office.id,
      name: office.name,
      code: office.code,
      address: office.address,
      lat: String(office.lat),
      lng: String(office.lng),
      radiusMeters: String(office.radiusMeters),
      maxAccuracyMeters: String(office.maxAccuracyMeters),
    });
    setFormError(null);
    setMapFitTrigger(0);
    setDialogOpen(true);
    dialogRef.current?.showModal();
  };

  const handleMapSelectionChange = useCallback(
    (next: { lat: number; lng: number; radiusMeters?: number }) => {
      setForm((prev) => ({
        ...prev,
        lat: next.lat.toFixed(6),
        lng: next.lng.toFixed(6),
        ...(typeof next.radiusMeters === "number"
          ? { radiusMeters: String(Math.round(next.radiusMeters)) }
          : {}),
      }));
    },
    []
  );

  const openExpandedMap = () => {
    setMapExpanded(true);
    mapDialogRef.current?.showModal();
  };

  const closeExpandedMap = () => {
    mapDialogRef.current?.close();
  };

  const cancelGpsRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      cancelGpsRef.current?.();
      cancelGpsRef.current = null;
    };
  }, []);

  const fillFromGps = () => {
    cancelGpsRef.current?.();
    cancelGpsRef.current = null;
    setLocating(true);
    setFormError(null);

    cancelGpsRef.current = captureAccuratePosition({
      targetAccuracyMeters: 30,
      maxWaitMs: 10000,
      settleMs: 2000,
      onComplete: (best) => {
        cancelGpsRef.current = null;
        setForm((prev) => ({
          ...prev,
          lat: best.lat.toFixed(6),
          lng: best.lng.toFixed(6),
        }));
        setMapFitTrigger((n) => n + 1);
        if (best.accuracyMeters > 100) {
          setFormError(
            `Captured a coarse fix (±${Math.round(best.accuracyMeters)} m). For an accurate office boundary, capture from a smartphone at the entrance or paste exact map coordinates.`
          );
        }
        setLocating(false);
      },
      onError: (code) => {
        cancelGpsRef.current = null;
        if (code === "unsupported") {
          setFormError("Geolocation is not supported in this browser.");
        } else if (code === "insecure") {
          setFormError(
            "GPS requires HTTPS on mobile browsers. Enter coordinates manually."
          );
        } else {
          setFormError(
            "Could not acquire GPS coordinates. Enter them manually."
          );
        }
        setLocating(false);
      },
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFormError(null);

    const payload = {
      name: form.name.trim(),
      address: form.address.trim(),
      lat: Number(form.lat),
      lng: Number(form.lng),
      radiusMeters: Number(form.radiusMeters),
      maxAccuracyMeters: Number(form.maxAccuracyMeters),
    };

    try {
      const url = form.id ? `/api/offices/${form.id}` : "/api/offices";
      const method = form.id ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not save office.");
      }
      dialogRef.current?.close();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.offices }),
        queryClient.invalidateQueries({ queryKey: queryKeys.officeStats }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
      ]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save office.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (office: GeofenceOffice) => {
    if (offices.length <= 1) {
      setActionError("At least one geofence office must remain configured.");
      return;
    }
    setActionError(null);
    try {
      const res = await fetch(`/api/offices/${office.id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setActionError(json.error || "Could not delete office.");
        return;
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.offices }),
        queryClient.invalidateQueries({ queryKey: queryKeys.officeStats }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
        queryClient.invalidateQueries({ queryKey: queryKeys.attendance }),
        queryClient.invalidateQueries({ queryKey: queryKeys.recentActivity }),
        queryClient.invalidateQueries({ queryKey: queryKeys.activeSession }),
        queryClient.invalidateQueries({ queryKey: queryKeys.passRate }),
        queryClient.invalidateQueries({ queryKey: queryKeys.team }),
        queryClient.invalidateQueries({ queryKey: ["analytics"] }),
      ]);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Could not delete office."
      );
    }
  };

  const displayError =
    actionError ||
    (officesRes.error instanceof Error
      ? officesRes.error.message
      : officesRes.isError
        ? "Could not load offices."
        : null);
  const officesLoading = officesRes.isPending;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Geofence offices
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Define approved check-in coordinates, perimeter radii, and GPS accuracy thresholds.
          </p>
        </div>
        {meRes.isPending ? (
          <Skeleton className="h-9 w-28 self-start sm:self-auto" />
        ) : isPm ? (
          <Button
            onClick={openCreate}
            size="sm"
            className="h-9 px-3.5 self-start sm:self-auto"
          >
            <Plus className="size-3.5" />
            Add office
          </Button>
        ) : (
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground border border-border bg-muted/40 px-2.5 py-1.5 self-start sm:self-auto">
            Read-only · Developer
          </span>
        )}
      </div>

      {displayError && (
        <div
          role="alert"
          className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          <span>{displayError}</span>
          <div className="flex items-center gap-2 shrink-0">
            {officesRes.isError && (
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={() => void officesRes.refetch()}
                className="text-red-900 dark:text-red-200 underline underline-offset-2 px-0 h-auto"
              >
                <RefreshCw className="size-3" /> Retry
              </Button>
            )}
            {actionError && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                onClick={() => setActionError(null)}
                aria-label="Dismiss error"
                className="text-red-700 hover:text-red-950 dark:text-red-400 dark:hover:text-red-200"
              >
                <X className="size-3.5" />
              </Button>
            )}
          </div>
        </div>
      )}

      {officesLoading ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy="true">
          {[1, 2, 3].map((n) => (
            <article key={n} className="border border-border bg-card flex flex-col">
              <div className="p-4 flex gap-4 items-start flex-1">
                <Skeleton className="size-24 shrink-0" />
                <div className="min-w-0 flex-1 flex flex-col gap-2">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-5 w-36" />
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-2/3" />
                </div>
              </div>
              <div className="border-t border-border px-4 py-2.5 bg-muted/25 flex items-center justify-between">
                <Skeleton className="h-3.5 w-40" />
                <Skeleton className="h-5 w-12" />
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {offices.map((office) => {
            const officeStats = statsMap?.[office.id];
            return (
              <article
                key={office.id}
                className="rounded-lg border border-border/80 bg-card shadow-xs flex flex-col overflow-hidden"
              >
                <div className="p-4 flex gap-4 items-start flex-1">
                  <GeofenceRadar
                    office={office}
                    point={null}
                    validation={null}
                    source={null}
                    compact
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] border border-border bg-muted px-1.5 py-0.5 text-foreground">
                        {office.code}
                      </span>
                      {office.isDefault && (
                        <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-700">
                          Default
                        </span>
                      )}
                    </div>
                    <h3 className="text-[15px] font-semibold text-foreground mt-1.5 truncate">
                      {office.name}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">
                      {office.address || "No address specified"}
                    </p>
                    <p className="font-mono text-[11px] text-muted-foreground mt-2 tabular-nums">
                      {formatCoord(office.lat, "lat")},{" "}
                      {formatCoord(office.lng, "lng")}
                    </p>
                  </div>
                </div>

                <div className="border-t border-border px-4 py-2.5 bg-muted/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] tabular-nums text-muted-foreground min-w-0">
                    <span>
                      <strong className="text-foreground font-medium">
                        {office.radiusMeters}m
                      </strong>{" "}
                      radius
                    </span>
                    {statsRes.isPending ? (
                      <Skeleton className="h-3.5 w-16" />
                    ) : (
                      <span>
                        <strong className="text-foreground font-medium">
                          {officeStats?.activeMembers ?? 0}
                        </strong>{" "}
                        in office
                      </span>
                    )}
                    <span>
                      <strong className="text-foreground font-medium">
                        ±{office.maxAccuracyMeters}m
                      </strong>{" "}
                      max
                    </span>
                  </div>
                  {isPm && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Link
                        href={`/kiosk/${office.id}`}
                        aria-label={`Open reception QR kiosk for ${office.name}`}
                        title="Open reception QR kiosk"
                        className="inline-flex size-7 items-center justify-center text-muted-foreground hover:text-primary hover:bg-muted border border-transparent hover:border-border transition-colors"
                      >
                        <QrCode className="size-3.5" />
                      </Link>
                      {office.kioskSecret && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          onClick={() => {
                            const url = `${window.location.origin}/kiosk/${office.id}?key=${encodeURIComponent(office.kioskSecret ?? "")}`;
                            void navigator.clipboard.writeText(url);
                            setActionError(null);
                          }}
                          aria-label={`Copy tablet kiosk link for ${office.name}`}
                          title="Copy unattended tablet kiosk link"
                          className="text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent hover:border-border"
                        >
                          <Link2 className="size-3.5" />
                        </Button>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => openEdit(office)}
                        aria-label={`Edit ${office.name}`}
                        className="text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent hover:border-border"
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => handleDelete(office)}
                        aria-label={`Delete ${office.name}`}
                        disabled={offices.length <= 1}
                        className="text-muted-foreground hover:text-destructive hover:bg-red-50 border border-transparent hover:border-red-200 dark:hover:bg-red-950/40 dark:hover:border-red-900/60"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Native <dialog> modal for creating / editing an office */}
      <dialog
        ref={dialogRef}
        aria-labelledby="office-dialog-title"
        closedby="any"
        onClose={() => {
          cancelGpsRef.current?.();
          cancelGpsRef.current = null;
          setLocating(false);
          setDialogOpen(false);
          if (dialogRef.current) dialogRef.current.returnValue = "";
        }}
        className="w-[calc(100%-1.5rem)] max-w-4xl max-h-[calc(100dvh-2rem)] overflow-y-auto"
      >
        <div className="px-5 py-4 border-b border-border flex items-start sm:items-center justify-between gap-3 bg-muted sticky top-0 z-10">
          <div className="min-w-0">
            <h1
              id="office-dialog-title"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              {form.id ? "Edit geofence office" : "Add geofence office"}
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Select the office center and perimeter directly on the map or enter exact values.
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Close dialog"
            onClick={() => dialogRef.current?.close()}
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-5">
          <div className="grid lg:grid-cols-[1.2fr_1fr] gap-5 items-stretch">
            {/* Interactive Map Area Selector */}
            <div className="flex flex-col gap-2 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Map area selection
                </span>
                <Button
                  type="button"
                  variant="link"
                  size="xs"
                  onClick={fillFromGps}
                  disabled={locating}
                  className="text-primary px-0 h-auto"
                >
                  {locating ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <LocateFixed className="size-3.5" />
                  )}
                  Use my GPS
                </Button>
              </div>
              {dialogOpen && !mapExpanded && (
                <OfficeAreaPickerMap
                  lat={
                    Number.isFinite(Number(form.lat)) ? Number(form.lat) : 12.9716
                  }
                  lng={
                    Number.isFinite(Number(form.lng)) ? Number(form.lng) : 77.5946
                  }
                  radiusMeters={
                    Number.isFinite(Number(form.radiusMeters))
                      ? Number(form.radiusMeters)
                      : 150
                  }
                  onChange={handleMapSelectionChange}
                  fitTrigger={mapFitTrigger}
                  onExpand={openExpandedMap}
                />
              )}
              {dialogOpen && mapExpanded && (
                <div className="w-full h-[300px] lg:h-full min-h-[300px] lg:min-h-[420px] border border-dashed border-border bg-muted/25 flex flex-col items-center justify-center gap-2 text-xs text-muted-foreground p-4 text-center">
                  <Maximize2 className="size-4 opacity-70" />
                  <span>Map is open in the expanded pop-up window.</span>
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => mapDialogRef.current?.focus()}
                    className="text-primary px-0 h-auto"
                  >
                    Continue editing on map
                  </Button>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Click anywhere on the map to place the office center, drag the black pin to move it, or drag the green edge handle to resize the boundary.
              </p>
            </div>

            {/* Form Fields */}
            <div className="flex flex-col gap-4 min-w-0">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 flex flex-col gap-1">
                  <label htmlFor="office-name" className="text-xs font-medium">
                    Office name
                  </label>
                  <Input
                    id="office-name"
                    required
                    autoFocus
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="e.g., Koramangala Annex"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="office-code" className="text-xs font-medium">
                    Code
                  </label>
                  <Input
                    id="office-code"
                    readOnly
                    value={form.id ? form.code : "Auto"}
                    className="bg-muted font-mono uppercase text-muted-foreground cursor-default"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="office-address" className="text-xs font-medium">
                  Street address
                </label>
                <Input
                  id="office-address"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Optional human-readable address"
                />
              </div>

              <div className="border border-border bg-muted/30 p-3 flex flex-col gap-3">
                <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                  Center coordinates (WGS-84)
                </span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="office-lat" className="text-xs font-medium">
                      Latitude
                    </label>
                    <Input
                      id="office-lat"
                      type="number"
                      step="any"
                      required
                      value={form.lat}
                      onChange={(e) => setForm({ ...form, lat: e.target.value })}
                      className="bg-card font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label htmlFor="office-lng" className="text-xs font-medium">
                      Longitude
                    </label>
                    <Input
                      id="office-lng"
                      type="number"
                      step="any"
                      required
                      value={form.lng}
                      onChange={(e) => setForm({ ...form, lng: e.target.value })}
                      className="bg-card font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="office-radius" className="text-xs font-medium">
                      Fence radius (meters)
                    </label>
                    <Input
                      id="office-radius"
                      type="number"
                      min={20}
                      max={5000}
                      required
                      value={form.radiusMeters}
                      onChange={(e) =>
                        setForm({ ...form, radiusMeters: e.target.value })
                      }
                      className="font-mono tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="office-accuracy"
                      className="text-xs font-medium"
                    >
                      Max GPS error (±m)
                    </label>
                    <Input
                      id="office-accuracy"
                      type="number"
                      min={10}
                      max={500}
                      required
                      value={form.maxAccuracyMeters}
                      onChange={(e) =>
                        setForm({ ...form, maxAccuracyMeters: e.target.value })
                      }
                      className="font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1 pt-1">
                  <div className="flex items-center justify-between text-[11px] font-mono text-muted-foreground tabular-nums">
                    <label htmlFor="office-radius-slider">Quick radius</label>
                    <span>20 m – 5,000 m</span>
                  </div>
                  <Slider
                    id="office-radius-slider"
                    min={20}
                    max={5000}
                    step={10}
                    value={
                      Number.isFinite(Number(form.radiusMeters))
                        ? Math.min(5000, Math.max(20, Number(form.radiusMeters)))
                        : 150
                    }
                    onValueChange={(nextValue) => {
                      const val = Array.isArray(nextValue)
                        ? nextValue[0]
                        : nextValue;
                      setForm({ ...form, radiusMeters: String(val) });
                    }}
                  />
                </div>
              </div>

              {formError && (
                <p
                  role="alert"
                  className="text-xs text-red-800 bg-red-50 border border-red-200 px-3 py-2 dark:text-red-200 dark:bg-red-950/30 dark:border-red-900/60"
                >
                  {formError}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving && <Loader2 className="size-3.5 animate-spin" />}
              {form.id ? "Save changes" : "Create office"}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Expanded pop-up <dialog> for full-area map boundary selection */}
      <dialog
        ref={mapDialogRef}
        aria-labelledby="expanded-map-dialog-title"
        closedby="any"
        onClose={() => {
          setMapExpanded(false);
          if (mapDialogRef.current) mapDialogRef.current.returnValue = "";
        }}
        className="w-[calc(100%-1.5rem)] max-w-6xl h-[min(88dvh,860px)]"
      >
        <div className="h-full flex flex-col">
          <div className="px-4 sm:px-5 py-3.5 border-b border-border flex items-start sm:items-center justify-between gap-3 bg-muted shrink-0">
            <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <h2
                  id="expanded-map-dialog-title"
                  className="text-base font-semibold tracking-tight text-foreground truncate"
                >
                  {form.name.trim()
                    ? `Set boundary · ${form.name.trim()}`
                    : "Set office boundary"}
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Click the map to place the center, drag the black pin to move it, or drag the green edge handle to resize the radius.
                </p>
              </div>
              <Button
                type="button"
                variant="link"
                size="xs"
                onClick={fillFromGps}
                disabled={locating}
                className="text-primary self-start sm:self-center shrink-0 px-0 sm:px-2 py-1"
              >
                {locating ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="size-3.5" />
                )}
                Use my GPS
              </Button>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Close expanded map"
              onClick={closeExpandedMap}
              className="shrink-0 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          </div>

          <div className="flex-1 min-h-0 p-3 flex flex-col">
            {mapExpanded && (
              <OfficeAreaPickerMap
                lat={
                  Number.isFinite(Number(form.lat)) ? Number(form.lat) : 12.9716
                }
                lng={
                  Number.isFinite(Number(form.lng)) ? Number(form.lng) : 77.5946
                }
                radiusMeters={
                  Number.isFinite(Number(form.radiusMeters))
                    ? Number(form.radiusMeters)
                    : 150
                }
                onChange={handleMapSelectionChange}
                fitTrigger={mapFitTrigger}
                expanded
              />
            )}
          </div>

          <div className="px-5 py-3 border-t border-border bg-muted/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                Center:{" "}
                <strong className="text-foreground font-medium">
                  {Number.isFinite(Number(form.lat))
                    ? Number(form.lat).toFixed(6)
                    : form.lat}
                  ,{" "}
                  {Number.isFinite(Number(form.lng))
                    ? Number(form.lng).toFixed(6)
                    : form.lng}
                </strong>
              </span>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="expanded-map-radius-slider"
                  className="font-mono text-[11px] text-muted-foreground whitespace-nowrap"
                >
                  Radius:
                </label>
                <Slider
                  id="expanded-map-radius-slider"
                  min={20}
                  max={5000}
                  step={10}
                  value={
                    Number.isFinite(Number(form.radiusMeters))
                      ? Math.min(5000, Math.max(20, Number(form.radiusMeters)))
                      : 150
                  }
                  onValueChange={(nextValue) => {
                    const val = Array.isArray(nextValue)
                      ? nextValue[0]
                      : nextValue;
                    setForm({ ...form, radiusMeters: String(val) });
                  }}
                  className="w-36 sm:w-44"
                />
                <span className="font-mono text-[11px] tabular-nums font-medium text-foreground w-14">
                  {Math.round(
                    Number.isFinite(Number(form.radiusMeters))
                      ? Number(form.radiusMeters)
                      : 150
                  )}{" "}
                  m
                </span>
              </div>
            </div>
            <Button type="button" size="sm" onClick={closeExpandedMap}>
              Done
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
