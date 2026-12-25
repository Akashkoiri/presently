import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getPrisma } from "@/lib/prisma";
import {
  ALL_WEBHOOK_EVENTS,
  maskWebhookSecret,
  validateWebhookUrl,
} from "@/lib/webhooks";
import type { WebhookEventType } from "@/lib/types";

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

  const data: Partial<{
    name: string;
    url: string;
    events: string[];
    active: boolean;
  }> = {};

  if (typeof body.name === "string" && body.name.trim()) {
    data.name = body.name.trim();
  }
  if (typeof body.url === "string") {
    const check = validateWebhookUrl(body.url);
    if (!check.valid) {
      return NextResponse.json({ error: check.error }, { status: 400 });
    }
    data.url = check.url;
  }
  if (Array.isArray(body.events)) {
    const validEvents = body.events.filter((e): e is WebhookEventType =>
      ALL_WEBHOOK_EVENTS.includes(e)
    );
    if (validEvents.length > 0) {
      data.events = validEvents;
    }
  }
  if (typeof body.active === "boolean") {
    data.active = body.active;
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "No valid fields to update." }, { status: 400 });
  }

  const prisma = getPrisma();
  const updated = await prisma.webhook.updateMany({
    where: { id, orgId: auth.user.orgId },
    data,
  });

  if (updated.count === 0) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  const r = await prisma.webhook.findFirst({
    where: { id, orgId: auth.user.orgId },
  });
  if (!r) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }

  return NextResponse.json({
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
  });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;
  const { id } = await context.params;

  const res = await getPrisma().webhook.deleteMany({
    where: { id, orgId: auth.user.orgId },
  });
  if (res.count === 0) {
    return NextResponse.json({ error: "Webhook not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
