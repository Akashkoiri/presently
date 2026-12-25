import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { query } from "@/lib/db";
import { deliverWebhook } from "@/lib/webhooks";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const { rows } = await query<{
    id: string;
    org_id: string;
    name: string;
    url: string;
    secret: string;
    events: string[];
    active: boolean;
  }>(
    `select id, org_id, name, url, secret, events, active
     from public.webhooks
     where id = $1 and org_id = $2
     limit 1`,
    [id, auth.user.orgId]
  );

  if (!rows[0]) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  const delivery = await deliverWebhook(rows[0], "webhook.test", {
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
