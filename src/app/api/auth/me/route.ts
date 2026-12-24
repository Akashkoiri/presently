import { NextResponse, connection } from "next/server";
import { requireAuth } from "@/lib/auth";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;
  return NextResponse.json({ user: auth.user });
}
