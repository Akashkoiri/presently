import crypto from "crypto";
import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import type {
  AppRole,
  AttendanceRecord,
  AttendanceSource,
  CheckType,
  GeofenceOffice,
  GeoValidationResult,
  TeamMember,
  VerificationStatus,
} from "./types";
import { validateLocationAgainstOffice } from "./geo";
import { generateKioskSecret } from "./kiosk";

export const DEFAULT_ORG_ID = "org-default";

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

interface OfficeRow {
  id: string;
  org_id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  radius_meters: number;
  max_accuracy_meters: number;
  timezone: string;
  kiosk_secret: string | null;
  is_default: boolean;
  created_at: Date | string;
}

interface TeamRow {
  id: string;
  org_id: string;
  name: string;
  initials: string;
  role: string;
  app_role: AppRole;
  department: string;
  email: string;
  default_office_id: string | null;
  current_status: TeamMember["currentStatus"];
  last_check_time: Date | string | null;
  last_office_name: string | null;
  last_distance_meters: number | null;
}

interface RecordRow {
  id: string;
  org_id: string;
  employee_id: string;
  employee_name: string;
  employee_role: string;
  office_id: string | null;
  office_name: string;
  type: CheckType;
  timestamp: Date | string;
  status: VerificationStatus;
  distance_meters: number;
  radius_meters: number;
  accuracy_meters: number;
  lat: number;
  lng: number;
  source: AttendanceSource;
  reason: string | null;
}

const OFFICE_SELECT =
  "id, org_id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, timezone, kiosk_secret, is_default, created_at";

const TEAM_SELECT =
  "id, org_id, name, initials, role, app_role, department, email, default_office_id, current_status, last_check_time, last_office_name, last_distance_meters";

const RECORD_SELECT =
  'id, org_id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, reason';

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapOffice(row: OfficeRow, includeSecret = false): GeofenceOffice {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    code: row.code,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    radiusMeters: row.radius_meters,
    maxAccuracyMeters: row.max_accuracy_meters,
    timezone: row.timezone || "Asia/Kolkata",
    ...(includeSecret && row.kiosk_secret ? { kioskSecret: row.kiosk_secret } : {}),
    ...(row.is_default ? { isDefault: true } : {}),
    createdAt: toIso(row.created_at),
  };
}

function mapTeamMember(row: TeamRow): TeamMember {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    initials: row.initials,
    role: row.role,
    appRole: row.app_role === "project_manager" ? "project_manager" : "developer",
    department: row.department,
    email: row.email,
    defaultOfficeId: row.default_office_id ?? "",
    currentStatus: row.current_status,
    ...(row.last_check_time ? { lastCheckTime: toIso(row.last_check_time) } : {}),
    ...(row.last_office_name ? { lastOfficeName: row.last_office_name } : {}),
    ...(row.last_distance_meters !== null
      ? { lastDistanceMeters: row.last_distance_meters }
      : {}),
  };
}

function mapRecord(row: RecordRow): AttendanceRecord {
  return {
    id: row.id,
    orgId: row.org_id,
    employeeId: row.employee_id,
    employeeName: row.employee_name,
    employeeRole: row.employee_role,
    officeId: row.office_id ?? "",
    officeName: row.office_name,
    type: row.type,
    timestamp: toIso(row.timestamp),
    status: row.status,
    distanceMeters: row.distance_meters,
    radiusMeters: row.radius_meters,
    accuracyMeters: row.accuracy_meters,
    coords: {
      lat: row.lat,
      lng: row.lng,
    },
    source: row.source,
    ...(row.reason ? { reason: row.reason } : {}),
  };
}

export async function seedDatabaseIfEmpty(client?: PoolClient): Promise<void> {
  // Migration handles seeding org-default; keep this as a fast no-op check
  // so existing callers stay compatible.
  if (client) {
    await client.query(
      `insert into public.organizations (id, name, slug)
       values ($1, 'Presently HQ', 'presently-hq')
       on conflict (id) do nothing`,
      [DEFAULT_ORG_ID]
    );
  }
}

export async function resolveMemberForAuthUser(input: {
  id: string;
  email: string;
  name?: string;
  preferredOrgId?: string | null;
  allowCreate?: boolean;
}): Promise<TeamMember | null> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const allowCreate = input.allowCreate !== false;

  return withTransaction(async (client) => {
    // 1. Respect preferredOrgId switch if user belongs to that org by auth_user_id or unlinked email
    if (input.preferredOrgId) {
      const preferred = await client.query<TeamRow>(
        `select ${TEAM_SELECT}
         from public.team_members
         where org_id = $1 and (auth_user_id = $2 or (lower(email) = $3 and auth_user_id is null))
         limit 1`,
        [input.preferredOrgId, input.id, normalizedEmail]
      );
      if (preferred.rows[0]) {
        return mapTeamMember(preferred.rows[0]);
      }
      if (!allowCreate) return null;
    }

    // 2. Existing linked auth_user_id
    const linked = await client.query<TeamRow>(
      `select ${TEAM_SELECT} from public.team_members where auth_user_id = $1 limit 1`,
      [input.id]
    );
    if (linked.rows[0]) {
      return mapTeamMember(linked.rows[0]);
    }

    // 3. Link oldest pending invited member by email deterministically
    const byEmail = await client.query<TeamRow>(
      `update public.team_members
       set auth_user_id = $1
       where id = (
         select id from public.team_members
         where lower(email) = $2 and auth_user_id is null
         order by created_at asc
         limit 1
       )
       returning ${TEAM_SELECT}`,
      [input.id, normalizedEmail]
    );
    if (byEmail.rows[0]) {
      return mapTeamMember(byEmail.rows[0]);
    }

    if (!allowCreate) return null;

    // 4. First-time sign-in: provision in default org
    const defaultOfficeRes = await client.query<{ id: string }>(
      `select id from public.geofence_offices
       where org_id = $1
       order by is_default desc, created_at asc
       limit 1`,
      [DEFAULT_ORG_ID]
    );
    const defaultOfficeId = defaultOfficeRes.rows[0]?.id ?? null;

    const fallbackName =
      input.name?.trim() ||
      normalizedEmail.split("@")[0].replace(/[._-]+/g, " ") ||
      "Team Member";
    const memberId = `emp-${input.id.slice(0, 8)}-${Math.random()
      .toString(36)
      .slice(2, 5)}`;

    const inserted = await client.query<TeamRow>(
      `insert into public.team_members
         (id, org_id, auth_user_id, name, initials, role, app_role, department, email, default_office_id, current_status)
       values ($1, $2, $3, $4, $5, 'Developer', 'developer', 'Engineering', $6, $7, 'pending')
       returning ${TEAM_SELECT}`,
      [
        memberId,
        DEFAULT_ORG_ID,
        input.id,
        fallbackName,
        deriveInitials(fallbackName),
        normalizedEmail,
        defaultOfficeId,
      ]
    );
    return mapTeamMember(inserted.rows[0]);
  });
}

export async function listOffices(
  orgId: string = DEFAULT_ORG_ID,
  includeSecrets = false
): Promise<GeofenceOffice[]> {
  const { rows } = await query<OfficeRow>(
    `select ${OFFICE_SELECT}
     from public.geofence_offices
     where org_id = $1
     order by is_default desc, created_at asc`,
    [orgId]
  );
  return rows.map((row) => mapOffice(row, includeSecrets));
}

export async function getOfficeById(
  id: string,
  includeSecret = false
): Promise<GeofenceOffice | null> {
  const { rows } = await query<OfficeRow>(
    `select ${OFFICE_SELECT}
     from public.geofence_offices
     where id = $1
     limit 1`,
    [id]
  );
  if (!rows[0]) return null;
  if (includeSecret && !rows[0].kiosk_secret) {
    const newSecret = generateKioskSecret();
    await query(
      `update public.geofence_offices set kiosk_secret = $1 where id = $2`,
      [newSecret, id]
    );
    rows[0].kiosk_secret = newSecret;
  }
  return mapOffice(rows[0], includeSecret);
}

export async function createOffice(
  orgId: string,
  input: {
    name: string;
    code?: string;
    address: string;
    lat: number;
    lng: number;
    radiusMeters: number;
    maxAccuracyMeters: number;
    timezone?: string;
  }
): Promise<GeofenceOffice> {
  const id = `office-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const normalizedCode = input.code?.trim().toUpperCase();
  const kioskSecret = generateKioskSecret();
  const timezone = input.timezone?.trim() || "Asia/Kolkata";

  const { rows } = normalizedCode
    ? await query<OfficeRow>(
        `insert into public.geofence_offices
           (id, org_id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, timezone, kiosk_secret, is_default, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, false, now())
         returning ${OFFICE_SELECT}`,
        [
          id,
          orgId,
          input.name,
          normalizedCode,
          input.address,
          input.lat,
          input.lng,
          input.radiusMeters,
          input.maxAccuracyMeters,
          timezone,
          kioskSecret,
        ]
      )
    : await query<OfficeRow>(
        `insert into public.geofence_offices
           (id, org_id, name, address, lat, lng, radius_meters, max_accuracy_meters, timezone, kiosk_secret, is_default, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, now())
         returning ${OFFICE_SELECT}`,
        [
          id,
          orgId,
          input.name,
          input.address,
          input.lat,
          input.lng,
          input.radiusMeters,
          input.maxAccuracyMeters,
          timezone,
          kioskSecret,
        ]
      );
  return mapOffice(rows[0], true);
}

export async function updateOffice(
  orgId: string,
  id: string,
  patch: Partial<GeofenceOffice>
): Promise<GeofenceOffice | null> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (typeof patch.name === "string" && patch.name.trim()) {
    params.push(patch.name.trim());
    sets.push(`name = $${params.length}`);
  }
  if (typeof patch.code === "string" && patch.code.trim()) {
    params.push(patch.code.trim().toUpperCase());
    sets.push(`code = $${params.length}`);
  }
  if (typeof patch.address === "string") {
    params.push(patch.address.trim());
    sets.push(`address = $${params.length}`);
  }
  if (typeof patch.timezone === "string" && patch.timezone.trim()) {
    params.push(patch.timezone.trim());
    sets.push(`timezone = $${params.length}`);
  }
  if (
    typeof patch.lat === "number" &&
    Number.isFinite(patch.lat) &&
    patch.lat >= -90 &&
    patch.lat <= 90
  ) {
    params.push(Number(patch.lat.toFixed(6)));
    sets.push(`lat = $${params.length}`);
  }
  if (
    typeof patch.lng === "number" &&
    Number.isFinite(patch.lng) &&
    patch.lng >= -180 &&
    patch.lng <= 180
  ) {
    params.push(Number(patch.lng.toFixed(6)));
    sets.push(`lng = $${params.length}`);
  }
  if (
    typeof patch.radiusMeters === "number" &&
    Number.isFinite(patch.radiusMeters) &&
    patch.radiusMeters >= 20 &&
    patch.radiusMeters <= 5000
  ) {
    params.push(Math.round(patch.radiusMeters));
    sets.push(`radius_meters = $${params.length}`);
  }
  if (
    typeof patch.maxAccuracyMeters === "number" &&
    Number.isFinite(patch.maxAccuracyMeters) &&
    patch.maxAccuracyMeters >= 10 &&
    patch.maxAccuracyMeters <= 500
  ) {
    params.push(Math.round(patch.maxAccuracyMeters));
    sets.push(`max_accuracy_meters = $${params.length}`);
  }

  if (sets.length === 0) {
    const existing = await query<OfficeRow>(
      `select ${OFFICE_SELECT} from public.geofence_offices where id = $1 and org_id = $2`,
      [id, orgId]
    );
    return existing.rows[0] ? mapOffice(existing.rows[0]) : null;
  }

  params.push(id, orgId);
  const { rows } = await query<OfficeRow>(
    `update public.geofence_offices
     set ${sets.join(", ")}
     where id = $${params.length - 1} and org_id = $${params.length}
     returning ${OFFICE_SELECT}`,
    params
  );
  return rows[0] ? mapOffice(rows[0]) : null;
}

export async function deleteOffice(
  orgId: string,
  id: string
): Promise<{ deleted: true } | { error: string } | { notFound: true }> {
  return withTransaction(async (client) => {
    // Lock parent organization row to serialize concurrent office deletions
    await client.query(
      "select id from public.organizations where id = $1 for update",
      [orgId]
    );
    const countRes = await client.query<{ count: string }>(
      "select count(*)::text as count from public.geofence_offices where org_id = $1",
      [orgId]
    );
    if (Number(countRes.rows[0]?.count ?? 0) <= 1) {
      return { error: "At least one geofence office must remain configured." };
    }
    const delRes = await client.query(
      "delete from public.geofence_offices where id = $1 and org_id = $2 returning id",
      [id, orgId]
    );
    if (delRes.rowCount === 0) {
      return { notFound: true };
    }
    return { deleted: true };
  });
}

export async function listTeam(orgId: string = DEFAULT_ORG_ID): Promise<TeamMember[]> {
  const { rows } = await query<TeamRow>(
    `select ${TEAM_SELECT}
     from public.team_members
     where org_id = $1
     order by app_role desc, name asc`,
    [orgId]
  );
  return rows.map(mapTeamMember);
}

export async function getMemberById(
  id: string,
  orgId?: string
): Promise<TeamMember | null> {
  const { rows } = orgId
    ? await query<TeamRow>(
        `select ${TEAM_SELECT} from public.team_members where id = $1 and org_id = $2 limit 1`,
        [id, orgId]
      )
    : await query<TeamRow>(
        `select ${TEAM_SELECT} from public.team_members where id = $1 limit 1`,
        [id]
      );
  return rows[0] ? mapTeamMember(rows[0]) : null;
}

export async function updateMemberAppRole(
  orgId: string,
  memberId: string,
  appRole: AppRole
): Promise<
  | { member: TeamMember }
  | { notFound: true }
  | { error: string }
> {
  return withTransaction(async (client) => {
    // Lock parent organization row to prevent concurrent PM demotions leaving 0 PMs
    await client.query(
      "select id from public.organizations where id = $1 for update",
      [orgId]
    );
    const currentRes = await client.query<TeamRow>(
      `select ${TEAM_SELECT}
       from public.team_members
       where id = $1 and org_id = $2
       for update`,
      [memberId, orgId]
    );
    if (!currentRes.rows[0]) {
      return { notFound: true };
    }

    if (
      currentRes.rows[0].app_role === "project_manager" &&
      appRole === "developer"
    ) {
      const pmCountRes = await client.query<{ count: string }>(
        "select count(*)::text as count from public.team_members where org_id = $1 and app_role = 'project_manager'",
        [orgId]
      );
      if (Number(pmCountRes.rows[0]?.count ?? 0) <= 1) {
        return {
          error: "At least one Project Manager must remain on the team.",
        };
      }
    }

    const updatedRes = await client.query<TeamRow>(
      `update public.team_members
       set app_role = $1
       where id = $2 and org_id = $3
       returning ${TEAM_SELECT}`,
      [appRole, memberId, orgId]
    );
    return { member: mapTeamMember(updatedRes.rows[0]) };
  });
}

export async function listRecords(
  orgId: string = DEFAULT_ORG_ID,
  filters?: {
    status?: string | null;
    officeId?: string | null;
    employeeId?: string | null;
    q?: string | null;
  }
): Promise<AttendanceRecord[]> {
  const clauses: string[] = ["org_id = $1"];
  const params: unknown[] = [orgId];

  const statusFilter = filters?.status?.trim();
  if (
    statusFilter === "verified" ||
    statusFilter === "rejected" ||
    statusFilter === "low_accuracy"
  ) {
    params.push(statusFilter);
    clauses.push(`status = $${params.length}`);
  } else if (statusFilter !== "all") {
    clauses.push("status = 'verified'");
  }

  if (filters?.employeeId) {
    params.push(filters.employeeId);
    clauses.push(`employee_id = $${params.length}`);
  }
  if (filters?.officeId && filters.officeId !== "all") {
    params.push(filters.officeId);
    clauses.push(`office_id = $${params.length}`);
  }
  const q = filters?.q?.trim();
  if (q) {
    params.push(`%${q}%`);
    const idx = params.length;
    clauses.push(
      `(employee_name ilike $${idx} or office_name ilike $${idx} or coalesce(reason, '') ilike $${idx})`
    );
  }

  const { rows } = await query<RecordRow>(
    `select ${RECORD_SELECT}
     from public.attendance_records
     where ${clauses.join(" and ")}
     order by "timestamp" desc`,
    params
  );
  return rows.map(mapRecord);
}

export async function recordAttendanceCheck(input: {
  orgId: string;
  employeeId: string;
  officeId: string;
  type: CheckType;
  lat: number;
  lng: number;
  accuracyMeters: number;
  source: AttendanceSource;
}): Promise<
  | { notFound: true }
  | { notFound: false; conflict: string; record: null; validation: null }
  | {
      notFound: false;
      conflict?: undefined;
      record: AttendanceRecord | null;
      validation: GeoValidationResult;
    }
> {
  return withTransaction(async (client) => {
    const officeRes = await client.query<OfficeRow>(
      `select ${OFFICE_SELECT}
       from public.geofence_offices
       where id = $1 and org_id = $2`,
      [input.officeId, input.orgId]
    );
    if (!officeRes.rows[0]) {
      return { notFound: true as const };
    }
    const office = mapOffice(officeRes.rows[0]);

    const userRes = await client.query<TeamRow>(
      `select ${TEAM_SELECT}
       from public.team_members
       where id = $1 and org_id = $2
       for update`,
      [input.employeeId, input.orgId]
    );
    if (!userRes.rows[0]) {
      return { notFound: true as const };
    }
    const user = mapTeamMember(userRes.rows[0]);

    if (input.type === "check_in" && user.currentStatus === "in_office") {
      return {
        notFound: false as const,
        conflict: "You are already checked in. Please check out first.",
        record: null,
        validation: null,
      };
    }
    if (input.type === "check_out" && user.currentStatus !== "in_office") {
      return {
        notFound: false as const,
        conflict: "You are not currently checked in.",
        record: null,
        validation: null,
      };
    }

    const validation = validateLocationAgainstOffice(
      {
        lat: input.lat,
        lng: input.lng,
        accuracyMeters: input.accuracyMeters,
      },
      office
    );

    if (validation.status !== "verified") {
      return { notFound: false as const, record: null, validation };
    }

    const recordId = `rec-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    const insertRes = await client.query<RecordRow>(
      `insert into public.attendance_records
         (id, org_id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       returning ${RECORD_SELECT}`,
      [
        recordId,
        input.orgId,
        user.id,
        user.name,
        user.role,
        office.id,
        office.name,
        input.type,
        nowIso,
        validation.status,
        validation.distanceMeters,
        office.radiusMeters,
        validation.accuracyMeters,
        Number(input.lat.toFixed(6)),
        Number(input.lng.toFixed(6)),
        input.source,
        validation.reason,
      ]
    );
    const record = mapRecord(insertRes.rows[0]);

    const nextStatus = input.type === "check_in" ? "in_office" : "clocked_out";
    await client.query(
      `update public.team_members
       set current_status = $1,
           last_check_time = $2,
           last_office_name = $3,
           last_distance_meters = $4
       where id = $5 and org_id = $6`,
      [
        nextStatus,
        record.timestamp,
        office.name,
        validation.distanceMeters,
        user.id,
        input.orgId,
      ]
    );

    return {
      notFound: false as const,
      record,
      validation,
    };
  });
}

export async function recordKioskAttendanceCheck(input: {
  orgId: string;
  employeeId: string;
  officeId: string;
  type: CheckType;
}): Promise<
  | { notFound: true }
  | { notFound: false; conflict: string }
  | { notFound: false; conflict?: undefined; record: AttendanceRecord }
> {
  return withTransaction(async (client) => {
    const officeRes = await client.query<OfficeRow>(
      `select ${OFFICE_SELECT}
       from public.geofence_offices
       where id = $1 and org_id = $2`,
      [input.officeId, input.orgId]
    );
    if (!officeRes.rows[0]) return { notFound: true as const };
    const office = mapOffice(officeRes.rows[0]);

    const userRes = await client.query<TeamRow>(
      `select ${TEAM_SELECT}
       from public.team_members
       where id = $1 and org_id = $2
       for update`,
      [input.employeeId, input.orgId]
    );
    if (!userRes.rows[0]) return { notFound: true as const };
    const user = mapTeamMember(userRes.rows[0]);

    if (input.type === "check_in" && user.currentStatus === "in_office") {
      return {
        notFound: false as const,
        conflict: "You are already checked in. Please check out first.",
      };
    }
    if (input.type === "check_out" && user.currentStatus !== "in_office") {
      return {
        notFound: false as const,
        conflict: "You are not currently checked in.",
      };
    }

    const recordId = `rec-${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const reason = `Verified via rotating reception QR kiosk at ${office.name}.`;

    const insertRes = await client.query<RecordRow>(
      `insert into public.attendance_records
         (id, org_id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'verified', 0, $10, 0, $11, $12, 'qr_kiosk', $13)
       returning ${RECORD_SELECT}`,
      [
        recordId,
        input.orgId,
        user.id,
        user.name,
        user.role,
        office.id,
        office.name,
        input.type,
        nowIso,
        office.radiusMeters,
        office.lat,
        office.lng,
        reason,
      ]
    );
    const record = mapRecord(insertRes.rows[0]);

    const nextStatus = input.type === "check_in" ? "in_office" : "clocked_out";
    await client.query(
      `update public.team_members
       set current_status = $1,
           last_check_time = $2,
           last_office_name = $3,
           last_distance_meters = 0
       where id = $4 and org_id = $5`,
      [nextStatus, record.timestamp, office.name, user.id, input.orgId]
    );

    return { notFound: false as const, record };
  });
}

export async function getActiveSessionForUser(
  orgId: string,
  employeeId: string
): Promise<AttendanceRecord | null> {
  const { rows } = await query<RecordRow>(
    `select ${RECORD_SELECT}
     from public.attendance_records
     where org_id = $1 and employee_id = $2 and status = 'verified'
     order by "timestamp" desc
     limit 1`,
    [orgId, employeeId]
  );
  const latest = rows[0] ? mapRecord(rows[0]) : null;
  return latest && latest.type === "check_in" ? latest : null;
}

export async function getTeamPresenceMetrics(
  orgId: string,
  isPm: boolean,
  currentUserStatus: TeamMember["currentStatus"]
): Promise<{ inOfficeCount: number; totalTeamCount: number; officeCount: number }> {
  const [teamAgg, officeAgg] = await Promise.all([
    isPm
      ? query<{ in_office: string; total: string }>(
          `select
             count(*) filter (where current_status = 'in_office')::text as in_office,
             count(*)::text as total
           from public.team_members
           where org_id = $1`,
          [orgId]
        )
      : Promise.resolve({
          rows: [
            {
              in_office: currentUserStatus === "in_office" ? "1" : "0",
              total: "1",
            },
          ],
        }),
    query<{ count: string }>(
      "select count(*)::text as count from public.geofence_offices where org_id = $1",
      [orgId]
    ),
  ]);

  return {
    inOfficeCount: Number(teamAgg.rows[0]?.in_office ?? 0),
    totalTeamCount: Number(teamAgg.rows[0]?.total ?? 0),
    officeCount: Number(officeAgg.rows[0]?.count ?? 0),
  };
}

export async function getWeeklyHoursForUser(
  orgId: string,
  employeeId: string
): Promise<number> {
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);

  const { rows } = await query<{ type: CheckType; timestamp: Date | string }>(
    `select type, "timestamp"
     from public.attendance_records
     where org_id = $1 and employee_id = $2 and status = 'verified' and "timestamp" >= $3
     order by "timestamp" asc`,
    [orgId, employeeId, weekStart.toISOString()]
  );

  let weeklyMs = 0;
  let openIn: number | null = null;
  for (const r of rows) {
    const t = new Date(r.timestamp).getTime();
    if (r.type === "check_in") {
      openIn = t;
    } else if (r.type === "check_out" && openIn !== null) {
      weeklyMs += Math.max(0, t - openIn);
      openIn = null;
    }
  }
  if (openIn !== null) {
    weeklyMs += Math.max(0, Date.now() - openIn);
  }
  return weeklyMs;
}

export async function getPassRateMetrics(
  orgId: string,
  employeeId?: string | null
): Promise<{
  verificationRate: number;
  flaggedTodayCount: number;
  verifiedTodayCount: number;
}> {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const params: unknown[] = [orgId, todayStart.toISOString()];
  const userClause = employeeId ? `and employee_id = $3` : "";
  if (employeeId) params.push(employeeId);

  const { rows } = await query<{
    total: string;
    verified: string;
    verified_today: string;
    flagged_today: string;
  }>(
    `select
       count(*)::text as total,
       count(*) filter (where status = 'verified')::text as verified,
       count(*) filter (where status = 'verified' and "timestamp" >= $2)::text as verified_today,
       count(*) filter (where status <> 'verified' and "timestamp" >= $2)::text as flagged_today
     from public.attendance_records
     where org_id = $1 ${userClause}`,
    params
  );

  const total = Number(rows[0]?.total ?? 0);
  const verified = Number(rows[0]?.verified ?? 0);
  return {
    verificationRate: Math.round((verified / (total || 1)) * 100),
    verifiedTodayCount: Number(rows[0]?.verified_today ?? 0),
    flaggedTodayCount: Number(rows[0]?.flagged_today ?? 0),
  };
}

export async function getTeamMonthlyStats(
  orgId: string,
  monthKey: string
): Promise<
  Record<
    string,
    { daysPresent: number; totalMs: number; checkIns: number; checkOuts: number }
  >
> {
  const [yearStr, monthStr] = monthKey.split("-");
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1) - 86_400_000);
  const end = new Date(Date.UTC(year, monthIndex + 1, 1) + 86_400_000);

  const { rows } = await query<{
    employee_id: string;
    type: CheckType;
    timestamp: Date | string;
  }>(
    `select employee_id, type, "timestamp"
     from public.attendance_records
     where org_id = $1
       and status = 'verified'
       and "timestamp" >= $2
       and "timestamp" < $3
     order by "timestamp" asc`,
    [orgId, start.toISOString(), end.toISOString()]
  );

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const nowMs = now.getTime();

  const byEmployee = new Map<
    string,
    Array<{ type: CheckType; timestamp: string; dateKey: string }>
  >();

  for (const row of rows) {
    const d = row.timestamp instanceof Date ? row.timestamp : new Date(row.timestamp);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (key.slice(0, 7) !== monthKey) continue;
    const list = byEmployee.get(row.employee_id);
    const item = { type: row.type, timestamp: d.toISOString(), dateKey: key };
    if (list) list.push(item);
    else byEmployee.set(row.employee_id, [item]);
  }

  const result: Record<
    string,
    { daysPresent: number; totalMs: number; checkIns: number; checkOuts: number }
  > = {};

  for (const [employeeId, empRecords] of byEmployee.entries()) {
    const byDate = new Map<string, Array<{ type: CheckType; ms: number }>>();
    let checkIns = 0;
    let checkOuts = 0;
    for (const r of empRecords) {
      if (r.type === "check_in") checkIns++;
      else if (r.type === "check_out") checkOuts++;
      const ms = new Date(r.timestamp).getTime();
      const dayList = byDate.get(r.dateKey);
      if (dayList) dayList.push({ type: r.type, ms });
      else byDate.set(r.dateKey, [{ type: r.type, ms }]);
    }

    let totalMs = 0;
    for (const [dateKey, dayList] of byDate.entries()) {
      let openInMs: number | null = null;
      for (const r of dayList) {
        if (r.type === "check_in") {
          openInMs = r.ms;
        } else if (r.type === "check_out" && openInMs !== null) {
          totalMs += Math.max(0, r.ms - openInMs);
          openInMs = null;
        }
      }
      if (openInMs !== null && dateKey === todayKey) {
        totalMs += Math.max(0, nowMs - openInMs);
      }
    }

    result[employeeId] = {
      daysPresent: byDate.size,
      totalMs,
      checkIns,
      checkOuts,
    };
  }

  return result;
}

export async function listRecentRecords(
  orgId: string,
  limit = 5,
  employeeId?: string | null
): Promise<AttendanceRecord[]> {
  const params: unknown[] = [orgId];
  const clauses = ["org_id = $1", "status = 'verified'"];
  if (employeeId) {
    params.push(employeeId);
    clauses.push(`employee_id = $${params.length}`);
  }
  params.push(limit);

  const { rows } = await query<RecordRow>(
    `select ${RECORD_SELECT}
     from public.attendance_records
     where ${clauses.join(" and ")}
     order by "timestamp" desc
     limit $${params.length}`,
    params
  );
  return rows.map(mapRecord);
}

export async function listRecentRecordsForOffice(
  officeId: string,
  limit = 6
): Promise<AttendanceRecord[]> {
  const { rows } = await query<RecordRow>(
    `select ${RECORD_SELECT}
     from public.attendance_records
     where office_id = $1 and status = 'verified'
     order by "timestamp" desc
     limit $2`,
    [officeId, limit]
  );
  return rows.map(mapRecord);
}

export async function getOfficeStatsMap(
  orgId: string
): Promise<Record<string, { activeMembers: number; totalChecks: number }>> {
  const { rows } = await query<{
    id: string;
    active_members: string | number;
    total_checks: string | number;
  }>(
    `select
       s.id,
       (
         select count(*) from public.team_members m
         where m.org_id = $1 and m.current_status = 'in_office' and m.last_office_name = s.name
       )::int as active_members,
       (
         select count(*) from public.attendance_records r
         where r.org_id = $1 and r.office_id = s.id
       )::int as total_checks
     from public.geofence_offices s
     where s.org_id = $1`,
    [orgId]
  );

  const map: Record<string, { activeMembers: number; totalChecks: number }> = {};
  for (const row of rows) {
    map[row.id] = {
      activeMembers: Number(row.active_members ?? 0),
      totalChecks: Number(row.total_checks ?? 0),
    };
  }
  return map;
}
