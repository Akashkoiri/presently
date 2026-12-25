import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  ALL_WEBHOOK_EVENTS,
  generateWebhookSecret,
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

export async function GET() {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { rows } = await query<WebhookRow>(
    `select id, org_id, name, url, secret, events, active, created_at
     from public.webhooks
     where org_id = $1
     order by created_at desc`,
    [auth.user.orgId]
  );

  return NextResponse.json({
    webhooks: rows.map((r) => ({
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
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  let body: { name?: string; url?: string; events?: WebhookEventType[] };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const name = body.name?.trim();
  if (!name) {
    return NextResponse.json({ error: "Webhook name is required." }, { status: 400 });
  }

  const urlCheck = validateWebhookUrl(body.url ?? "");
  if (!urlCheck.valid) {
    return NextResponse.json({ error: urlCheck.error }, { status: 400 });
  }

  const validEvents = Array.isArray(body.events)
    ? body.events.filter((e): e is WebhookEventType =>
        ALL_WEBHOOK_EVENTS.includes(e)
      )
    : [];
  const events: WebhookEventType[] =
    validEvents.length > 0
      ? validEvents
      : ["attendance.check_in", "attendance.check_out"];

  const id = `wh-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const secret = generateWebhookSecret();

  const { rows } = await query<WebhookRow>(
    `insert into public.webhooks (id, org_id, name, url, secret, events, active)
     values ($1, $2, $3, $4, $5, $6, true)
     returning id, org_id, name, url, secret, events, active, created_at`,
    [id, auth.user.orgId, name, urlCheck.url, secret, events]
  );

  const r = rows[0];
  return NextResponse.json(
    {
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
      // Return raw secret once on creation so the user can store it
      signingSecret: secret,
    },
    { status: 201 }
  );
}
