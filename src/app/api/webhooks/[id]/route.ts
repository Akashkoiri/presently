import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  ALL_WEBHOOK_EVENTS,
  maskWebhookSecret,
  validateWebhookUrl,
} from "@/lib/webhooks";
import type { WebhookEventType } from "@/lib/types";

interface WebhookRow {
  id: string;
  org_id: string;
  name: string;
  url: string;
  secret: string;
  events: string[];
  active: boolean;
  created_at: Date | string;
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  let body: {
    name?: string;
    url?: string;
    events?: WebhookEventType[];
    active?: boolean;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const sets: string[] = [];
  const params: unknown[] = [];

  if (typeof body.name === "string" && body.name.trim()) {
    params.push(body.name.trim());
    sets.push(`name = $${params.length}`);
  }
  if (typeof body.url === "string") {
    const check = validateWebhookUrl(body.url);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    params.push(check.url);
    sets.push(`url = $${params.length}`);
  }
  if (Array.isArray(body.events)) {
    const validEvents = body.events.filter((e): e is WebhookEventType =>
      ALL_WEBHOOK_EVENTS.includes(e)
    );
    if (validEvents.length > 0) {
      params.push(validEvents);
      sets.push(`events = $${params.length}`);
    }
  }
  if (typeof body.active === "boolean") {
    params.push(body.active);
    sets.push(`active = $${params.length}`);
  }

  if (sets.length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  params.push(id, auth.user.orgId);
  const { rows } = await query<WebhookRow>(
    `update public.webhooks
     set ${sets.join(", ")}
     where id = $${params.length - 1} and org_id = $${params.length}
     returning id, org_id, name, url, secret, events, active, created_at`,
    params
  );

  if (!rows[0]) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }
  const r = rows[0];
  return NextResponse.json({
    webhook: {
      id: r.id,
      orgId: r.org_id,
      name: r.name,
      url: r.url,
      secretPreview: maskWebhookSecret(r.secret),
      events: r.events,
      active: r.active,
      createdAt:
        r.created_at instanceof Date
          ? r.created_at.toISOString()
          : new Date(r.created_at).toISOString(),
    },
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const res = await query(
    `delete from public.webhooks where id = $1 and org_id = $2 returning id`,
    [id, auth.user.orgId]
  );
  if (res.rowCount === 0) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
