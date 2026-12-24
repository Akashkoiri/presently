"use client";

import { useEffect, useMemo, useState } from "react";
import { Lock, Search } from "lucide-react";
import { MemberStatusBadge } from "@/components/status-badge";
import { getCached, invalidateCache, setCached } from "@/lib/client-cache";
import { formatDistance } from "@/lib/geo";
import type { AppRole, TeamMember } from "@/lib/types";

export function TeamView() {
  const cached = getCached<TeamMember[]>("team");
  const [team, setTeam] = useState<TeamMember[]>(cached ?? []);
  const [loading, setLoading] = useState(!cached);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  useEffect(() => {
    let active = true;
    fetch("/api/team", { cache: "no-store" })
      .then(async (res) => {
        if (res.status === 403) {
          if (active) setForbidden(true);
          return null;
        }
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.error || "Failed to load team roster.");
        }
        return (await res.json()) as {
          team: TeamMember[];
          currentUser?: TeamMember;
        };
      })
      .then((json) => {
        if (!active || !json) return;
        setCached("team", json.team);
        setTeam(json.team);
        if (json.currentUser) {
          setCached("me", json.currentUser);
        }
        setForbidden(false);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load team.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleRoleChange = async (memberId: string, nextRole: AppRole) => {
    setUpdatingId(memberId);
    setError(null);
    try {
      const res = await fetch(`/api/team/${memberId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appRole: nextRole }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || "Could not update role.");
      }
      setTeam((prev) => {
        const next = prev.map((m) => (m.id === memberId ? json.member : m));
        setCached("team", next);
        return next;
      });
      invalidateCache("me", "bootstrap");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role.");
    } finally {
      setUpdatingId(null);
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return team.filter((m) => {
      if (statusFilter !== "all" && m.currentStatus !== statusFilter) return false;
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
  }, [team, query, statusFilter]);

  const counts = useMemo(
    () => ({
      in_office: team.filter((m) => m.currentStatus === "in_office").length,
      clocked_out: team.filter((m) => m.currentStatus === "clocked_out").length,
      pending: team.filter((m) => m.currentStatus === "pending").length,
    }),
    [team]
  );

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
              The team roster and role management controls are restricted to Project Managers. You can still record attendance from the Check-in desk and inspect your own entries in the Attendance log.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-6 flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-foreground">
          Team roster
        </h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Live presence status and access roles across configured office locations.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {/* Status summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 border border-border bg-card divide-y sm:divide-y-0 sm:divide-x divide-border">
        <div className="px-4 py-3">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            In office
          </span>
          <span className="text-lg font-semibold font-mono tabular-nums text-emerald-700">
            {counts.in_office}
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Checked out
          </span>
          <span className="text-lg font-semibold font-mono tabular-nums text-foreground">
            {counts.clocked_out}
          </span>
        </div>
        <div className="px-4 py-3">
          <span className="block text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
            Pending
          </span>
          <span className="text-lg font-semibold font-mono tabular-nums text-amber-700">
            {counts.pending}
          </span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="border border-border bg-card p-3 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, role, or department..."
            aria-label="Search team roster"
            className="w-full h-9 pl-8 pr-3 bg-background border border-input text-[13px] focus:outline-none focus:border-ring"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="h-9 px-2.5 bg-background border border-input text-[13px] focus:outline-none focus:border-ring"
        >
          <option value="all">All statuses</option>
          <option value="in_office">In office</option>
          <option value="clocked_out">Checked out</option>
          <option value="pending">Pending</option>
        </select>
      </div>

      {/* Roster table */}
      <div className="border border-border bg-card">
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="team-roster-caption"
          className="responsive-table-region"
        >
          <table className="responsive-table">
            <caption id="team-roster-caption" className="sr-only">
              Live employee presence roster and access roles
            </caption>
            <thead>
              <tr>
                <th scope="col">Member</th>
                <th scope="col">Access role</th>
                <th scope="col">Department</th>
                <th scope="col">Status</th>
                <th scope="col">Last office</th>
                <th scope="col">Last check</th>
                <th scope="col" className="text-right">
                  Distance
                </th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-muted-foreground">
                    Loading team roster...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-muted-foreground">
                    No team members match your filters.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => (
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
                      <select
                        value={m.appRole}
                        disabled={updatingId === m.id}
                        aria-label={`Access role for ${m.name}`}
                        onChange={(e) =>
                          handleRoleChange(m.id, e.target.value as AppRole)
                        }
                        className="h-8 px-2 bg-background border border-input text-xs font-medium focus:outline-none focus:border-ring disabled:opacity-50"
                      >
                        <option value="project_manager">Project Manager</option>
                        <option value="developer">Developer</option>
                      </select>
                    </td>
                    <td data-label="Department" className="text-muted-foreground">
                      {m.department}
                    </td>
                    <td data-label="Status">
                      <MemberStatusBadge status={m.currentStatus} />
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
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
