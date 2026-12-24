export type CheckType = "check_in" | "check_out";

export type VerificationStatus = "verified" | "rejected" | "low_accuracy";

export type AppRole = "project_manager" | "developer";

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracyMeters: number;
}

export interface GeofenceOffice {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
  isDefault?: boolean;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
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
  source: "gps" | "simulated";
  note?: string;
  reason?: string;
}

export interface TeamMember {
  id: string;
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
