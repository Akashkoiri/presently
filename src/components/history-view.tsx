"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { VerificationBadge } from "@/components/status-badge";
import { getCached, setCached } from "@/lib/client-cache";
import { formatCoord, formatDistance } from "@/lib/geo";
import type { AttendanceRecord, GeofenceOffice, TeamMember } from "@/lib/types";

export function HistoryView() {
  const cached = getCached<{ records: AttendanceRecord[]; offices: GeofenceOffice[] }>(
    "attendance"
  );
  const [records, setRecords] = useState<AttendanceRecord[]>(
    cached?.records ?? []
  );
  const [offices, setOffices] = useState<GeofenceOffice[]>(cached?.offices ?? []);
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(
    () => getCached<TeamMember>("me") ?? null
  );
  const [loading, setLoading] = useState(!cached);
  const isPm = currentUser?.appRole === "project_manager";

  const [query, setQuery] = useState("");
  const [officeFilter, setOfficeFilter] = useState("all");
  const [selected, setSelected] = useState<AttendanceRecord | null>(null);

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/attendance", { cache: "no-store" })
      .then((res) => {
        if (!res.ok) throw new Error("Failed to load attendance log.");
        return res.json() as Promise<{
          records: AttendanceRecord[];
          offices: GeofenceOffice[];
          currentUser?: TeamMember;
        }>;
      })
      .then((json) => {
        if (!active) return;
        setCached("attendance", json);
        setRecords(json.records);
        setOffices(json.offices);
        if (json.currentUser) {
          setCached("me", json.currentUser);
          setCurrentUser(json.currentUser);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return records.filter((r) => {
      if (officeFilter !== "all" && r.officeId !== officeFilter) return false;
      if (q) {
        return (
          r.employeeName.toLowerCase().includes(q) ||
          r.officeName.toLowerCase().includes(q) ||
          (r.note ?? "").toLowerCase().includes(q) ||
          (r.reason ?? "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [records, query, officeFilter]);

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
      "Note",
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
        r.note ?? "",
        r.reason ?? "",
      ]
        .map(escape)
        .join(",")
    );

    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `presently-attendance-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const verifiedCount = filtered.length;

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      {/* Header row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-foreground">
            Attendance log
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            {isPm
              ? "Verified check-ins and check-outs across the team."
              : "Your verified check-ins and check-outs."}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={exportCsv}
          disabled={filtered.length === 0}
          className="h-9 px-3 self-start sm:self-auto"
        >
          <Download className="size-3.5" />
          Export CSV ({filtered.length})
        </Button>
      </div>

      {/* Filters toolbar */}
      <div className="border border-border bg-card p-3 flex flex-col md:flex-row gap-2.5 items-stretch md:items-center">
        <div className="relative flex-1 min-w-0">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search employee, office, or note..."
            aria-label="Search attendance records"
            className="w-full h-9 pl-8 pr-3 bg-background border border-input text-[13px] focus:outline-none focus:border-ring focus:ring-1 focus:ring-ring/40"
          />
        </div>

        <select
          value={officeFilter}
          onChange={(e) => setOfficeFilter(e.target.value)}
          aria-label="Filter by office"
          className="h-9 px-2.5 bg-background border border-input text-[13px] focus:outline-none focus:border-ring"
        >
          <option value="all">All offices</option>
          {offices.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <div className="hidden lg:flex items-center gap-3 pl-3 border-l border-border text-xs font-mono text-muted-foreground shrink-0">
          <span>
            <strong className="text-foreground font-medium tabular-nums">
              {verifiedCount}
            </strong>{" "}
            verified
          </span>
        </div>
      </div>

      {/* Responsive @container table (Modern Web Guidance) */}
      <div className="border border-border bg-card">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="attendance-table-caption"
          className="responsive-table-region max-h-[65vh]"
        >
          <table className="responsive-table">
            <caption id="attendance-table-caption" className="sr-only">
              Attendance check-in and check-out verification log
            </caption>
            <thead>
              <tr>
                <th scope="col">Employee</th>
                <th scope="col">Event</th>
                <th scope="col">Office</th>
                <th scope="col">Timestamp</th>
                <th scope="col">Distance</th>
                <th scope="col">Accuracy</th>
                <th scope="col">Status</th>
                <th scope="col" className="text-right">
                  Details
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8} className="text-center py-10 text-muted-foreground">
                    Loading attendance log...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-10 text-muted-foreground">
                    No records match your current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((rec) => {
                  const dt = new Date(rec.timestamp);
                  return (
                    <tr key={rec.id}>
                      <th scope="row">
                        <div className="flex flex-col">
                          <span className="text-foreground font-medium">
                            {rec.employeeName}
                          </span>
                          <span className="text-xs text-muted-foreground font-normal">
                            {rec.employeeRole}
                          </span>
                        </div>
                      </th>
                      <td data-label="Event">
                        <span className="font-mono text-[11px] uppercase border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                          {rec.type === "check_in" ? "Check in" : "Check out"}
                        </span>
                      </td>
                      <td data-label="Office" className="text-foreground">
                        {rec.officeName}
                      </td>
                      <td
                        data-label="Timestamp"
                        className="font-mono text-xs tabular-nums text-foreground whitespace-nowrap"
                      >
                        {dt.toLocaleDateString(undefined, {
                          day: "2-digit",
                          month: "short",
                        })}{" "}
                        ·{" "}
                        {dt.toLocaleTimeString(undefined, {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
                      </td>
                      <td
                        data-label="Distance"
                        className="font-mono text-xs tabular-nums"
                      >
                        {formatDistance(rec.distanceMeters)}
                        <span className="text-muted-foreground">
                          {" "}
                          / {rec.radiusMeters}m
                        </span>
                      </td>
                      <td
                        data-label="Accuracy"
                        className="font-mono text-xs tabular-nums text-muted-foreground"
                      >
                        ±{rec.accuracyMeters} m
                      </td>
                      <td data-label="Status">
                        <VerificationBadge status={rec.status} />
                      </td>
                      <td data-label="Details" className="text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => openInspector(rec)}
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Native <dialog> record inspector (Modern Web Guidance) */}
      <dialog
        ref={dialogRef}
        aria-labelledby="inspector-title"
        closedby="any"
        onClose={() => {
          if (dialogRef.current) dialogRef.current.returnValue = "";
        }}
        className="w-full max-w-md"
      >
        {selected && (
          <div>
            <div className="px-5 py-4 border-b border-border flex items-start justify-between gap-3 bg-muted/40">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.08em] text-muted-foreground">
                  Verification record · {selected.id}
                </p>
                <h1
                  id="inspector-title"
                  className="text-base font-semibold tracking-tight text-foreground mt-0.5"
                >
                  {selected.employeeName}
                </h1>
              </div>
              <button
                type="button"
                aria-label="Close inspector"
                onClick={() => dialogRef.current?.close()}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="p-5 flex flex-col gap-4 text-[13px]">
              <div className="flex items-center justify-between">
                <VerificationBadge status={selected.status} />
                <span className="font-mono text-xs text-muted-foreground uppercase">
                  {selected.source === "simulated" ? "Simulated fix" : "Live GPS"}
                </span>
              </div>

              <p className="text-xs text-foreground bg-muted/40 border border-border p-3 leading-relaxed">
                {selected.reason}
              </p>

              <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs border-t border-border pt-3">
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Event
                  </dt>
                  <dd className="font-medium mt-0.5">
                    {selected.type === "check_in" ? "Check in" : "Check out"}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Office
                  </dt>
                  <dd className="font-medium mt-0.5">{selected.officeName}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Distance / Radius
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatDistance(selected.distanceMeters)} /{" "}
                    {selected.radiusMeters} m
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Signal accuracy
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    ±{selected.accuracyMeters} m
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Captured coordinates
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {formatCoord(selected.coords.lat, "lat")},{" "}
                    {formatCoord(selected.coords.lng, "lng")}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                    Recorded at
                  </dt>
                  <dd className="font-mono tabular-nums mt-0.5">
                    {new Date(selected.timestamp).toLocaleString()}
                  </dd>
                </div>
                {selected.note && (
                  <div className="col-span-2">
                    <dt className="text-muted-foreground font-mono uppercase text-[10px]">
                      Shift note
                    </dt>
                    <dd className="mt-0.5 text-foreground">{selected.note}</dd>
                  </div>
                )}
              </dl>

              <form method="dialog" className="pt-2 flex justify-end">
                <Button type="submit" variant="outline" size="sm" autoFocus>
                  Close
                </Button>
              </form>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
