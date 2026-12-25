import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getTeamPresenceMetrics } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const isPm = auth.user.appRole === "project_manager";
  const metrics = await getTeamPresenceMetrics(auth.user.orgId, isPm, auth.user.currentStatus);
  return NextResponse.json(metrics);
}
