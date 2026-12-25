import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getPassRateMetrics } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const isPm = auth.user.appRole === "project_manager";
  const metrics = await getPassRateMetrics(auth.user.orgId, isPm ? null : auth.user.id);
  return NextResponse.json(metrics);
}
