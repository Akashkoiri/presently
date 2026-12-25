import crypto from "crypto";
import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import { isFeatureEnabled } from "@/lib/feature-flags";
import {
  ALL_WEBHOOK_EVENTS,
  generateWebhookSecret,
  maskWebhookSecret,
  validateWebhookUrl,
} from "@/lib/webhooks";
import type { WebhookEventType } from "@/lib/types";

export async function GET() {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const enabled = await isFeatureEnabled(auth.user.orgId, "webhooks");
  if (!enabled) {
    return NextResponse.json(
      { error: "Webhooks are disabled by feature flag for this workspace." },
      { status: 403 }
    );
  }

  const rows = await getPrisma().webhook.findMany({
    where: { orgId: auth.user.orgId },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    webhooks: rows.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      name: r.name,
      url: r.url,
      secretPreview: maskWebhookSecret(r.secret),
      events: r.events,
      active: r.active,
      createdAt: r.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const enabled = await isFeatureEnabled(auth.user.orgId, "webhooks");
  if (!enabled) {
    return NextResponse.json(
      { error: "Webhooks are disabled by feature flag for this workspace." },
      { status: 403 }
    );
  }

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

  const id = `wh-${crypto.randomUUID()}`;
  const secret = generateWebhookSecret();

  const r = await getPrisma().webhook.create({
    data: {
      id,
      orgId: auth.user.orgId,
      name,
      url: urlCheck.url,
      secret,
      events,
      active: true,
    },
  });

  return NextResponse.json(
    {
      webhook: {
        id: r.id,
        orgId: r.orgId,
        name: r.name,
        url: r.url,
        secretPreview: maskWebhookSecret(r.secret),
        events: r.events,
        active: r.active,
        createdAt: r.createdAt.toISOString(),
      },
      // Return raw secret once on creation so the user can store it
      signingSecret: secret,
    },
    { status: 201 }
  );
}
