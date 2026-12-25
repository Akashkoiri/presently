import { NextRequest, NextResponse, connection } from "next/server";
import { requireAuth, requireProjectManager } from "@/lib/auth";
import { getOrganizationById, updateOrganization } from "@/lib/orgs";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const organization = await getOrganizationById(auth.user.orgId);
  return NextResponse.json({ organization });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "Invalid JSON object." }, { status: 400 });
  }
  const body = rawBody as {
    name?: string;
    timezone?: string;
    workdays?: number[];
    workdayHours?: number;
    allowSimulatedGps?: boolean;
    kioskEnabled?: boolean;
  };

  try {
    const updated = await updateOrganization(auth.user.orgId, body);
    if (!updated) {
      return NextResponse.json({ error: "Organization not found." }, { status: 404 });
    }
    return NextResponse.json({ organization: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update organization." },
      { status: 400 }
    );
  }
}
