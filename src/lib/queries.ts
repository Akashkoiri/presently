import type { TeamMonthlyStat } from "@/lib/attendance-report";
import type { OrgAnalyticsResponse } from "@/lib/analytics";
import type { FeatureFlagItem, FeatureFlagsMap } from "@/lib/feature-flags";
import type {
  AppRole,
  AttendanceRecord,
  GeofenceOffice,
  Organization,
  TeamMember,
  WebhookConfig,
  WebhookDelivery,
} from "@/lib/types";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { cache: "no-store", signal });
  if (!res.ok) {
    let message = "Failed to load data.";
    try {
      const json = (await res.json()) as { error?: string };
      if (json?.error) message = json.error;
    } catch {
      // ignore non-JSON errors
    }
    throw new ApiError(message, res.status);
  }
  return (await res.json()) as T;
}

export const STALE_TIMES = {
  /** Rarely changes during a session */
  me: 5 * 60 * 1000,
  offices: 5 * 60 * 1000,
  /** Moderately dynamic aggregates */
  officeStats: 60 * 1000,
  weeklyHours: 60 * 1000,
  passRate: 60 * 1000,
  /** Frequently updated operational data */
  activeSession: 30 * 1000,
  teamMetrics: 30 * 1000,
  recentActivity: 30 * 1000,
  attendance: 30 * 1000,
  team: 30 * 1000,
} as const;

export const queryKeys = {
  me: ["auth", "me"] as const,
  organizations: ["organizations"] as const,
  offices: ["offices"] as const,
  officeStats: ["offices", "stats"] as const,
  attendance: ["attendance"] as const,
  team: ["team"] as const,
  teamMonthly: (month: string) => ["team", "monthly", month] as const,
  teamMemberDetail: (id: string) => ["team", "detail", id] as const,
  analytics: (range: string) => ["analytics", range] as const,
  webhooks: ["webhooks"] as const,
  webhookDeliveries: (id: string) => ["webhooks", "deliveries", id] as const,
  featureFlags: ["feature-flags"] as const,
  activeSession: ["dashboard", "active-session"] as const,
  teamMetrics: ["dashboard", "team-metrics"] as const,
  weeklyHours: ["dashboard", "weekly-hours"] as const,
  passRate: ["dashboard", "pass-rate"] as const,
  recentActivity: ["dashboard", "recent-activity"] as const,
} as const;

export interface TeamMetricsResponse {
  inOfficeCount: number;
  totalTeamCount: number;
  officeCount: number;
}

export interface PassRateResponse {
  verificationRate: number;
  flaggedTodayCount: number;
  verifiedTodayCount: number;
}

export interface OfficeStatsEntry {
  activeMembers: number;
  totalChecks: number;
}

export function fetchMe(signal?: AbortSignal): Promise<TeamMember> {
  return fetchJson<{ user: TeamMember }>("/api/auth/me", signal).then(
    (r) => r.user
  );
}

export function fetchOffices(signal?: AbortSignal): Promise<GeofenceOffice[]> {
  return fetchJson<{ offices: GeofenceOffice[] }>("/api/offices", signal).then(
    (r) => r.offices
  );
}

export function fetchOfficeStats(
  signal?: AbortSignal
): Promise<Record<string, OfficeStatsEntry>> {
  return fetchJson<{ stats: Record<string, OfficeStatsEntry> }>(
    "/api/offices/stats",
    signal
  ).then((r) => r.stats);
}

export function fetchAttendance(
  signal?: AbortSignal
): Promise<AttendanceRecord[]> {
  return fetchJson<{ records: AttendanceRecord[] }>(
    "/api/attendance",
    signal
  ).then((r) => r.records);
}

export function fetchTeam(signal?: AbortSignal): Promise<TeamMember[]> {
  return fetchJson<{ team: TeamMember[] }>("/api/team", signal).then(
    (r) => r.team
  );
}

export interface TeamWithStatsResponse {
  team: TeamMember[];
  month: string;
  monthlyStats: Record<string, TeamMonthlyStat>;
}

export function fetchTeamWithStats(
  month: string,
  signal?: AbortSignal
): Promise<TeamWithStatsResponse> {
  return fetchJson<TeamWithStatsResponse>(
    `/api/team?month=${encodeURIComponent(month)}`,
    signal
  );
}

export interface TeamMemberDetailResponse {
  member: TeamMember;
  records: AttendanceRecord[];
}

export function fetchTeamMemberDetail(
  id: string,
  signal?: AbortSignal
): Promise<TeamMemberDetailResponse> {
  return fetchJson<TeamMemberDetailResponse>(
    `/api/team/${encodeURIComponent(id)}`,
    signal
  );
}

export function fetchActiveSession(
  signal?: AbortSignal
): Promise<AttendanceRecord | null> {
  return fetchJson<{ activeSession: AttendanceRecord | null }>(
    "/api/dashboard/active-session",
    signal
  ).then((r) => r.activeSession);
}

export function fetchTeamMetrics(
  signal?: AbortSignal
): Promise<TeamMetricsResponse> {
  return fetchJson<TeamMetricsResponse>("/api/dashboard/team-metrics", signal);
}

export function fetchWeeklyHours(signal?: AbortSignal): Promise<number> {
  return fetchJson<{ weeklyMs: number }>(
    "/api/dashboard/weekly-hours",
    signal
  ).then((r) => r.weeklyMs);
}

export function fetchPassRate(
  signal?: AbortSignal
): Promise<PassRateResponse> {
  return fetchJson<PassRateResponse>("/api/dashboard/pass-rate", signal);
}

export function fetchRecentActivity(
  signal?: AbortSignal
): Promise<AttendanceRecord[]> {
  return fetchJson<{ recentRecords: AttendanceRecord[] }>(
    "/api/dashboard/recent-activity",
    signal
  ).then((r) => r.recentRecords);
}

export interface OrganizationsResponse {
  currentOrgId: string;
  currentOrg: Organization | null;
  organizations: Array<Organization & { appRole: AppRole; memberId: string }>;
}

export function fetchOrganizations(
  signal?: AbortSignal
): Promise<OrganizationsResponse> {
  return fetchJson<OrganizationsResponse>("/api/organizations", signal);
}

export function fetchAnalytics(
  range: "7d" | "14d" | "30d",
  signal?: AbortSignal
): Promise<OrgAnalyticsResponse> {
  return fetchJson<OrgAnalyticsResponse>(
    `/api/analytics?range=${encodeURIComponent(range)}`,
    signal
  );
}

export function fetchWebhooks(signal?: AbortSignal): Promise<WebhookConfig[]> {
  return fetchJson<{ webhooks: WebhookConfig[] }>("/api/webhooks", signal).then(
    (r) => r.webhooks
  );
}

export function fetchWebhookDeliveries(
  webhookId: string,
  signal?: AbortSignal
): Promise<WebhookDelivery[]> {
  return fetchJson<{ deliveries: WebhookDelivery[] }>(
    `/api/webhooks/${encodeURIComponent(webhookId)}/deliveries`,
    signal
  ).then((r) => r.deliveries);
}

export interface FeatureFlagsResponse {
  flags: FeatureFlagsMap;
  items: FeatureFlagItem[];
  tableAvailable: boolean;
}

export function fetchFeatureFlags(
  signal?: AbortSignal
): Promise<FeatureFlagsResponse> {
  return fetchJson<FeatureFlagsResponse>("/api/feature-flags", signal);
}
