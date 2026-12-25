import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getOrgAnalytics } from "@/lib/analytics";

export async function GET(request: NextRequest) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const rangeParam = new URL(request.url).searchParams.get("range");
  const rangeDays =
    rangeParam === "7d" ? 7 : rangeParam === "14d" ? 14 : 30;

  const analytics = await getOrgAnalytics(auth.user.orgId, rangeDays);
  return NextResponse.json(analytics);
}
