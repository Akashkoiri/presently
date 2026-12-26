"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Check,
  Copy,
  Download,
  Flag,
  Loader2,
  Plus,
  Send,
  Trash2,
  UserPlus,
  Webhook,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { getCurrentMonthKey } from "@/lib/attendance-report";
import {
  fetchFeatureFlags,
  fetchMe,
  fetchOffices,
  fetchOrganizations,
  fetchWebhooks,
  queryKeys,
} from "@/lib/queries";
import type { FeatureFlagKey } from "@/lib/feature-flags";
import type { AppRole, WebhookConfig, WebhookEventType } from "@/lib/types";
import { cn } from "@/lib/utils";

const DAY_LABELS = [
  { dow: 1, label: "Mon" },
  { dow: 2, label: "Tue" },
  { dow: 3, label: "Wed" },
  { dow: 4, label: "Thu" },
  { dow: 5, label: "Fri" },
  { dow: 6, label: "Sat" },
  { dow: 0, label: "Sun" },
];

const WEBHOOK_EVENTS: Array<{ id: WebhookEventType; label: string }> = [
  { id: "attendance.check_in", label: "Check-in" },
  { id: "attendance.check_out", label: "Check-out" },
  { id: "member.invited", label: "Member invited" },
];

const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Dubai",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export function SettingsView() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const meRes = useQuery({ queryKey: queryKeys.me, queryFn: ({ signal }) => fetchMe(signal) });
  const orgsRes = useQuery({
    queryKey: queryKeys.organizations,
    queryFn: ({ signal }) => fetchOrganizations(signal),
  });
  const officesRes = useQuery({
    queryKey: queryKeys.offices,
    queryFn: ({ signal }) => fetchOffices(signal),
  });

  const isPm = meRes.data?.appRole === "project_manager";

  const featureFlagsRes = useQuery({
    queryKey: queryKeys.featureFlags,
    queryFn: ({ signal }) => fetchFeatureFlags(signal),
    enabled: Boolean(meRes.data),
  });
  const webhooksEnabled = featureFlagsRes.data?.flags.webhooks ?? true;
  const payrollExportEnabled = featureFlagsRes.data?.flags.payroll_export ?? true;

  const webhooksRes = useQuery({
    queryKey: queryKeys.webhooks,
    queryFn: ({ signal }) => fetchWebhooks(signal),
    enabled: isPm && webhooksEnabled,
  });

  const currentOrg = orgsRes.data?.currentOrg ?? null;
  const organizations = orgsRes.data?.organizations ?? [];

  // Org settings state derived from currentOrg without setState-in-effect
  const [orgDraft, setOrgDraft] = useState<{
    orgId: string;
    name?: string;
    timezone?: string;
    workdayHours?: string;
    workdays?: number[];
    allowSimulatedGps?: boolean;
    kioskEnabled?: boolean;
  } | null>(null);
  const draft = orgDraft && currentOrg && orgDraft.orgId === currentOrg.id ? orgDraft : null;
  const orgName = draft?.name ?? currentOrg?.name ?? "";
  const timezone = draft?.timezone ?? currentOrg?.timezone ?? "Asia/Kolkata";
  const workdayHours = draft?.workdayHours ?? String(currentOrg?.workdayHours ?? 8);
  const workdays = draft?.workdays ?? currentOrg?.workdays ?? [1, 2, 3, 4, 5];
  const allowSimulatedGps = draft?.allowSimulatedGps ?? currentOrg?.allowSimulatedGps ?? true;
  const kioskEnabled = draft?.kioskEnabled ?? currentOrg?.kioskEnabled ?? true;

  const updateOrgDraft = (patch: Partial<NonNullable<typeof orgDraft>>) => {
    if (!currentOrg) return;
    setOrgDraft((prev) => ({
      ...(prev && prev.orgId === currentOrg.id ? prev : { orgId: currentOrg.id }),
      ...patch,
      orgId: currentOrg.id,
    }));
  };

  const [savingOrg, setSavingOrg] = useState(false);
  const [orgMessage, setOrgMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [orgSwitchError, setOrgSwitchError] = useState<string | null>(null);
  const [togglingFlagKey, setTogglingFlagKey] = useState<FeatureFlagKey | null>(null);
  const [flagMessage, setFlagMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Create new org state
  const [newOrgName, setNewOrgName] = useState("");
  const [creatingOrg, setCreatingOrg] = useState(false);
  const [switchingOrgId, setSwitchingOrgId] = useState<string | null>(null);

  // Invite member state
  const [inviteName, setInviteName] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [inviteDept, setInviteDept] = useState("Engineering");
  const [inviteAppRole, setInviteAppRole] = useState<AppRole>("developer");
  const [inviting, setInviting] = useState(false);
  const [inviteMsg, setInviteMsg] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Payroll export state
  const [payrollMonth, setPayrollMonth] = useState(() => getCurrentMonthKey());

  // Webhook state
  const [whName, setWhName] = useState("");
  const [whUrl, setWhUrl] = useState("");
  const [whEvents, setWhEvents] = useState<WebhookEventType[]>([
    "attendance.check_in",
    "attendance.check_out",
  ]);
  const [creatingWh, setCreatingWh] = useState(false);
  const [whError, setWhError] = useState<string | null>(null);
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [testingWhId, setTestingWhId] = useState<string | null>(null);
  const [confirmDeleteWhId, setConfirmDeleteWhId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const toggleWorkday = (dow: number) => {
    const next = workdays.includes(dow)
      ? workdays.length > 1
        ? workdays.filter((d) => d !== dow)
        : workdays
      : [...workdays, dow].sort((a, b) => a - b);
    updateOrgDraft({ workdays: next });
  };

  const handleToggleFlag = async (key: FeatureFlagKey, enabled: boolean) => {
    setTogglingFlagKey(key);
    setFlagMessage(null);
    try {
      const res = await fetch("/api/feature-flags", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, enabled }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not update feature flag.");
      }
      queryClient.setQueryData(queryKeys.featureFlags, json);
      setFlagMessage({ kind: "success", text: "Feature flag updated." });
    } catch (err) {
      setFlagMessage({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not update feature flag.",
      });
    } finally {
      setTogglingFlagKey(null);
    }
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOrg(true);
    setOrgMessage(null);
    try {
      const res = await fetch("/api/organizations/current", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: orgName,
          timezone,
          workdays,
          workdayHours: Number(workdayHours) || 8,
          allowSimulatedGps,
          kioskEnabled,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Failed to save settings.");
      setOrgDraft(null);
      setOrgMessage({ kind: "success", text: "Workspace settings saved." });
      await queryClient.invalidateQueries({ queryKey: queryKeys.organizations });
    } catch (err) {
      setOrgMessage({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to save settings.",
      });
    } finally {
      setSavingOrg(false);
    }
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setCreatingOrg(true);
    setOrgSwitchError(null);
    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newOrgName.trim(), timezone }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(json.error || "Could not create organization.");
      setNewOrgName("");
      queryClient.clear();
      router.push("/");
      router.refresh();
    } catch (err) {
      setOrgSwitchError(
        err instanceof Error ? err.message : "Could not create organization."
      );
    } finally {
      setCreatingOrg(false);
    }
  };

  const handleSwitchOrg = async (orgId: string) => {
    setSwitchingOrgId(orgId);
    setOrgSwitchError(null);
    try {
      const res = await fetch("/api/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not switch workspace.");
      }
      queryClient.clear();
      router.push("/");
      router.refresh();
    } catch (err) {
      setOrgSwitchError(
        err instanceof Error ? err.message : "Could not switch workspace."
      );
    } finally {
      setSwitchingOrgId(null);
    }
  };

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    setInviteMsg(null);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: inviteName,
          email: inviteEmail,
          role: inviteRole,
          department: inviteDept,
          appRole: inviteAppRole,
          defaultOfficeId: officesRes.data?.[0]?.id,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        member?: { name: string };
      };
      if (!res.ok) throw new Error(json.error || "Could not invite member.");
      setInviteName("");
      setInviteEmail("");
      setInviteRole("");
      setInviteMsg({
        kind: "success",
        text: `Added ${json.member?.name ?? "member"} to your workspace.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.team }),
        queryClient.invalidateQueries({ queryKey: queryKeys.teamMetrics }),
      ]);
    } catch (err) {
      setInviteMsg({
        kind: "error",
        text: err instanceof Error ? err.message : "Invite failed.",
      });
    } finally {
      setInviting(false);
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingWh(true);
    setWhError(null);
    setNewSecret(null);
    try {
      const res = await fetch("/api/webhooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: whName, url: whUrl, events: whEvents }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        signingSecret?: string;
      };
      if (!res.ok) throw new Error(json.error || "Could not create webhook.");
      setWhName("");
      setWhUrl("");
      setNewSecret(json.signingSecret ?? null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.webhooks });
    } catch (err) {
      setWhError(err instanceof Error ? err.message : "Could not create webhook.");
    } finally {
      setCreatingWh(false);
    }
  };

  const handleTestWebhook = async (wh: WebhookConfig) => {
    setTestingWhId(wh.id);
    setTestResult(null);
    try {
      const res = await fetch(`/api/webhooks/${wh.id}/test`, { method: "POST" });
      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        delivery?: {
          success: boolean;
          responseStatus: number | null;
          durationMs: number;
          error?: string | null;
        };
      };
      if (!res.ok) {
        throw new Error(json.error || "Failed to trigger test ping.");
      }
      if (json.delivery?.success) {
        setTestResult({
          kind: "success",
          text: `Test ping to "${wh.name}" succeeded (HTTP ${json.delivery.responseStatus}, ${json.delivery.durationMs}ms).`,
        });
      } else {
        setTestResult({
          kind: "error",
          text: `Test ping to "${wh.name}" failed (${json.delivery?.responseStatus ?? "network error"}): ${json.delivery?.error ?? "No response"}`,
        });
      }
    } catch (err) {
      setTestResult({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to send test ping.",
      });
    } finally {
      setTestingWhId(null);
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    setWhError(null);
    try {
      const res = await fetch(`/api/webhooks/${id}`, { method: "DELETE" });
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || "Could not delete webhook.");
      }
      setConfirmDeleteWhId(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.webhooks });
    } catch (err) {
      setWhError(err instanceof Error ? err.message : "Could not delete webhook.");
    }
  };

  const toggleWhEvent = (event: WebhookEventType) => {
    setWhEvents((prev) =>
      prev.includes(event)
        ? prev.length > 1
          ? prev.filter((e) => e !== event)
          : prev
        : [...prev, event]
    );
  };

  const payrollCsvHref = useMemo(
    () => `/api/exports/payroll?month=${encodeURIComponent(payrollMonth)}&format=csv`,
    [payrollMonth]
  );

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto flex flex-col gap-6 pb-24 md:pb-10">
      <div className="border-b border-border pb-4">
        <h2 className="text-base font-semibold tracking-tight">
          Workspace, Payroll &amp; Integrations
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Manage organizations, schedules, payroll exports, and real-time
          webhooks.
        </p>
      </div>

      {/* Workspaces Switcher & Creation */}
      <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
        <div className="flex items-center gap-2">
          <Building2 className="size-4 text-primary" />
          <h3 className="text-sm font-semibold">Organizations</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {organizations.map((org) => {
            const active = org.id === orgsRes.data?.currentOrgId;
            return (
              <div
                key={org.id}
                className={cn(
                  "border p-3 flex items-center justify-between gap-3",
                  active ? "border-primary bg-primary/5" : "border-border"
                )}
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold truncate">{org.name}</p>
                  <p className="text-[10px] font-mono uppercase text-muted-foreground truncate">
                    {org.slug} · {org.appRole === "project_manager" ? "Admin" : "Member"}
                  </p>
                </div>
                {active ? (
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-primary text-primary-foreground shrink-0">
                    Active
                  </span>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={switchingOrgId !== null}
                    onClick={() => void handleSwitchOrg(org.id)}
                  >
                    {switchingOrgId === org.id ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      "Switch"
                    )}
                  </Button>
                )}
              </div>
            );
          })}
        </div>

        <form
          onSubmit={handleCreateOrg}
          className="pt-3 border-t border-border flex flex-col sm:flex-row gap-2"
        >
          <Input
            placeholder="Create new organization workspace (e.g., Acme Corp)"
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            className="flex-1"
          />
          <Button type="submit" disabled={creatingOrg || !newOrgName.trim()}>
            {creatingOrg ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Plus className="size-3.5" />
            )}
            Create workspace
          </Button>
        </form>
        {orgSwitchError && (
          <p className="text-xs text-destructive" role="alert">
            {orgSwitchError}
          </p>
        )}
      </section>

      {isPm && (
        <>
          {/* Org Policy & Schedule */}
          <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
            <h3 className="text-sm font-semibold">Workspace Policy &amp; Schedule</h3>
            <form onSubmit={handleSaveOrg} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-muted-foreground font-mono uppercase text-[10px]">
                    Organization name
                  </span>
                  <Input
                    value={orgName}
                    onChange={(e) => updateOrgDraft({ name: e.target.value })}
                  />
                </label>
                <div className="flex flex-col gap-1 text-xs">
                  <span className="text-muted-foreground font-mono uppercase text-[10px]">
                    Default timezone
                  </span>
                  <Select
                    value={timezone}
                    onValueChange={(value) => {
                      if (value) updateOrgDraft({ timezone: value });
                    }}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select timezone" />
                    </SelectTrigger>
                    <SelectContent>
                      {Array.from(new Set([...COMMON_TIMEZONES, timezone])).map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex flex-col gap-1 text-xs">
                  <span className="text-muted-foreground font-mono uppercase text-[10px]">
                    Standard workday hours
                  </span>
                  <Input
                    type="number"
                    min="1"
                    max="16"
                    step="0.5"
                    value={workdayHours}
                    onChange={(e) => updateOrgDraft({ workdayHours: e.target.value })}
                  />
                </label>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-muted-foreground font-mono uppercase text-[10px]">
                  Scheduled workdays (works for Mon–Fri, Sun–Thu, or 6-day teams)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {DAY_LABELS.map((d) => {
                    const active = workdays.includes(d.dow);
                    return (
                      <button
                        key={d.dow}
                        type="button"
                        onClick={() => toggleWorkday(d.dow)}
                        className={cn(
                          "px-3 h-8 text-xs font-mono border transition-colors",
                          active
                            ? "bg-foreground text-background border-foreground"
                            : "bg-background text-muted-foreground border-border hover:text-foreground"
                        )}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between gap-3 border border-border p-3 text-xs cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Reception QR Kiosk</p>
                    <p className="text-muted-foreground text-[11px]">
                      Allow rotating QR code check-ins at office desks
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={kioskEnabled}
                    onChange={(e) => updateOrgDraft({ kioskEnabled: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 border border-border p-3 text-xs cursor-pointer">
                  <div>
                    <p className="font-medium text-foreground">Allow Simulated GPS</p>
                    <p className="text-muted-foreground text-[11px]">
                      Disable in production to block test coordinates
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowSimulatedGps}
                    onChange={(e) => updateOrgDraft({ allowSimulatedGps: e.target.checked })}
                    className="size-4 accent-primary"
                  />
                </label>
              </div>

              <div className="flex items-center gap-3">
                <Button type="submit" size="sm" disabled={savingOrg}>
                  {savingOrg && <Loader2 className="size-3.5 animate-spin" />}
                  Save settings
                </Button>
                {orgMessage && (
                  <span
                    className={cn(
                      "text-xs",
                      orgMessage.kind === "error"
                        ? "text-destructive"
                        : "text-emerald-600 dark:text-emerald-400"
                    )}
                  >
                    {orgMessage.text}
                  </span>
                )}
              </div>
            </form>
          </section>

          {/* Invite Team Member */}
          <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <UserPlus className="size-4 text-primary" />
              <h3 className="text-sm font-semibold">Invite Team Member</h3>
            </div>
            <form onSubmit={handleInvite} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <Input
                placeholder="Full name"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
              />
              <Input
                type="email"
                placeholder="Work email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <Input
                placeholder="Job title (e.g., Analyst)"
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value)}
              />
              <Input
                placeholder="Department"
                value={inviteDept}
                onChange={(e) => setInviteDept(e.target.value)}
              />
              <Select
                value={inviteAppRole}
                onValueChange={(v) => setInviteAppRole(v as AppRole)}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Access role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="developer">Employee / Developer</SelectItem>
                  <SelectItem value="project_manager">Admin / Project Manager</SelectItem>
                </SelectContent>
              </Select>
              <Button type="submit" disabled={inviting}>
                {inviting ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <UserPlus className="size-3.5" />
                )}
                Add member
              </Button>
            </form>
            {inviteMsg && (
              <p
                className={cn(
                  "text-xs",
                  inviteMsg.kind === "error"
                    ? "text-destructive"
                    : "text-emerald-600 dark:text-emerald-400"
                )}
              >
                {inviteMsg.text}
              </p>
            )}
          </section>

          {/* Feature Flags */}
          <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Flag className="size-4 text-primary" />
                <div>
                  <h3 className="text-sm font-semibold">Feature Flags</h3>
                  <p className="text-xs text-muted-foreground">
                    Enable or disable optional modules for this workspace. Environment variables (<code className="font-mono text-[11px]">FEATURE_FLAG_*</code>) override org settings.
                  </p>
                </div>
              </div>
              {flagMessage && (
                <span
                  className={cn(
                    "text-xs",
                    flagMessage.kind === "error"
                      ? "text-destructive"
                      : "text-emerald-600 dark:text-emerald-400"
                  )}
                >
                  {flagMessage.text}
                </span>
              )}
            </div>

            {featureFlagsRes.data && !featureFlagsRes.data.tableAvailable && (
              <p className="text-xs text-amber-600 dark:text-amber-400 border border-amber-500/30 bg-amber-500/5 px-3 py-2">
                Using default values and environment overrides. Run{" "}
                <code className="font-mono">supabase/migrations/20261226_org_feature_flags.sql</code>{" "}
                to persist per-org flag changes.
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {(featureFlagsRes.data?.items ?? []).map((flag) => {
                const disabled =
                  flag.lockedByEnv || togglingFlagKey === flag.key;
                return (
                  <label
                    key={flag.key}
                    className={cn(
                      "flex items-start justify-between gap-3 border border-border p-3 text-xs",
                      disabled ? "opacity-75 cursor-not-allowed" : "cursor-pointer hover:bg-muted/30"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-medium text-foreground">
                          {flag.label}
                        </span>
                        <span
                          className={cn(
                            "text-[9px] font-mono uppercase px-1.5 py-0.5 border",
                            flag.source === "env"
                              ? "border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10"
                              : flag.source === "org"
                                ? "border-primary/40 text-primary bg-primary/10"
                                : "border-border text-muted-foreground"
                          )}
                        >
                          {flag.source}
                        </span>
                      </div>
                      <p className="text-muted-foreground text-[11px] mt-1">
                        {flag.description}
                      </p>
                      {flag.lockedByEnv && (
                        <p className="text-[10px] font-mono text-muted-foreground mt-1">
                          Locked by {flag.envVar}
                        </p>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={flag.enabled}
                      disabled={disabled}
                      onChange={(e) => handleToggleFlag(flag.key, e.target.checked)}
                      className="size-4 accent-primary mt-0.5 shrink-0"
                    />
                  </label>
                );
              })}
            </div>
          </section>

          {/* Payroll-Ready Exports */}
          {payrollExportEnabled && (
          <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div>
                <h3 className="text-sm font-semibold">Payroll-Ready Exports</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Download monthly attendance summaries with regular hours,
                  overtime, absent days, and check-in method counts.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <MonthPicker value={payrollMonth} onChange={setPayrollMonth} />
                <a
                  href={payrollCsvHref}
                  className="inline-flex h-9 items-center gap-1.5 bg-foreground text-background px-3.5 text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <Download className="size-3.5" />
                  Export CSV
                </a>
              </div>
            </div>
          </section>
          )}

          {/* Outbound Webhooks */}
          {webhooksEnabled && (
          <section className="rounded-lg border border-border/80 bg-card shadow-xs p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <Webhook className="size-4 text-primary" />
              <div>
                <h3 className="text-sm font-semibold">Outbound Webhooks</h3>
                <p className="text-xs text-muted-foreground">
                  Send HMAC-SHA256 signed events to Slack, Zapier, n8n, or your
                  HRIS/payroll backend.
                </p>
              </div>
            </div>

            <form
              onSubmit={handleCreateWebhook}
              className="border border-border p-4 bg-background/50 flex flex-col gap-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  placeholder="Webhook name (e.g., Payroll Sync)"
                  required
                  value={whName}
                  onChange={(e) => setWhName(e.target.value)}
                />
                <Input
                  type="url"
                  placeholder="https://hooks.example.com/presently"
                  required
                  value={whUrl}
                  onChange={(e) => setWhUrl(e.target.value)}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {WEBHOOK_EVENTS.map((ev) => {
                    const selected = whEvents.includes(ev.id);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => toggleWhEvent(ev.id)}
                        className={cn(
                          "px-2.5 h-7 text-[11px] font-mono border transition-colors",
                          selected
                            ? "bg-primary/10 border-primary text-foreground"
                            : "border-border text-muted-foreground"
                        )}
                      >
                        {ev.label}
                      </button>
                    );
                  })}
                </div>
                <Button type="submit" size="sm" disabled={creatingWh}>
                  {creatingWh ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Plus className="size-3.5" />
                  )}
                  Add webhook
                </Button>
              </div>
              {whError && <p className="text-xs text-destructive">{whError}</p>}
            </form>

            {newSecret && (
              <div className="border border-primary/40 bg-primary/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-mono uppercase text-primary font-semibold">
                    Signing secret (copy now — shown once)
                  </p>
                  <code className="text-xs font-mono break-all text-foreground">
                    {newSecret}
                  </code>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="self-start sm:self-auto shrink-0"
                  onClick={() => {
                    navigator.clipboard
                      .writeText(newSecret)
                      .then(() => {
                        setCopiedSecret(true);
                        window.setTimeout(() => setCopiedSecret(false), 2000);
                      })
                      .catch(() => {
                        setWhError("Clipboard unavailable — copy the signing secret manually.");
                      });
                  }}
                >
                  {copiedSecret ? (
                    <Check className="size-3.5 text-primary" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copiedSecret ? "Copied" : "Copy"}
                </Button>
              </div>
            )}

            {testResult && (
              <p
                className={cn(
                  "text-xs font-mono border p-2.5",
                  testResult.kind === "error"
                    ? "bg-destructive/5 border-destructive/30 text-destructive"
                    : "bg-primary/5 border-primary/30 text-foreground"
                )}
              >
                {testResult.text}
              </p>
            )}

            <div className="flex flex-col divide-y divide-border border border-border">
              {(webhooksRes.data ?? []).length === 0 ? (
                <p className="text-xs text-muted-foreground p-4 text-center">
                  No webhooks configured yet.
                </p>
              ) : (
                (webhooksRes.data ?? []).map((wh) => (
                  <div
                    key={wh.id}
                    className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-xs font-semibold text-foreground">
                          {wh.name}
                        </p>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 bg-muted border border-border text-muted-foreground">
                          {wh.secretPreview}
                        </span>
                      </div>
                      <p className="text-[11px] font-mono text-muted-foreground truncate mt-0.5">
                        {wh.url}
                      </p>
                      <p className="text-[10px] text-muted-foreground mt-1">
                        Events: {wh.events.join(", ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testingWhId === wh.id}
                        onClick={() => void handleTestWebhook(wh)}
                      >
                        {testingWhId === wh.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Send className="size-3.5" />
                        )}
                        Test ping
                      </Button>
                      {confirmDeleteWhId === wh.id ? (
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="sm"
                            variant="destructive"
                            onClick={() => void handleDeleteWebhook(wh.id)}
                          >
                            Confirm
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmDeleteWhId(null)}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          aria-label={`Delete webhook ${wh.name}`}
                          onClick={() => setConfirmDeleteWhId(wh.id)}
                        >
                          <Trash2 className="size-3.5 text-destructive" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
          )}
        </>
      )}
    </div>
  );
}
