import { NextRequest, NextResponse, connection } from "next/server";
import { requireAuth, requireProjectManager } from "@/lib/auth";
import {
  getOrgFeatureFlags,
  isFeatureFlagKey,
  setOrgFeatureFlag,
} from "@/lib/feature-flags";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const result = await getOrgFeatureFlags(auth.user.orgId);
  return NextResponse.json(result);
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

  const body = rawBody as { key?: unknown; enabled?: unknown };
  const key = typeof body.key === "string" ? body.key.trim() : "";
  if (!isFeatureFlagKey(key) || typeof body.enabled !== "boolean") {
    return NextResponse.json(
      { error: "Valid feature flag key and boolean enabled value are required." },
      { status: 400 }
    );
  }

  const updateResult = await setOrgFeatureFlag({
    orgId: auth.user.orgId,
    key,
    enabled: body.enabled,
    updatedBy: auth.user.id,
  });

  if (!updateResult.ok) {
    const status = updateResult.code === "env_locked" ? 409 : 503;
    return NextResponse.json({ error: updateResult.message }, { status });
  }

  const result = await getOrgFeatureFlags(auth.user.orgId);
  return NextResponse.json(result);
}
