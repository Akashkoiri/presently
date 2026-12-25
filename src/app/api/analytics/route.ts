import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getOrgAnalytics } from "@/lib/analytics";
import { isFeatureEnabled } from "@/lib/feature-flags";

export async function GET(request: NextRequest) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const enabled = await isFeatureEnabled(auth.user.orgId, "analytics");
  if (!enabled) {
    return NextResponse.json(
      { error: "Analytics is disabled by feature flag for this workspace." },
      { status: 403 }
    );
  }

  const rangeParam = new URL(request.url).searchParams.get("range");
  const rangeDays =
    rangeParam === "7d" ? 7 : rangeParam === "14d" ? 14 : 30;

  const analytics = await getOrgAnalytics(auth.user.orgId, rangeDays);
  return NextResponse.json(analytics);
}
