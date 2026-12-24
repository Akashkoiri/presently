"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  LocateFixed,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { GeofenceRadar } from "@/components/geofence-radar";
import {
  getCached,
  invalidateCache,
  setCached,
} from "@/lib/client-cache";
import { formatCoord } from "@/lib/geo";
import { captureAccuratePosition } from "@/lib/geolocation";
import type { GeofenceOffice, TeamMember } from "@/lib/types";

interface OfficeWithStats extends GeofenceOffice {
  activeMembers: number;
  totalChecks: number;
}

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
  const cached = getCached<OfficeWithStats[]>("offices");
  const cachedMe = getCached<TeamMember>("me");
  const [offices, setOffices] = useState<OfficeWithStats[]>(cached ?? []);
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(
    cachedMe ?? null
  );
  const [loading, setLoading] = useState(!cached);
  const [error, setError] = useState<string | null>(null);
  const isPm = currentUser?.appRole === "project_manager";

  const [form, setForm] = useState<OfficeFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/offices", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load geofence offices.");
      const json = (await res.json()) as {
        offices: OfficeWithStats[];
        currentUser?: TeamMember;
      };
      setCached("offices", json.offices);
      setOffices(json.offices);
      if (json.currentUser) {
        setCached("me", json.currentUser);
        setCurrentUser(json.currentUser);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load offices.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/offices", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load geofence offices.");
        return res.json() as Promise<{
          offices: OfficeWithStats[];
          currentUser?: TeamMember;
        }>;
      })
      .then((json) => {
        if (!active) return;
        setCached("offices", json.offices);
        setOffices(json.offices);
        if (json.currentUser) {
          setCached("me", json.currentUser);
          setCurrentUser(json.currentUser);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load offices.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormError(null);
    dialogRef.current?.showModal();
  };

  const openEdit = (office: OfficeWithStats) => {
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
    dialogRef.current?.showModal();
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
          setFormError("GPS requires HTTPS on mobile browsers. Enter coordinates manually.");
        } else {
          setFormError("Could not acquire GPS coordinates. Enter them manually.");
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
      invalidateCache("bootstrap", "attendance", "offices");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save office.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (office: OfficeWithStats) => {
    if (offices.length <= 1) {
      setError("At least one geofence office must remain configured.");
      return;
    }
    const res = await fetch(`/api/offices/${office.id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "Could not delete office.");
      return;
    }
    invalidateCache("bootstrap", "attendance", "offices");
    await load();
  };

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
        {isPm ? (
          <Button onClick={openCreate} size="sm" className="h-9 px-3.5 self-start sm:self-auto">
            <Plus className="size-3.5" />
            Add office
          </Button>
        ) : (
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground border border-border bg-muted/40 px-2.5 py-1.5 self-start sm:self-auto">
            Read-only · Developer
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-center justify-between gap-3 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="text-red-700 hover:text-red-950 dark:text-red-400 dark:hover:text-red-200"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 border border-border bg-card animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {offices.map((office) => (
            <article
              key={office.id}
              className="border border-border bg-card flex flex-col"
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
                    {formatCoord(office.lat, "lat")}, {formatCoord(office.lng, "lng")}
                  </p>
                </div>
              </div>

              <div className="border-t border-border px-4 py-2.5 bg-muted/25 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums text-muted-foreground">
                  <span>
                    <strong className="text-foreground font-medium">
                      {office.radiusMeters}m
                    </strong>{" "}
                    radius
                  </span>
                  <span>
                    <strong className="text-foreground font-medium">
                      {office.activeMembers}
                    </strong>{" "}
                    in office
                  </span>
                  <span>
                    <strong className="text-foreground font-medium">
                      ±{office.maxAccuracyMeters}m
                    </strong>{" "}
                    max
                  </span>
                </div>
                {isPm && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(office)}
                      aria-label={`Edit ${office.name}`}
                      className="p-1.5 text-muted-foreground hover:text-foreground hover:bg-muted border border-transparent hover:border-border"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(office)}
                      aria-label={`Delete ${office.name}`}
                      disabled={offices.length <= 1}
                      className="p-1.5 text-muted-foreground hover:text-destructive hover:bg-red-50 border border-transparent hover:border-red-200 dark:hover:bg-red-950/40 dark:hover:border-red-900/60 disabled:opacity-40"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Native <dialog> modal for creating / editing a office */}
      <dialog
        ref={dialogRef}
        aria-labelledby="office-dialog-title"
        closedby="any"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = "";
        }}
        className="w-full max-w-lg"
      >
        <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/40">
          <h1
            id="office-dialog-title"
            className="text-base font-semibold tracking-tight text-foreground"
          >
            {form.id ? "Edit geofence office" : "Add geofence office"}
          </h1>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={() => dialogRef.current?.close()}
            className="p-1 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 flex flex-col gap-1">
              <label htmlFor="office-name" className="text-xs font-medium">
                Office name
              </label>
              <input
                id="office-name"
                required
                autoFocus
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Koramangala Annex"
                className="h-9 px-3 bg-background border border-input text-[13px] focus:outline-none focus:border-ring"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="office-code" className="text-xs font-medium">
                Code
              </label>
              <input
                id="office-code"
                readOnly
                value={form.id ? form.code : "Auto-generated"}
                className="h-9 px-3 bg-muted border border-input text-[13px] font-mono uppercase text-muted-foreground cursor-default focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="office-address" className="text-xs font-medium">
              Street address
            </label>
            <input
              id="office-address"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Optional human-readable address"
              className="h-9 px-3 bg-background border border-input text-[13px] focus:outline-none focus:border-ring"
            />
          </div>

          <div className="border border-border bg-muted/30 p-3 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                Center coordinates (WGS-84)
              </span>
              <button
                type="button"
                onClick={fillFromGps}
                disabled={locating}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline underline-offset-4 disabled:opacity-50"
              >
                <LocateFixed className="size-3.5" />
                {locating ? "Locating..." : "Use my current GPS"}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="office-lat" className="text-xs font-medium">
                  Latitude
                </label>
                <input
                  id="office-lat"
                  type="number"
                  step="any"
                  required
                  value={form.lat}
                  onChange={(e) => setForm({ ...form, lat: e.target.value })}
                  className="h-9 px-3 bg-card border border-input text-[13px] font-mono tabular-nums focus:outline-none focus:border-ring"
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="office-lng" className="text-xs font-medium">
                  Longitude
                </label>
                <input
                  id="office-lng"
                  type="number"
                  step="any"
                  required
                  value={form.lng}
                  onChange={(e) => setForm({ ...form, lng: e.target.value })}
                  className="h-9 px-3 bg-card border border-input text-[13px] font-mono tabular-nums focus:outline-none focus:border-ring"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="office-radius" className="text-xs font-medium">
                Fence radius (meters)
              </label>
              <input
                id="office-radius"
                type="number"
                min={20}
                max={5000}
                required
                value={form.radiusMeters}
                onChange={(e) =>
                  setForm({ ...form, radiusMeters: e.target.value })
                }
                className="h-9 px-3 bg-background border border-input text-[13px] font-mono tabular-nums focus:outline-none focus:border-ring"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="office-accuracy" className="text-xs font-medium">
                Max GPS error (±m)
              </label>
              <input
                id="office-accuracy"
                type="number"
                min={10}
                max={500}
                required
                value={form.maxAccuracyMeters}
                onChange={(e) =>
                  setForm({ ...form, maxAccuracyMeters: e.target.value })
                }
                className="h-9 px-3 bg-background border border-input text-[13px] font-mono tabular-nums focus:outline-none focus:border-ring"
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

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => dialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? "Saving..." : form.id ? "Save changes" : "Create office"}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
