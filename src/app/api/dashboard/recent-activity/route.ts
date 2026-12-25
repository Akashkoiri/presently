import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listRecentRecords } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const isPm = auth.user.appRole === "project_manager";
  const recentRecords = await listRecentRecords(auth.user.orgId, 5, isPm ? null : auth.user.id);
  return NextResponse.json({ recentRecords });
}
