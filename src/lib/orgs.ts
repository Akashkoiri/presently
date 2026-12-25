import crypto from "crypto";
import { getPrisma } from "@/lib/prisma";
import { generateKioskSecret } from "@/lib/kiosk";
import type { AppRole, Organization, TeamMember } from "@/lib/types";
import type { Organization as PrismaOrganization } from "@prisma/client";

export function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapOrganization(row: PrismaOrganization): Organization {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    timezone: row.timezone,
    workdays: Array.isArray(row.workdays) ? row.workdays.map(Number) : [1, 2, 3, 4, 5],
    workdayHours: Number(row.workdayHours ?? 8),
    allowSimulatedGps: Boolean(row.allowSimulatedGps),
    kioskEnabled: Boolean(row.kioskEnabled),
    createdAt: toIso(row.createdAt),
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
  const row = await getPrisma().organization.findUnique({ where: { id } });
  return row ? mapOrganization(row) : null;
}

export async function listOrganizationsForEmail(
  email: string
): Promise<Array<Organization & { appRole: AppRole; memberId: string }>> {
  const memberships = await getPrisma().teamMember.findMany({
    where: {
      email: {
        equals: email.trim(),
        mode: "insensitive",
      },
    },
    include: { organization: true },
    orderBy: { organization: { createdAt: "asc" } },
  });

  return memberships.map((m) => ({
    ...mapOrganization(m.organization),
    appRole: m.appRole === "project_manager" ? "project_manager" : "developer",
    memberId: m.id,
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

  return getPrisma().$transaction(async (tx) => {
    const orgRow = await tx.organization.create({
      data: {
        id: orgId,
        name: cleanName,
        slug,
        timezone,
        workdays,
        workdayHours,
        allowSimulatedGps: Boolean(input.allowSimulatedGps ?? false),
        kioskEnabled: Boolean(input.kioskEnabled ?? true),
      },
    });

    const officeId = `office-${crypto.randomUUID()}`;
    const code = `${slugifyOrgName(cleanName).slice(0, 3).toUpperCase()}-01`;
    await tx.geofenceOffice.create({
      data: {
        id: officeId,
        orgId,
        name: `${cleanName} HQ`,
        code,
        address: "Update your headquarters address in Geofence offices",
        lat: 12.9716,
        lng: 77.5946,
        radiusMeters: 150,
        maxAccuracyMeters: 100,
        timezone,
        kioskSecret: generateKioskSecret(),
        isDefault: true,
      },
    });

    const memberRow = await tx.teamMember.create({
      data: {
        orgId,
        name: input.creator.name,
        initials: deriveInitials(input.creator.name),
        role: "Workspace Admin",
        appRole: "project_manager",
        department: input.creator.department || "Leadership",
        email: input.creator.email.toLowerCase(),
        defaultOfficeId: officeId,
        currentStatus: "pending",
      },
      select: { id: true },
    });

    return {
      org: mapOrganization(orgRow),
      memberId: memberRow.id,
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
  const data: Partial<{
    name: string;
    timezone: string;
    workdays: number[];
    workdayHours: number;
    allowSimulatedGps: boolean;
    kioskEnabled: boolean;
  }> = {};

  if (typeof patch.name === "string" && patch.name.trim()) {
    data.name = patch.name.trim();
  }
  if (typeof patch.timezone === "string" && patch.timezone.trim()) {
    const tz = patch.timezone.trim();
    if (!isValidTimezone(tz)) {
      throw new Error(`Invalid IANA timezone: ${tz}`);
    }
    data.timezone = tz;
  }
  if (Array.isArray(patch.workdays)) {
    const cleanDays = Array.from(
      new Set(patch.workdays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort((a, b) => a - b);
    if (cleanDays.length > 0) {
      data.workdays = cleanDays;
    }
  }
  if (
    typeof patch.workdayHours === "number" &&
    Number.isFinite(patch.workdayHours) &&
    patch.workdayHours >= 1 &&
    patch.workdayHours <= 16
  ) {
    data.workdayHours = Number(patch.workdayHours.toFixed(2));
  }
  if (typeof patch.allowSimulatedGps === "boolean") {
    data.allowSimulatedGps = patch.allowSimulatedGps;
  }
  if (typeof patch.kioskEnabled === "boolean") {
    data.kioskEnabled = patch.kioskEnabled;
  }

  if (Object.keys(data).length === 0) {
    return getOrganizationById(orgId);
  }

  try {
    const row = await getPrisma().organization.update({
      where: { id: orgId },
      data,
    });
    return mapOrganization(row);
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      (err as { code?: string }).code === "P2025"
    ) {
      return null;
    }
    throw err;
  }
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
  const prisma = getPrisma();
  const email = input.email.trim().toLowerCase();

  const existing = await prisma.teamMember.findFirst({
    where: {
      orgId: input.orgId,
      email: { equals: email, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (existing) {
    return { error: "A member with this email already exists in this organization." };
  }

  let defaultOfficeId = input.defaultOfficeId?.trim() || null;
  if (defaultOfficeId) {
    const offCheck = await prisma.geofenceOffice.findFirst({
      where: { id: defaultOfficeId, orgId: input.orgId },
      select: { id: true },
    });
    if (!offCheck) {
      return { error: "Selected default office does not belong to this organization." };
    }
  } else {
    const offRes = await prisma.geofenceOffice.findFirst({
      where: { orgId: input.orgId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true },
    });
    defaultOfficeId = offRes?.id ?? null;
  }

  try {
    const r = await prisma.teamMember.create({
      data: {
        orgId: input.orgId,
        name: input.name.trim(),
        initials: deriveInitials(input.name),
        role: input.role.trim() || "Team Member",
        appRole: input.appRole,
        department: input.department.trim() || "General",
        email,
        defaultOfficeId,
        currentStatus: "pending",
      },
    });

    return {
      member: {
        id: r.id,
        orgId: r.orgId,
        name: r.name,
        initials: r.initials,
        role: r.role,
        appRole: r.appRole === "project_manager" ? "project_manager" : "developer",
        department: r.department,
        email: r.email,
        defaultOfficeId: r.defaultOfficeId ?? "",
        currentStatus: r.currentStatus as TeamMember["currentStatus"],
        ...(r.lastCheckTime ? { lastCheckTime: toIso(r.lastCheckTime) } : {}),
        ...(r.lastOfficeName ? { lastOfficeName: r.lastOfficeName } : {}),
        ...(r.lastDistanceMeters !== null
          ? { lastDistanceMeters: r.lastDistanceMeters }
          : {}),
      },
    };
  } catch (err) {
    if (
      err &&
      typeof err === "object" &&
      "code" in err &&
      ((err as { code?: string }).code === "P2002" ||
        (err as { code?: string }).code === "23505")
    ) {
      return { error: "A member with this email already exists in this organization." };
    }
    throw err;
  }
}
