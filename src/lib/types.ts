export type CheckType = "check_in" | "check_out";

export type VerificationStatus = "verified" | "rejected" | "low_accuracy";

export type AttendanceSource = "gps" | "simulated" | "qr_kiosk";

export type AppRole = "project_manager" | "developer";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  workdays: number[]; // 0=Sun..6=Sat
  workdayHours: number;
  allowSimulatedGps: boolean;
  kioskEnabled: boolean;
  createdAt: string;
}

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export interface GeofenceOffice {
  id: string;
  orgId: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  timezone: string;
  kioskSecret?: string;
  isDefault?: boolean;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  orgId: string;
  employeeId: string;
  employeeName: string;
  employeeRole: string;
  officeId: string;
  officeName: string;
  type: CheckType;
  timestamp: string; // ISO string
  status: VerificationStatus;
  distanceMeters: number;
  radiusMeters: number;
  accuracyMeters: number;
  coords: {
    lat: number;
    lng: number;
  };
  source: AttendanceSource;
  reason?: string;
}

export interface TeamMember {
  id: string;
  orgId: string;
  name: string;
  initials: string;
  role: string;
  appRole: AppRole;
  department: string;
  email: string;
  defaultOfficeId: string;
  currentStatus: "in_office" | "clocked_out" | "flagged" | "pending";
  lastCheckTime?: string;
  lastOfficeName?: string;
  lastDistanceMeters?: number;
}

export type WebhookEventType =
  | "attendance.check_in"
  | "attendance.check_out"
  | "member.invited"
  | "webhook.test";

export interface WebhookConfig {
  id: string;
  orgId: string;
  name: string;
  url: string;
  secretPreview: string;
  events: WebhookEventType[];
  active: boolean;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  orgId: string;
  event: string;
  payload: Record<string, unknown>;
  responseStatus: number | null;
  responseBody: string | null;
  success: boolean;
  durationMs: number | null;
  createdAt: string;
}

export interface GeoValidationResult {
  status: VerificationStatus;
  distanceMeters: number;
  bearingDeg: number;
  radiusMeters: number;
  accuracyMeters: number;
  maxAccuracyMeters: number;
  reason: string;
}

export interface DatabaseState {
  currentUserId: string;
  offices: GeofenceOffice[];
  team: TeamMember[];
  records: AttendanceRecord[];
}
