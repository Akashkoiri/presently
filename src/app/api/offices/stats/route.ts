import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getOfficeStatsMap } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const stats = await getOfficeStatsMap(auth.user.orgId);
  return NextResponse.json({ stats });
}
