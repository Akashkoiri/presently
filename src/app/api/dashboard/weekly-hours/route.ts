import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getWeeklyHoursForUser } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const weeklyMs = await getWeeklyHoursForUser(auth.user.orgId, auth.user.id);
  return NextResponse.json({ weeklyMs });
}
