import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { deliverWebhook } from "@/lib/webhooks";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const webhook = await getPrisma().webhook.findFirst({
    where: { id, orgId: auth.user.orgId },
    select: {
      id: true,
      orgId: true,
      name: true,
      url: true,
      secret: true,
      events: true,
      active: true,
    },
  });

  if (!webhook) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  const delivery = await deliverWebhook(webhook, "webhook.test", {
    message: "Test webhook delivery from Presently.",
    triggeredBy: auth.user.email,
  });

  // Avoid reflecting raw upstream response bodies directly to clients (SSRF mitigation)
  return NextResponse.json({
    delivery: {
      id: delivery.id,
      success: delivery.success,
      responseStatus: delivery.responseStatus,
      durationMs: delivery.durationMs,
      error: delivery.success
        ? null
        : delivery.responseStatus
          ? `Endpoint responded with HTTP ${delivery.responseStatus}`
          : "Delivery failed or timed out",
    },
  });
}
