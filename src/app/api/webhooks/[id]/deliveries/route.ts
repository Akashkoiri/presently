import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const prisma = getPrisma();
  const exists = await prisma.webhook.findFirst({
    where: { id, orgId: auth.user.orgId },
    select: { id: true },
  });
  if (!exists) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  const rows = await prisma.webhookDelivery.findMany({
    where: { webhookId: id, orgId: auth.user.orgId },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return NextResponse.json({
    deliveries: rows.map((r) => ({
      id: r.id,
      webhookId: r.webhookId,
      orgId: r.orgId,
      event: r.event,
      payload: r.payload,
      responseStatus: r.responseStatus,
      responseBody: r.responseBody,
      success: r.success,
      durationMs: r.durationMs,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}
