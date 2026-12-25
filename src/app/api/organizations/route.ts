import { NextRequest, NextResponse, connection } from "next/server";
import { ACTIVE_ORG_COOKIE, requireAuth } from "@/lib/auth";
import {
  createOrganizationForUser,
  getOrganizationById,
  listOrganizationsForEmail,
} from "@/lib/orgs";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const [organizations, current] = await Promise.all([
    listOrganizationsForEmail(auth.user.email),
    getOrganizationById(auth.user.orgId),
  ]);

  return NextResponse.json({
    currentOrgId: auth.user.orgId,
    currentOrg: current,
    organizations,
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  let body: {
    name?: string;
    timezone?: string;
    workdays?: number[];
    workdayHours?: number;
    allowSimulatedGps?: boolean;
    kioskEnabled?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const name = body.name?.trim();
  if (!name || name.length < 2) {
    return NextResponse.json(
      { error: "Organization name must be at least 2 characters." },
      { status: 400 }
    );
  }

  const created = await createOrganizationForUser({
    name,
    timezone: body.timezone,
    workdays: body.workdays,
    workdayHours: body.workdayHours,
    allowSimulatedGps: body.allowSimulatedGps,
    kioskEnabled: body.kioskEnabled,
    creator: auth.user,
  });

  const response = NextResponse.json(
    { organization: created.org, memberId: created.memberId },
    { status: 201 }
  );
  response.cookies.set(ACTIVE_ORG_COOKIE, created.org.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}
