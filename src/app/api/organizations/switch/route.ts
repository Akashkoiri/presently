import { NextRequest, NextResponse } from "next/server";
import { ACTIVE_ORG_COOKIE, requireAuth } from "@/lib/auth";
import { listOrganizationsForEmail } from "@/lib/orgs";

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  let body: { orgId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const orgId = body.orgId?.trim();
  if (!orgId) {
    return NextResponse.json({ error: "orgId is required." }, { status: 400 });
  }

  const orgs = await listOrganizationsForEmail(auth.user.email);
  const target = orgs.find((o) => o.id === orgId);
  if (!target) {
    return NextResponse.json(
      { error: "You do not have access to this organization." },
      { status: 403 }
    );
  }

  const response = NextResponse.json({ organization: target });
  response.cookies.set(ACTIVE_ORG_COOKIE, target.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return response;
}
