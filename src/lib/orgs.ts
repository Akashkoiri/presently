import crypto from "crypto";
import { query, withTransaction } from "@/lib/db";
import { generateKioskSecret } from "@/lib/kiosk";
import type { AppRole, Organization, TeamMember } from "@/lib/types";

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

interface OrgRow {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  workdays: number[];
  workday_hours: string | number;
  allow_simulated_gps: boolean;
  kiosk_enabled: boolean;
  created_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapOrganization(row: OrgRow): Organization {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    timezone: row.timezone,
    workdays: Array.isArray(row.workdays) ? row.workdays.map(Number) : [1, 2, 3, 4, 5],
    workdayHours: Number(row.workday_hours ?? 8),
    allowSimulatedGps: Boolean(row.allow_simulated_gps),
    kioskEnabled: Boolean(row.kiosk_enabled),
    createdAt: toIso(row.created_at),
  };
}

function slugifyOrgName(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return base || "workspace";
}

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export async function getOrganizationById(id: string): Promise<Organization | null> {
  const { rows } = await query<OrgRow>(
    `select id, name, slug, timezone, workdays, workday_hours, allow_simulated_gps, kiosk_enabled, created_at
     from public.organizations
     where id = $1
     limit 1`,
    [id]
  );
  return rows[0] ? mapOrganization(rows[0]) : null;
}

export async function listOrganizationsForEmail(
  email: string
): Promise<Array<Organization & { appRole: AppRole; memberId: string }>> {
  const { rows } = await query<OrgRow & { app_role: AppRole; member_id: string }>(
    `select o.id, o.name, o.slug, o.timezone, o.workdays, o.workday_hours, o.allow_simulated_gps, o.kiosk_enabled, o.created_at,
            m.app_role, m.id as member_id
     from public.organizations o
     join public.team_members m on m.org_id = o.id
     where lower(m.email) = lower($1)
     order by o.created_at asc`,
    [email.trim()]
  );
  return rows.map((row) => ({
    ...mapOrganization(row),
    appRole: row.app_role === "project_manager" ? "project_manager" : "developer",
    memberId: row.member_id,
  }));
}

export async function createOrganizationForUser(input: {
  name: string;
  timezone?: string;
  workdays?: number[];
  workdayHours?: number;
  allowSimulatedGps?: boolean;
  kioskEnabled?: boolean;
  creator: TeamMember;
}): Promise<{ org: Organization; memberId: string }> {
  const cleanName = input.name.trim();
  const orgId = `org-${crypto.randomUUID()}`;
  const slug = `${slugifyOrgName(cleanName)}-${crypto.randomBytes(3).toString("hex")}`;
  const requestedTz = input.timezone?.trim() || "";
  const timezone = requestedTz && isValidTimezone(requestedTz) ? requestedTz : "Asia/Kolkata";
  const workdays =
    Array.isArray(input.workdays) && input.workdays.length > 0
      ? input.workdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [1, 2, 3, 4, 5];
  const workdayHours =
    typeof input.workdayHours === "number" && input.workdayHours >= 1 && input.workdayHours <= 16
      ? input.workdayHours
      : 8;

  return withTransaction(async (client) => {
    const orgRes = await client.query<OrgRow>(
      `insert into public.organizations
         (id, name, slug, timezone, workdays, workday_hours, allow_simulated_gps, kiosk_enabled)
       values ($1, $2, $3, $4, $5, $6, $7, $8)
       returning id, name, slug, timezone, workdays, workday_hours, allow_simulated_gps, kiosk_enabled, created_at`,
      [
        orgId,
        cleanName,
        slug,
        timezone,
        workdays,
        workdayHours,
        Boolean(input.allowSimulatedGps ?? false),
        Boolean(input.kioskEnabled ?? true),
      ]
    );

    const officeId = `office-${crypto.randomUUID()}`;
    const code = `${slugifyOrgName(cleanName).slice(0, 3).toUpperCase()}-01`;
    await client.query(
      `insert into public.geofence_offices
         (id, org_id, name, code, address, lat, lng, radius_meters, max_accuracy_meters, timezone, kiosk_secret, is_default)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)`,
      [
        officeId,
        orgId,
        `${cleanName} HQ`,
        code,
        "Update your headquarters address in Geofence offices",
        12.9716,
        77.5946,
        150,
        100,
        timezone,
        generateKioskSecret(),
      ]
    );

    const memberId = `emp-${crypto.randomUUID()}`;
    await client.query(
      `insert into public.team_members
         (id, org_id, name, initials, role, app_role, department, email, default_office_id, current_status)
       values ($1, $2, $3, $4, $5, 'project_manager', $6, $7, $8, 'pending')`,
      [
        memberId,
        orgId,
        input.creator.name,
        deriveInitials(input.creator.name),
        "Workspace Admin",
        input.creator.department || "Leadership",
        input.creator.email.toLowerCase(),
        officeId,
      ]
    );

    return {
      org: mapOrganization(orgRes.rows[0]),
      memberId,
    };
  });
}

export async function updateOrganization(
  orgId: string,
  patch: Partial<{
    name: string;
    timezone: string;
    workdays: number[];
    workdayHours: number;
    allowSimulatedGps: boolean;
    kioskEnabled: boolean;
  }>
): Promise<Organization | null> {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (typeof patch.name === "string" && patch.name.trim()) {
    params.push(patch.name.trim());
    sets.push(`name = $${params.length}`);
  }
  if (typeof patch.timezone === "string" && patch.timezone.trim()) {
    const tz = patch.timezone.trim();
    if (!isValidTimezone(tz)) {
      throw new Error(`Invalid IANA timezone: ${tz}`);
    }
    params.push(tz);
    sets.push(`timezone = $${params.length}`);
  }
  if (Array.isArray(patch.workdays)) {
    const cleanDays = Array.from(
      new Set(patch.workdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
    if (cleanDays.length > 0) {
      params.push(cleanDays);
      sets.push(`workdays = $${params.length}`);
    }
  }
  if (
    typeof patch.workdayHours === "number" &&
    Number.isFinite(patch.workdayHours) &&
    patch.workdayHours >= 1 &&
    patch.workdayHours <= 16
  ) {
    params.push(Number(patch.workdayHours.toFixed(2)));
    sets.push(`workday_hours = $${params.length}`);
  }
  if (typeof patch.allowSimulatedGps === "boolean") {
    params.push(patch.allowSimulatedGps);
    sets.push(`allow_simulated_gps = $${params.length}`);
  }
  if (typeof patch.kioskEnabled === "boolean") {
    params.push(patch.kioskEnabled);
    sets.push(`kiosk_enabled = $${params.length}`);
  }

  if (sets.length === 0) {
    return getOrganizationById(orgId);
  }

  params.push(orgId);
  const { rows } = await query<OrgRow>(
    `update public.organizations
     set ${sets.join(", ")}
     where id = $${params.length}
     returning id, name, slug, timezone, workdays, workday_hours, allow_simulated_gps, kiosk_enabled, created_at`,
    params
  );
  return rows[0] ? mapOrganization(rows[0]) : null;
}

export async function inviteMemberToOrg(input: {
  orgId: string;
  name: string;
  email: string;
  role: string;
  department: string;
  appRole: AppRole;
  defaultOfficeId?: string | null;
}): Promise<{ member: TeamMember } | { error: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await query<{ id: string }>(
    `select id from public.team_members where org_id = $1 and lower(email) = $2 limit 1`,
    [input.orgId, email]
  );
  if (existing.rows[0]) {
    return { error: "A member with this email already exists in this organization." };
  }

  let defaultOfficeId = input.defaultOfficeId?.trim() || null;
  if (defaultOfficeId) {
    const offCheck = await query<{ id: string }>(
      `select id from public.geofence_offices where id = $1 and org_id = $2 limit 1`,
      [defaultOfficeId, input.orgId]
    );
    if (!offCheck.rows[0]) {
      return { error: "Selected default office does not belong to this organization." };
    }
  } else {
    const offRes = await query<{ id: string }>(
      `select id from public.geofence_offices where org_id = $1 order by is_default desc, created_at asc limit 1`,
      [input.orgId]
    );
    defaultOfficeId = offRes.rows[0]?.id ?? null;
  }

  const memberId = `emp-${crypto.randomUUID()}`;
  let rows: Array<{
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
  }>;
  try {
    const res = await query<{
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
    }>(
      `insert into public.team_members
         (id, org_id, name, initials, role, app_role, department, email, default_office_id, current_status)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending')
       returning id, org_id, name, initials, role, app_role, department, email, default_office_id, current_status, last_check_time, last_office_name, last_distance_meters`,
      [
        memberId,
        input.orgId,
        input.name.trim(),
        deriveInitials(input.name),
        input.role.trim() || "Team Member",
        input.appRole,
        input.department.trim() || "General",
        email,
        defaultOfficeId,
      ]
    );
    rows = res.rows;
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "23505"
    ) {
      return { error: "A member with this email already exists in this organization." };
    }
    throw err;
  }
  const r = rows[0];
  return {
    member: {
      id: r.id,
      orgId: r.org_id,
      name: r.name,
      initials: r.initials,
      role: r.role,
      appRole: r.app_role === "project_manager" ? "project_manager" : "developer",
      department: r.department,
      email: r.email,
      defaultOfficeId: r.default_office_id ?? "",
      currentStatus: r.current_status,
      ...(r.last_check_time ? { lastCheckTime: toIso(r.last_check_time) } : {}),
      ...(r.last_office_name ? { lastOfficeName: r.last_office_name } : {}),
      ...(r.last_distance_meters !== null
        ? { lastDistanceMeters: r.last_distance_meters }
        : {}),
    },
  };
}
