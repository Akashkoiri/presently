import { NextRequest, NextResponse, after } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { inviteMemberToOrg } from "@/lib/orgs";
import { dispatchWebhookEvent } from "@/lib/webhooks";
import { checkRateLimitAsync, rateLimitExceededResponse } from "@/lib/rate-limit";
import type { AppRole } from "@/lib/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimitAsync(
    `team-invite:${auth.user.orgId}:${auth.user.id}`,
    {
      limit: 20,
      windowMs: 60_000,
    }
  );
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "Invalid JSON object." }, { status: 400 });
  }

  const body = rawBody as Record<string, unknown>;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!name || name.length > 120 || !email || email.length > 254 || !EMAIL_RE.test(email)) {
    return NextResponse.json(
      { error: "Valid name and email are required." },
      { status: 400 }
    );
  }

  const appRole: AppRole =
    body.appRole === "project_manager" ? "project_manager" : "developer";

  const result = await inviteMemberToOrg({
    orgId: auth.user.orgId,
    name,
    email,
    role:
      typeof body.role === "string" && body.role.trim()
        ? body.role.trim().slice(0, 80)
        : appRole === "project_manager"
          ? "Manager"
          : "Team Member",
    department:
      typeof body.department === "string" && body.department.trim()
        ? body.department.trim().slice(0, 80)
        : "Engineering",
    appRole,
    defaultOfficeId:
      typeof body.defaultOfficeId === "string" ? body.defaultOfficeId : null,
  });

  if ("error" in result) {
    const status = result.error.includes("already exists") ? 409 : 400;
    return NextResponse.json({ error: result.error }, { status });
  }

  const member = result.member;
  after(async () => {
    await dispatchWebhookEvent(auth.user.orgId, "member.invited", {
      member,
      invitedBy: {
        id: auth.user.id,
        name: auth.user.name,
        email: auth.user.email,
      },
    });
  });

  return NextResponse.json({ member }, { status: 201 });
}
