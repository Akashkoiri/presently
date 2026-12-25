import crypto from "crypto";
import { getPrisma } from "./prisma";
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
import type {
  AttendanceRecord as PrismaAttendanceRecord,
  GeofenceOffice as PrismaGeofenceOffice,
  Prisma,
  TeamMember as PrismaTeamMember,
} from "@prisma/client";
import { validateLocationAgainstOffice } from "./geo";
import { generateKioskSecret } from "./kiosk";

export const DEFAULT_ORG_ID = "org-default";

function deriveInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "DV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapOffice(row: PrismaGeofenceOffice, includeSecret = false): GeofenceOffice {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    code: row.code,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    radiusMeters: row.radiusMeters,
    maxAccuracyMeters: row.maxAccuracyMeters,
    timezone: row.timezone || "Asia/Kolkata",
    ...(includeSecret && row.kioskSecret ? { kioskSecret: row.kioskSecret } : {}),
    ...(row.isDefault ? { isDefault: true } : {}),
    createdAt: toIso(row.createdAt),
  };
}

function mapTeamMember(row: PrismaTeamMember): TeamMember {
  return {
    id: row.id,
    orgId: row.orgId,
    name: row.name,
    initials: row.initials,
    role: row.role,
    appRole: row.appRole === "project_manager" ? "project_manager" : "developer",
    department: row.department,
    email: row.email,
    defaultOfficeId: row.defaultOfficeId ?? "",
    currentStatus: row.currentStatus as TeamMember["currentStatus"],
    ...(row.lastCheckTime ? { lastCheckTime: toIso(row.lastCheckTime) } : {}),
    ...(row.lastOfficeName ? { lastOfficeName: row.lastOfficeName } : {}),
    ...(row.lastDistanceMeters !== null
      ? { lastDistanceMeters: row.lastDistanceMeters }
      : {}),
  };
}

function mapRecord(row: PrismaAttendanceRecord): AttendanceRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    employeeId: row.employeeId,
    employeeName: row.employeeName,
    employeeRole: row.employeeRole,
    officeId: row.officeId ?? "",
    officeName: row.officeName,
    type: row.type as CheckType,
    timestamp: toIso(row.timestamp),
    status: row.status as VerificationStatus,
    distanceMeters: row.distanceMeters,
    radiusMeters: row.radiusMeters,
    accuracyMeters: row.accuracyMeters,
    coords: {
      lat: row.lat,
      lng: row.lng,
    },
    source: row.source as AttendanceSource,
    ...(row.reason ? { reason: row.reason } : {}),
  };
}

export async function seedDatabaseIfEmpty(): Promise<void> {
  await getPrisma().organization.upsert({
    where: { id: DEFAULT_ORG_ID },
    create: {
      id: DEFAULT_ORG_ID,
      name: "Presently HQ",
      slug: "presently-hq",
    },
    update: {},
  });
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

  return getPrisma().$transaction(async (tx) => {
    // 1. Respect preferredOrgId switch if user belongs to that org by authUserId or unlinked email
    if (input.preferredOrgId) {
      const preferred = await tx.teamMember.findFirst({
        where: {
          orgId: input.preferredOrgId,
          OR: [
            { authUserId: input.id },
            {
              email: { equals: normalizedEmail, mode: "insensitive" },
              authUserId: null,
            },
          ],
        },
      });
      if (preferred) {
        return mapTeamMember(preferred);
      }
      if (!allowCreate) return null;
    }

    // 2. Existing linked authUserId
    const linked = await tx.teamMember.findFirst({
      where: { authUserId: input.id },
    });
    if (linked) {
      return mapTeamMember(linked);
    }

    // 3. Link oldest pending invited member by email deterministically
    const invite = await tx.teamMember.findFirst({
      where: {
        email: { equals: normalizedEmail, mode: "insensitive" },
        authUserId: null,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (invite) {
      const linkedInvite = await tx.teamMember.update({
        where: { id: invite.id },
        data: { authUserId: input.id },
      });
      return mapTeamMember(linkedInvite);
    }

    if (!allowCreate) return null;

    // 4. First-time sign-in: provision in default org
    const defaultOffice = await tx.geofenceOffice.findFirst({
      where: { orgId: DEFAULT_ORG_ID },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });

    const fallbackName =
      input.name?.trim() ||
      normalizedEmail.split("@")[0].replace(/[._-]+/g, " ") ||
      "Team Member";

    const inserted = await tx.teamMember.create({
      data: {
        orgId: DEFAULT_ORG_ID,
        authUserId: input.id,
        name: fallbackName,
        initials: deriveInitials(fallbackName),
        role: "Developer",
        appRole: "developer",
        department: "Engineering",
        email: normalizedEmail,
        defaultOfficeId: defaultOffice?.id ?? null,
        currentStatus: "pending",
      },
    });
    return mapTeamMember(inserted);
  });
}

export async function listOffices(
  orgId: string = DEFAULT_ORG_ID,
  includeSecrets = false
): Promise<GeofenceOffice[]> {
  const rows = await getPrisma().geofenceOffice.findMany({
    where: { orgId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  return rows.map((row) => mapOffice(row, includeSecrets));
}

export async function getOfficeById(
  id: string,
  includeSecret = false
): Promise<GeofenceOffice | null> {
  const prisma = getPrisma();
  const row = await prisma.geofenceOffice.findUnique({ where: { id } });
  if (!row) return null;

  if (includeSecret && !row.kioskSecret) {
    const newSecret = generateKioskSecret();
    const updated = await prisma.geofenceOffice.update({
      where: { id },
      data: { kioskSecret: newSecret },
    });
    return mapOffice(updated, true);
  }
  return mapOffice(row, includeSecret);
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
  const id = `office-${crypto.randomUUID()}`;
  const normalizedCode =
    input.code?.trim().toUpperCase() ||
    `OFF-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const kioskSecret = generateKioskSecret();
  const timezone = input.timezone?.trim() || "Asia/Kolkata";

  const row = await getPrisma().geofenceOffice.create({
    data: {
      id,
      orgId,
      name: input.name,
      code: normalizedCode,
      address: input.address,
      lat: input.lat,
      lng: input.lng,
      radiusMeters: input.radiusMeters,
      maxAccuracyMeters: input.maxAccuracyMeters,
      timezone,
      kioskSecret,
      isDefault: false,
    },
  });
  return mapOffice(row, true);
}

export async function updateOffice(
  orgId: string,
  id: string,
  patch: Partial<GeofenceOffice>
): Promise<GeofenceOffice | null> {
  const data: Prisma.GeofenceOfficeUpdateManyMutationInput = {};

  if (typeof patch.name === "string" && patch.name.trim()) {
    data.name = patch.name.trim();
  }
  if (typeof patch.code === "string" && patch.code.trim()) {
    data.code = patch.code.trim().toUpperCase();
  }
  if (typeof patch.address === "string") {
    data.address = patch.address.trim();
  }
  if (typeof patch.timezone === "string" && patch.timezone.trim()) {
    data.timezone = patch.timezone.trim();
  }
  if (
    typeof patch.lat === "number" &&
    Number.isFinite(patch.lat) &&
    patch.lat >= -90 &&
    patch.lat <= 90
  ) {
    data.lat = Number(patch.lat.toFixed(6));
  }
  if (
    typeof patch.lng === "number" &&
    Number.isFinite(patch.lng) &&
    patch.lng >= -180 &&
    patch.lng <= 180
  ) {
    data.lng = Number(patch.lng.toFixed(6));
  }
  if (
    typeof patch.radiusMeters === "number" &&
    Number.isFinite(patch.radiusMeters) &&
    patch.radiusMeters >= 20 &&
    patch.radiusMeters <= 5000
  ) {
    data.radiusMeters = Math.round(patch.radiusMeters);
  }
  if (
    typeof patch.maxAccuracyMeters === "number" &&
    Number.isFinite(patch.maxAccuracyMeters) &&
    patch.maxAccuracyMeters >= 10 &&
    patch.maxAccuracyMeters <= 500
  ) {
    data.maxAccuracyMeters = Math.round(patch.maxAccuracyMeters);
  }

  const prisma = getPrisma();
  if (Object.keys(data).length === 0) {
    const existing = await prisma.geofenceOffice.findFirst({
      where: { id, orgId },
    });
    return existing ? mapOffice(existing) : null;
  }

  const res = await prisma.geofenceOffice.updateMany({
    where: { id, orgId },
    data,
  });
  if (res.count === 0) return null;

  const updated = await prisma.geofenceOffice.findFirst({
    where: { id, orgId },
  });
  return updated ? mapOffice(updated) : null;
}

export async function deleteOffice(
  orgId: string,
  id: string
): Promise<{ deleted: true } | { error: string } | { notFound: true }> {
  return getPrisma().$transaction(
    async (tx) => {
      const count = await tx.geofenceOffice.count({ where: { orgId } });
      if (count <= 1) {
        return { error: "At least one geofence office must remain configured." };
      }
      const del = await tx.geofenceOffice.deleteMany({
        where: { id, orgId },
      });
      if (del.count === 0) {
        return { notFound: true };
      }
      return { deleted: true };
    },
    { isolationLevel: "Serializable" }
  );
}

export async function listTeam(orgId: string = DEFAULT_ORG_ID): Promise<TeamMember[]> {
  const rows = await getPrisma().teamMember.findMany({
    where: { orgId },
    orderBy: [{ appRole: "desc" }, { name: "asc" }],
  });
  return rows.map(mapTeamMember);
}

export async function getMemberById(
  id: string,
  orgId?: string
): Promise<TeamMember | null> {
  const row = orgId
    ? await getPrisma().teamMember.findFirst({ where: { id, orgId } })
    : await getPrisma().teamMember.findUnique({ where: { id } });
  return row ? mapTeamMember(row) : null;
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
  return getPrisma().$transaction(
    async (tx) => {
      const current = await tx.teamMember.findFirst({
        where: { id: memberId, orgId },
      });
      if (!current) {
        return { notFound: true };
      }

      if (
        current.appRole === "project_manager" &&
        appRole === "developer"
      ) {
        const pmCount = await tx.teamMember.count({
          where: { orgId, appRole: "project_manager" },
        });
        if (pmCount <= 1) {
          return {
            error: "At least one Project Manager must remain on the team.",
          };
        }
      }

      const updated = await tx.teamMember.update({
        where: { id: current.id },
        data: { appRole },
      });
      return { member: mapTeamMember(updated) };
    },
    { isolationLevel: "Serializable" }
  );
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
  const where: Prisma.AttendanceRecordWhereInput = { orgId };

  const statusFilter = filters?.status?.trim();
  if (
    statusFilter === "verified" ||
    statusFilter === "rejected" ||
    statusFilter === "low_accuracy"
  ) {
    where.status = statusFilter;
  } else if (statusFilter !== "all") {
    where.status = "verified";
  }

  if (filters?.employeeId) {
    where.employeeId = filters.employeeId;
  }
  if (filters?.officeId && filters.officeId !== "all") {
    where.officeId = filters.officeId;
  }

  const q = filters?.q?.trim();
  if (q) {
    where.OR = [
      { employeeName: { contains: q, mode: "insensitive" } },
      { officeName: { contains: q, mode: "insensitive" } },
      { reason: { contains: q, mode: "insensitive" } },
    ];
  }

  const rows = await getPrisma().attendanceRecord.findMany({
    where,
    orderBy: { timestamp: "desc" },
  });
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
  return getPrisma().$transaction(
    async (tx) => {
      const officeRow = await tx.geofenceOffice.findFirst({
        where: { id: input.officeId, orgId: input.orgId },
      });
      if (!officeRow) {
        return { notFound: true as const };
      }
      const office = mapOffice(officeRow);

      const userRow = await tx.teamMember.findFirst({
        where: { id: input.employeeId, orgId: input.orgId },
      });
      if (!userRow) {
        return { notFound: true as const };
      }
      const user = mapTeamMember(userRow);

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
      const now = new Date();

      const inserted = await tx.attendanceRecord.create({
        data: {
          id: recordId,
          orgId: input.orgId,
          employeeId: user.id,
          employeeName: user.name,
          employeeRole: user.role,
          officeId: office.id,
          officeName: office.name,
          type: input.type,
          timestamp: now,
          status: validation.status,
          distanceMeters: validation.distanceMeters,
          radiusMeters: office.radiusMeters,
          accuracyMeters: validation.accuracyMeters,
          lat: Number(input.lat.toFixed(6)),
          lng: Number(input.lng.toFixed(6)),
          source: input.source,
          reason: validation.reason,
        },
      });
      const record = mapRecord(inserted);

      const nextStatus = input.type === "check_in" ? "in_office" : "clocked_out";
      await tx.teamMember.update({
        where: { id: user.id },
        data: {
          currentStatus: nextStatus,
          lastCheckTime: now,
          lastOfficeName: office.name,
          lastDistanceMeters: validation.distanceMeters,
        },
      });

      return {
        notFound: false as const,
        record,
        validation,
      };
    },
    { isolationLevel: "Serializable" }
  );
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
  return getPrisma().$transaction(
    async (tx) => {
      const officeRow = await tx.geofenceOffice.findFirst({
        where: { id: input.officeId, orgId: input.orgId },
      });
      if (!officeRow) return { notFound: true as const };
      const office = mapOffice(officeRow);

      const userRow = await tx.teamMember.findFirst({
        where: { id: input.employeeId, orgId: input.orgId },
      });
      if (!userRow) return { notFound: true as const };
      const user = mapTeamMember(userRow);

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
      const now = new Date();
      const reason = `Verified via rotating reception QR kiosk at ${office.name}.`;

      const inserted = await tx.attendanceRecord.create({
        data: {
          id: recordId,
          orgId: input.orgId,
          employeeId: user.id,
          employeeName: user.name,
          employeeRole: user.role,
          officeId: office.id,
          officeName: office.name,
          type: input.type,
          timestamp: now,
          status: "verified",
          distanceMeters: 0,
          radiusMeters: office.radiusMeters,
          accuracyMeters: 0,
          lat: office.lat,
          lng: office.lng,
          source: "qr_kiosk",
          reason,
        },
      });
      const record = mapRecord(inserted);

      const nextStatus = input.type === "check_in" ? "in_office" : "clocked_out";
      await tx.teamMember.update({
        where: { id: user.id },
        data: {
          currentStatus: nextStatus,
          lastCheckTime: now,
          lastOfficeName: office.name,
          lastDistanceMeters: 0,
        },
      });

      return { notFound: false as const, record };
    },
    { isolationLevel: "Serializable" }
  );
}

export async function getActiveSessionForUser(
  orgId: string,
  employeeId: string
): Promise<AttendanceRecord | null> {
  const row = await getPrisma().attendanceRecord.findFirst({
    where: { orgId, employeeId, status: "verified" },
    orderBy: { timestamp: "desc" },
  });
  const latest = row ? mapRecord(row) : null;
  return latest && latest.type === "check_in" ? latest : null;
}

export async function getTeamPresenceMetrics(
  orgId: string,
  isPm: boolean,
  currentUserStatus: TeamMember["currentStatus"]
): Promise<{ inOfficeCount: number; totalTeamCount: number; officeCount: number }> {
  const prisma = getPrisma();
  const [inOfficeCount, totalTeamCount, officeCount] = await Promise.all([
    isPm
      ? prisma.teamMember.count({
          where: { orgId, currentStatus: "in_office" },
        })
      : Promise.resolve(currentUserStatus === "in_office" ? 1 : 0),
    isPm ? prisma.teamMember.count({ where: { orgId } }) : Promise.resolve(1),
    prisma.geofenceOffice.count({ where: { orgId } }),
  ]);

  return { inOfficeCount, totalTeamCount, officeCount };
}

export async function getWeeklyHoursForUser(
  orgId: string,
  employeeId: string
): Promise<number> {
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 6);
  weekStart.setHours(0, 0, 0, 0);

  const rows = await getPrisma().attendanceRecord.findMany({
    where: {
      orgId,
      employeeId,
      status: "verified",
      timestamp: { gte: weekStart },
    },
    select: { type: true, timestamp: true },
    orderBy: { timestamp: "asc" },
  });

  let weeklyMs = 0;
  let openIn: number | null = null;
  for (const r of rows) {
    const t = r.timestamp.getTime();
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

  const baseWhere: Prisma.AttendanceRecordWhereInput = {
    orgId,
    ...(employeeId ? { employeeId } : {}),
  };

  const prisma = getPrisma();
  const [total, verified, verifiedTodayCount, flaggedTodayCount] =
    await Promise.all([
      prisma.attendanceRecord.count({ where: baseWhere }),
      prisma.attendanceRecord.count({
        where: { ...baseWhere, status: "verified" },
      }),
      prisma.attendanceRecord.count({
        where: {
          ...baseWhere,
          status: "verified",
          timestamp: { gte: todayStart },
        },
      }),
      prisma.attendanceRecord.count({
        where: {
          ...baseWhere,
          status: { not: "verified" },
          timestamp: { gte: todayStart },
        },
      }),
    ]);

  return {
    verificationRate: Math.round((verified / (total || 1)) * 100),
    verifiedTodayCount,
    flaggedTodayCount,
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

  const rows = await getPrisma().attendanceRecord.findMany({
    where: {
      orgId,
      status: "verified",
      timestamp: { gte: start, lt: end },
    },
    select: {
      employeeId: true,
      type: true,
      timestamp: true,
    },
    orderBy: { timestamp: "asc" },
  });

  const now = new Date();
  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const nowMs = now.getTime();

  const byEmployee = new Map<
    string,
    Array<{ type: CheckType; timestamp: string; dateKey: string }>
  >();

  for (const row of rows) {
    const d = row.timestamp;
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (key.slice(0, 7) !== monthKey) continue;
    const list = byEmployee.get(row.employeeId);
    const item = {
      type: row.type as CheckType,
      timestamp: d.toISOString(),
      dateKey: key,
    };
    if (list) list.push(item);
    else byEmployee.set(row.employeeId, [item]);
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
  const rows = await getPrisma().attendanceRecord.findMany({
    where: {
      orgId,
      status: "verified",
      ...(employeeId ? { employeeId } : {}),
    },
    orderBy: { timestamp: "desc" },
    take: limit,
  });
  return rows.map(mapRecord);
}

export async function listRecentRecordsForOffice(
  officeId: string,
  limit = 6
): Promise<AttendanceRecord[]> {
  const rows = await getPrisma().attendanceRecord.findMany({
    where: { officeId, status: "verified" },
    orderBy: { timestamp: "desc" },
    take: limit,
  });
  return rows.map(mapRecord);
}

export async function getOfficeStatsMap(
  orgId: string
): Promise<Record<string, { activeMembers: number; totalChecks: number }>> {
  const prisma = getPrisma();
  const [offices, activeByOffice, checksByOffice] = await Promise.all([
    prisma.geofenceOffice.findMany({
      where: { orgId },
      select: { id: true, name: true },
    }),
    prisma.teamMember.groupBy({
      by: ["lastOfficeName"],
      where: { orgId, currentStatus: "in_office" },
      _count: { _all: true },
    }),
    prisma.attendanceRecord.groupBy({
      by: ["officeId"],
      where: { orgId, officeId: { not: null } },
      _count: { _all: true },
    }),
  ]);

  const activeMap = new Map(
    activeByOffice.map((r) => [r.lastOfficeName ?? "", r._count._all])
  );
  const checksMap = new Map(
    checksByOffice.map((r) => [r.officeId ?? "", r._count._all])
  );

  const map: Record<string, { activeMembers: number; totalChecks: number }> = {};
  for (const office of offices) {
    map[office.id] = {
      activeMembers: activeMap.get(office.name) ?? 0,
      totalChecks: checksMap.get(office.id) ?? 0,
    };
  }
  return map;
}
