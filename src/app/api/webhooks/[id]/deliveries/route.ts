import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { query } from "@/lib/db";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const existsRes = await query<{ id: string }>(
    `select id from public.webhooks where id = $1 and org_id = $2 limit 1`,
    [id, auth.user.orgId]
  );
  if (!existsRes.rows[0]) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  const { rows } = await query<{
    id: string;
    webhook_id: string;
    org_id: string;
    event: string;
    payload: Record<string, unknown>;
    response_status: number | null;
    response_body: string | null;
    success: boolean;
    duration_ms: number | null;
    created_at: Date | string;
  }>(
    `select id, webhook_id, org_id, event, payload, response_status, response_body, success, duration_ms, created_at
     from public.webhook_deliveries
     where webhook_id = $1 and org_id = $2
     order by created_at desc
     limit 20`,
    [id, auth.user.orgId]
  );

  return NextResponse.json({
    deliveries: rows.map((r) => ({
      id: r.id,
      webhookId: r.webhook_id,
      orgId: r.org_id,
      event: r.event,
      payload: r.payload,
      responseStatus: r.response_status,
      responseBody: r.response_body,
      success: r.success,
      durationMs: r.duration_ms,
      createdAt:
        r.created_at instanceof Date
          ? r.created_at.toISOString()
          : new Date(r.created_at).toISOString(),
    })),
  });
}
