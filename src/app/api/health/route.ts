import { NextResponse, connection } from "next/server";
import { getPrisma } from "@/lib/prisma";

export async function GET() {
  await connection();
  const startedAt = Date.now();

  try {
    await getPrisma().organization.findFirst({ select: { id: true } });
    return NextResponse.json(
      {
        status: "ok",
        database: "up",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      }
    );
  } catch (err) {
    console.error(
      "[health] database check failed:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      {
        status: "degraded",
        database: "down",
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      }
    );
  }
}
