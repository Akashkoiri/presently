import { NextRequest, NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";
import { listRecords, listOffices } from "@/lib/store";

export async function GET(request: NextRequest) {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const officeId = searchParams.get("officeId");
  const q = searchParams.get("q");

  const isPm = auth.user.appRole === "project_manager";

  const [records, offices] = await Promise.all([
    listRecords({
      status,
      officeId,
      q,
      employeeId: isPm ? null : auth.user.id,
    }),
    listOffices(),
  ]);

  return NextResponse.json({ records, offices, currentUser: auth.user });
}
