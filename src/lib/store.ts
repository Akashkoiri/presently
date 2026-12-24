import type { PoolClient } from "pg";
import { query, withTransaction } from "./db";
import type {
  AppRole,
  AttendanceRecord,
  CheckType,
  DatabaseState,
  GeofenceOffice,
  GeoValidationResult,
  TeamMember,
  VerificationStatus,
} from "./types";
import { offsetCoordinate, validateLocationAgainstOffice } from "./geo";

const DEFAULT_CURRENT_USER_ID = "emp-akash";

function hoursAgo(hours: number, minuteOffset = 0): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - minuteOffset);
  d.setHours(d.getHours() - hours);
  return d.toISOString();
}

function dayTime(daysAgo: number, hour: number, minute: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.toISOString();
}

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildSeedState(): DatabaseState {
  const offices: GeofenceOffice[] = [
    {
      id: "office-hq",
      name: "MG Road HQ",
      code: "BLR-01",
      address: "14 Church Street, Shanthala Nagar, Bengaluru",
      lat: 12.97524,
      lng: 77.60628,
      radiusMeters: 150,
      maxAccuracyMeters: 100,
      isDefault: true,
      createdAt: dayTime(90, 9, 0),
    },
    {
      id: "office-indiranagar",
      name: "Indiranagar Studio",
      code: "BLR-02",
      address: "298 100 Feet Road, HAL 2nd Stage, Bengaluru",
      lat: 12.97189,
      lng: 77.64115,
      radiusMeters: 120,
      maxAccuracyMeters: 100,
      createdAt: dayTime(60, 10, 0),
    },
    {
      id: "office-hsr",
      name: "HSR Operations Hub",
      code: "BLR-03",
      address: "27th Main Road, Sector 1, HSR Layout, Bengaluru",
      lat: 12.91211,
      lng: 77.64455,
      radiusMeters: 200,
      maxAccuracyMeters: 120,
      createdAt: dayTime(45, 9, 30),
    },
  ];

  const team: TeamMember[] = [
    {
      id: "emp-akash",
      name: "Akash Verma",
      initials: "AV",
      role: "Project Manager",
      appRole: "project_manager",
      department: "Engineering",
      email: "akash@presently.local",
      defaultOfficeId: "office-hq",
      currentStatus: "clocked_out",
      lastCheckTime: dayTime(1, 18, 22),
      lastOfficeName: "MG Road HQ",
      lastDistanceMeters: 24,
    },
    {
      id: "emp-meera",
      name: "Meera Nair",
      initials: "MN",
      role: "Product Designer",
      appRole: "developer",
      department: "Design",
      email: "meera@presently.local",
      defaultOfficeId: "office-hq",
      currentStatus: "in_office",
      lastCheckTime: dayTime(0, 9, 8),
      lastOfficeName: "MG Road HQ",
      lastDistanceMeters: 18,
    },
    {
      id: "emp-rohan",
      name: "Rohan Kulkarni",
      initials: "RK",
      role: "Field Lead",
      appRole: "developer",
      department: "Operations",
      email: "rohan@presently.local",
      defaultOfficeId: "office-hsr",
      currentStatus: "in_office",
      lastCheckTime: dayTime(0, 8, 54),
      lastOfficeName: "HSR Operations Hub",
      lastDistanceMeters: 42,
    },
    {
      id: "emp-divya",
      name: "Divya Krishnan",
      initials: "DK",
      role: "Frontend Engineer",
      appRole: "developer",
      department: "Engineering",
      email: "divya@presently.local",
      defaultOfficeId: "office-indiranagar",
      currentStatus: "in_office",
      lastCheckTime: dayTime(0, 9, 17),
      lastOfficeName: "Indiranagar Studio",
      lastDistanceMeters: 31,
    },
    {
      id: "emp-sid",
      name: "Siddharth Menon",
      initials: "SM",
      role: "Operations Analyst",
      appRole: "developer",
      department: "Operations",
      email: "siddharth@presently.local",
      defaultOfficeId: "office-hq",
      currentStatus: "pending",
    },
    {
      id: "emp-ananya",
      name: "Ananya Iyer",
      initials: "AI",
      role: "People Partner",
      appRole: "developer",
      department: "People",
      email: "ananya@presently.local",
      defaultOfficeId: "office-indiranagar",
      currentStatus: "pending",
    },
  ];

  const hq = offices[0];
  const ind = offices[1];
  const hsr = offices[2];

  const records: AttendanceRecord[] = [
    {
      id: "rec-102",
      employeeId: "emp-divya",
      employeeName: "Divya Krishnan",
      employeeRole: "Frontend Engineer",
      officeId: ind.id,
      officeName: ind.name,
      type: "check_in",
      timestamp: dayTime(0, 9, 17),
      status: "verified",
      distanceMeters: 31,
      radiusMeters: ind.radiusMeters,
      accuracyMeters: 11,
      coords: offsetCoordinate(ind.lat, ind.lng, 31, 145),
      source: "gps",
      reason: "Within Indiranagar Studio perimeter (31 m of 120 m radius).",
    },
    {
      id: "rec-103",
      employeeId: "emp-meera",
      employeeName: "Meera Nair",
      employeeRole: "Product Designer",
      officeId: hq.id,
      officeName: hq.name,
      type: "check_in",
      timestamp: dayTime(0, 9, 8),
      status: "verified",
      distanceMeters: 18,
      radiusMeters: hq.radiusMeters,
      accuracyMeters: 9,
      coords: offsetCoordinate(hq.lat, hq.lng, 18, 210),
      source: "gps",
      reason: "Within MG Road HQ perimeter (18 m of 150 m radius).",
      note: "4th floor design bay",
    },
    {
      id: "rec-104",
      employeeId: "emp-rohan",
      employeeName: "Rohan Kulkarni",
      employeeRole: "Field Lead",
      officeId: hsr.id,
      officeName: hsr.name,
      type: "check_in",
      timestamp: dayTime(0, 8, 54),
      status: "verified",
      distanceMeters: 42,
      radiusMeters: hsr.radiusMeters,
      accuracyMeters: 14,
      coords: offsetCoordinate(hsr.lat, hsr.lng, 42, 305),
      source: "gps",
      reason: "Within HSR Operations Hub perimeter (42 m of 200 m radius).",
    },
    {
      id: "rec-105",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: hq.id,
      officeName: hq.name,
      type: "check_out",
      timestamp: dayTime(1, 18, 22),
      status: "verified",
      distanceMeters: 24,
      radiusMeters: hq.radiusMeters,
      accuracyMeters: 12,
      coords: offsetCoordinate(hq.lat, hq.lng, 24, 90),
      source: "gps",
      reason: "Within MG Road HQ perimeter (24 m of 150 m radius).",
    },
    {
      id: "rec-106",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: hq.id,
      officeName: hq.name,
      type: "check_in",
      timestamp: dayTime(1, 9, 11),
      status: "verified",
      distanceMeters: 15,
      radiusMeters: hq.radiusMeters,
      accuracyMeters: 8,
      coords: offsetCoordinate(hq.lat, hq.lng, 15, 18),
      source: "gps",
      reason: "Within MG Road HQ perimeter (15 m of 150 m radius).",
      note: "Sprint planning on floor 3",
    },
    {
      id: "rec-107",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: hq.id,
      officeName: hq.name,
      type: "check_out",
      timestamp: dayTime(2, 18, 45),
      status: "verified",
      distanceMeters: 38,
      radiusMeters: hq.radiusMeters,
      accuracyMeters: 10,
      coords: offsetCoordinate(hq.lat, hq.lng, 38, 240),
      source: "gps",
      reason: "Within MG Road HQ perimeter (38 m of 150 m radius).",
    },
    {
      id: "rec-108",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: hq.id,
      officeName: hq.name,
      type: "check_in",
      timestamp: dayTime(2, 9, 2),
      status: "verified",
      distanceMeters: 21,
      radiusMeters: hq.radiusMeters,
      accuracyMeters: 9,
      coords: offsetCoordinate(hq.lat, hq.lng, 21, 120),
      source: "gps",
      reason: "Within MG Road HQ perimeter (21 m of 150 m radius).",
    },
    {
      id: "rec-110",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: ind.id,
      officeName: ind.name,
      type: "check_out",
      timestamp: dayTime(3, 17, 50),
      status: "verified",
      distanceMeters: 29,
      radiusMeters: ind.radiusMeters,
      accuracyMeters: 11,
      coords: offsetCoordinate(ind.lat, ind.lng, 29, 310),
      source: "gps",
      reason: "Within Indiranagar Studio perimeter (29 m of 120 m radius).",
    },
    {
      id: "rec-111",
      employeeId: "emp-akash",
      employeeName: "Akash Verma",
      employeeRole: "Project Manager",
      officeId: ind.id,
      officeName: ind.name,
      type: "check_in",
      timestamp: dayTime(3, 9, 19),
      status: "verified",
      distanceMeters: 12,
      radiusMeters: ind.radiusMeters,
      accuracyMeters: 7,
      coords: offsetCoordinate(ind.lat, ind.lng, 12, 85),
      source: "gps",
      reason: "Within Indiranagar Studio perimeter (12 m of 120 m radius).",
      note: "Design critique session",
    },
    {
      id: "rec-112",
      employeeId: "emp-rohan",
      employeeName: "Rohan Kulkarni",
      employeeRole: "Field Lead",
      officeId: hsr.id,
      officeName: hsr.name,
      type: "check_in",
      timestamp: hoursAgo(27, 14),
      status: "verified",
      distanceMeters: 55,
      radiusMeters: hsr.radiusMeters,
      accuracyMeters: 13,
      coords: offsetCoordinate(hsr.lat, hsr.lng, 55, 190),
      source: "gps",
      reason: "Within HSR Operations Hub perimeter (55 m of 200 m radius).",
    },
  ];

  records.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );

  return {
    currentUserId: DEFAULT_CURRENT_USER_ID,
    offices,
    team,
    records,
  };
}

interface OfficeRow {
  id: string;
  name: string;
  code: string;
  address: string;
  lat: number;
  lng: number;
  radius_meters: number;
  max_accuracy_meters: number;
  is_default: boolean;
  created_at: Date | string;
}

interface OfficeWithStatsRow extends OfficeRow {
  active_members: string | number;
  total_checks: string | number;
}

interface TeamRow {
  id: string;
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
  source: "gps" | "simulated";
  note: string | null;
  reason: string | null;
}

const TEAM_SELECT =
  "id, name, initials, role, app_role, department, email, default_office_id, current_status, last_check_time, last_office_name, last_distance_meters";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapOffice(row: OfficeRow): GeofenceOffice {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    radiusMeters: row.radius_meters,
    maxAccuracyMeters: row.max_accuracy_meters,
    ...(row.is_default ? { isDefault: true } : {}),
    createdAt: toIso(row.created_at),
  };
}

function mapTeamMember(row: TeamRow): TeamMember {
  return {
    id: row.id,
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
    ...(row.note ? { note: row.note } : {}),
    ...(row.reason ? { reason: row.reason } : {}),
  };
}

declare global {
  var __presentlySeedPromise: Promise<void> | undefined;
}

export async function seedDatabaseIfEmpty(client?: PoolClient): Promise<void> {
  const run = async (c: PoolClient) => {
    const { rows } = await c.query<{ count: string }>(
      "select count(*)::text as count from public.geofence_offices"
    );
    if (Number(rows[0]?.count ?? 0) > 0) return;

    const seed = buildSeedState();

    await c.query(
      `insert into public.app_settings (key, value)
       values ('current_user_id', $1)
       on conflict (key) do nothing`,
      [seed.currentUserId]
    );

    for (const s of seed.offices) {
      await c.query(
        `insert into public.geofence_offices
           (id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         on conflict (id) do nothing`,
        [
          s.id,
          s.name,
          s.code,
          s.address,
          s.lat,
          s.lng,
          s.radiusMeters,
          s.maxAccuracyMeters,
          Boolean(s.isDefault),
          s.createdAt,
        ]
      );
    }

    for (const m of seed.team) {
      await c.query(
        `insert into public.team_members
           (id, name, initials, role, app_role, department, email, default_office_id, current_status, last_check_time, last_office_name, last_distance_meters)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         on conflict (id) do nothing`,
        [
          m.id,
          m.name,
          m.initials,
          m.role,
          m.appRole,
          m.department,
          m.email,
          m.defaultOfficeId || null,
          m.currentStatus,
          m.lastCheckTime ?? null,
          m.lastOfficeName ?? null,
          m.lastDistanceMeters ?? null,
        ]
      );
    }

    for (const r of seed.records) {
      await c.query(
        `insert into public.attendance_records
           (id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, note, reason)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         on conflict (id) do nothing`,
        [
          r.id,
          r.employeeId,
          r.employeeName,
          r.employeeRole,
          r.officeId || null,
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
          r.note ?? null,
          r.reason ?? null,
        ]
      );
    }
  };

  if (client) {
    await run(client);
    return;
  }

  if (!globalThis.__presentlySeedPromise) {
    globalThis.__presentlySeedPromise = withTransaction(run).catch((err) => {
      globalThis.__presentlySeedPromise = undefined;
      throw err;
    });
  }
  await globalThis.__presentlySeedPromise;
}

export async function resolveMemberForAuthUser(input: {
  id: string;
  email: string;
  name?: string;
}): Promise<TeamMember> {
  await seedDatabaseIfEmpty();
  const normalizedEmail = input.email.trim().toLowerCase();

  return withTransaction(async (client) => {
    const linked = await client.query<TeamRow>(
      `select ${TEAM_SELECT} from public.team_members where auth_user_id = $1 limit 1`,
      [input.id]
    );
    if (linked.rows[0]) {
      return mapTeamMember(linked.rows[0]);
    }

    const byEmail = await client.query<TeamRow>(
      `update public.team_members
       set auth_user_id = $1
       where lower(email) = $2 and auth_user_id is null
       returning ${TEAM_SELECT}`,
      [input.id, normalizedEmail]
    );
    if (byEmail.rows[0]) {
      return mapTeamMember(byEmail.rows[0]);
    }

    const defaultOfficeRes = await client.query<{ id: string }>(
      "select id from public.geofence_offices order by is_default desc, created_at asc limit 1"
    );
    const defaultOfficeId = defaultOfficeRes.rows[0]?.id ?? null;

    const fallbackName =
      input.name?.trim() ||
      normalizedEmail.split("@")[0].replace(/[._-]+/g, " ") ||
      "Developer";
    const memberId = `emp-${input.id.slice(0, 8)}-${Math.random()
      .toString(36)
      .slice(2, 5)}`;

    const inserted = await client.query<TeamRow>(
      `insert into public.team_members
         (id, auth_user_id, name, initials, role, app_role, department, email, default_office_id, current_status)
       values ($1, $2, $3, $4, 'Developer', 'developer', 'Engineering', $5, $6, 'pending')
       returning ${TEAM_SELECT}`,
      [
        memberId,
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

export async function readDb(): Promise<DatabaseState> {
  await seedDatabaseIfEmpty();

  const [settingRes, officesRes, teamRes, recordsRes] = await Promise.all([
    query<{ value: string }>(
      "select value from public.app_settings where key = 'current_user_id' limit 1"
    ),
    query<OfficeRow>(
      "select id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at from public.geofence_offices order by is_default desc, created_at asc"
    ),
    query<TeamRow>(
      `select ${TEAM_SELECT} from public.team_members order by name asc`
    ),
    query<RecordRow>(
      `select id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, note, reason
       from public.attendance_records
       order by "timestamp" desc`
    ),
  ]);

  return {
    currentUserId: settingRes.rows[0]?.value ?? DEFAULT_CURRENT_USER_ID,
    offices: officesRes.rows.map(mapOffice),
    team: teamRes.rows.map(mapTeamMember),
    records: recordsRes.rows.map(mapRecord),
  };
}

export async function listOffices(): Promise<GeofenceOffice[]> {
  await seedDatabaseIfEmpty();
  const { rows } = await query<OfficeRow>(
    "select id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at from public.geofence_offices order by is_default desc, created_at asc"
  );
  return rows.map(mapOffice);
}

export async function listOfficesWithStats(): Promise<
  Array<GeofenceOffice & { activeMembers: number; totalChecks: number }>
> {
  await seedDatabaseIfEmpty();
  const { rows } = await query<OfficeWithStatsRow>(
    `select
       s.id,
       s.name,
       s.code,
       s.address,
       s.lat,
       s.lng,
       s.radius_meters,
       s.max_accuracy_meters,
       s.is_default,
       s.created_at,
       (
         select count(*) from public.team_members m
         where m.current_status = 'in_office' and m.last_office_name = s.name
       )::int as active_members,
       (
         select count(*) from public.attendance_records r
         where r.office_id = s.id
       )::int as total_checks
     from public.geofence_offices s
     order by s.is_default desc, s.created_at asc`
  );
  return rows.map((row) => ({
    ...mapOffice(row),
    activeMembers: Number(row.active_members ?? 0),
    totalChecks: Number(row.total_checks ?? 0),
  }));
}

export async function createOffice(input: {
  name: string;
  code?: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  maxAccuracyMeters: number;
}): Promise<GeofenceOffice> {
  await seedDatabaseIfEmpty();
  const id = `office-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const normalizedCode = input.code?.trim().toUpperCase();
  const { rows } = normalizedCode
    ? await query<OfficeRow>(
        `insert into public.geofence_offices
           (id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, false, now())
         returning id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at`,
        [
          id,
          input.name,
          normalizedCode,
          input.address,
          input.lat,
          input.lng,
          input.radiusMeters,
          input.maxAccuracyMeters,
        ]
      )
    : await query<OfficeRow>(
        `insert into public.geofence_offices
           (id, name, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at)
         values ($1, $2, $3, $4, $5, $6, $7, false, now())
         returning id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at`,
        [
          id,
          input.name,
          input.address,
          input.lat,
          input.lng,
          input.radiusMeters,
          input.maxAccuracyMeters,
        ]
      );
  return mapOffice(rows[0]);
}

export async function updateOffice(
  id: string,
  patch: Partial<GeofenceOffice>
): Promise<GeofenceOffice | null> {
  await seedDatabaseIfEmpty();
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
      "select id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at from public.geofence_offices where id = $1",
      [id]
    );
    return existing.rows[0] ? mapOffice(existing.rows[0]) : null;
  }

  params.push(id);
  const { rows } = await query<OfficeRow>(
    `update public.geofence_offices
     set ${sets.join(", ")}
     where id = $${params.length}
     returning id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at`,
    params
  );
  return rows[0] ? mapOffice(rows[0]) : null;
}

export async function deleteOffice(
  id: string
): Promise<{ deleted: true } | { error: string } | { notFound: true }> {
  await seedDatabaseIfEmpty();
  return withTransaction(async (client) => {
    const countRes = await client.query<{ count: string }>(
      "select count(*)::text as count from public.geofence_offices"
    );
    if (Number(countRes.rows[0]?.count ?? 0) <= 1) {
      return { error: "At least one geofence office must remain configured." };
    }
    const delRes = await client.query(
      "delete from public.geofence_offices where id = $1 returning id",
      [id]
    );
    if (delRes.rowCount === 0) {
      return { notFound: true };
    }
    return { deleted: true };
  });
}

export async function listTeam(): Promise<TeamMember[]> {
  await seedDatabaseIfEmpty();
  const { rows } = await query<TeamRow>(
    `select ${TEAM_SELECT} from public.team_members order by app_role desc, name asc`
  );
  return rows.map(mapTeamMember);
}

export async function getMemberById(id: string): Promise<TeamMember | null> {
  await seedDatabaseIfEmpty();
  const { rows } = await query<TeamRow>(
    `select ${TEAM_SELECT} from public.team_members where id = $1 limit 1`,
    [id]
  );
  return rows[0] ? mapTeamMember(rows[0]) : null;
}

export async function updateMemberAppRole(
  memberId: string,
  appRole: AppRole
): Promise<
  | { member: TeamMember }
  | { notFound: true }
  | { error: string }
> {
  await seedDatabaseIfEmpty();
  return withTransaction(async (client) => {
    const currentRes = await client.query<TeamRow>(
      `select ${TEAM_SELECT} from public.team_members where id = $1 for update`,
      [memberId]
    );
    if (!currentRes.rows[0]) {
      return { notFound: true };
    }

    if (
      currentRes.rows[0].app_role === "project_manager" &&
      appRole === "developer"
    ) {
      const pmCountRes = await client.query<{ count: string }>(
        "select count(*)::text as count from public.team_members where app_role = 'project_manager'"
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
       where id = $2
       returning ${TEAM_SELECT}`,
      [appRole, memberId]
    );
    return { member: mapTeamMember(updatedRes.rows[0]) };
  });
}

export async function listRecords(filters?: {
  status?: string | null;
  officeId?: string | null;
  employeeId?: string | null;
  q?: string | null;
}): Promise<AttendanceRecord[]> {
  await seedDatabaseIfEmpty();
  const clauses: string[] = ["status = 'verified'"];
  const params: unknown[] = [];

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
      `(employee_name ilike $${idx} or office_name ilike $${idx} or coalesce(note, '') ilike $${idx} or coalesce(reason, '') ilike $${idx})`
    );
  }

  const where = clauses.length > 0 ? `where ${clauses.join(" and ")}` : "";
  const { rows } = await query<RecordRow>(
    `select id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, note, reason
     from public.attendance_records
     ${where}
     order by "timestamp" desc`,
    params
  );
  return rows.map(mapRecord);
}

export async function recordAttendanceCheck(input: {
  employeeId: string;
  officeId: string;
  type: CheckType;
  lat: number;
  lng: number;
  accuracyMeters: number;
  source: "gps" | "simulated";
  note?: string;
}): Promise<
  | { notFound: true }
  | {
      notFound: false;
      record: AttendanceRecord | null;
      validation: GeoValidationResult;
    }
> {
  await seedDatabaseIfEmpty();

  return withTransaction(async (client) => {
    const officeRes = await client.query<OfficeRow>(
      "select id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, is_default, created_at from public.geofence_offices where id = $1",
      [input.officeId]
    );
    if (!officeRes.rows[0]) {
      return { notFound: true as const };
    }
    const office = mapOffice(officeRes.rows[0]);

    const userRes = await client.query<TeamRow>(
      `select ${TEAM_SELECT} from public.team_members where id = $1 for update`,
      [input.employeeId]
    );
    if (!userRes.rows[0]) {
      return { notFound: true as const };
    }
    const user = mapTeamMember(userRes.rows[0]);

    // Authoritative server-side geofence validation: never record attendance
    // when the user is outside the office boundary or signal accuracy is too low.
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

    const recordId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();

    const insertRes = await client.query<RecordRow>(
      `insert into public.attendance_records
         (id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, note, reason)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
       returning id, employee_id, employee_name, employee_role, office_id, office_name, type, "timestamp", status, distance_meters, radius_meters, accuracy_meters, lat, lng, source, note, reason`,
      [
        recordId,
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
        input.note || null,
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
       where id = $5`,
      [nextStatus, record.timestamp, office.name, validation.distanceMeters, user.id]
    );

    return { notFound: false as const, record, validation };
  });
}
