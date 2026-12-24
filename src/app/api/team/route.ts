import { NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { listOffices, listTeam } from "@/lib/store";

export async function GET() {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const [team, offices] = await Promise.all([listTeam(), listOffices()]);
  return NextResponse.json({
    team,
    offices,
    currentUser: auth.user,
  });
}
