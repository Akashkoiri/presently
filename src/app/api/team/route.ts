import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getTeamMonthlyStats, listTeam } from "@/lib/store";
import { getCurrentMonthKey, isValidMonthKey } from "@/lib/attendance-report";

export async function GET(request: NextRequest) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const requestedMonth = new URL(request.url).searchParams.get("month");
  const month = isValidMonthKey(requestedMonth)
    ? requestedMonth
    : getCurrentMonthKey();

  const [team, monthlyStats] = await Promise.all([
    listTeam(auth.user.orgId),
    getTeamMonthlyStats(auth.user.orgId, month),
  ]);
  return NextResponse.json({ team, month, monthlyStats });
}
