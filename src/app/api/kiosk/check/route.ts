import { NextRequest, NextResponse, after } from "next/server";
import { requireAuth } from "@/lib/auth";
import { parseKioskToken, verifyKioskToken } from "@/lib/kiosk";
import { getOrganizationById } from "@/lib/orgs";
import { getOfficeById, recordKioskAttendanceCheck } from "@/lib/store";
import { dispatchWebhookEvent } from "@/lib/webhooks";
import { checkRateLimitAsync, rateLimitExceededResponse } from "@/lib/rate-limit";
import type { CheckType } from "@/lib/types";

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimitAsync(`kiosk-check:${auth.user.id}`, {
    limit: 30,
    windowMs: 60_000,
  });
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
  const token = typeof body.token === "string" ? body.token.trim() : "";
  const type = body.type as CheckType;
  if (!token || (type !== "check_in" && type !== "check_out")) {
    return NextResponse.json(
      { error: "A valid QR token and check type are required." },
      { status: 400 }
    );
  }

  const parsed = parseKioskToken(token);
  if (!parsed) {
    return NextResponse.json(
      { error: "Invalid QR code format." },
      { status: 400 }
    );
  }

  const office = await getOfficeById(parsed.officeId, true);
  if (!office || !office.kioskSecret) {
    return NextResponse.json(
      { error: "Office not found for this QR code." },
      { status: 404 }
    );
  }

  if (office.orgId !== auth.user.orgId) {
    return NextResponse.json(
      { error: "This QR code belongs to a different organization." },
      { status: 403 }
    );
  }

  const org = await getOrganizationById(office.orgId);
  if (org && !org.kioskEnabled) {
    return NextResponse.json(
      { error: "QR kiosk check-in is disabled for your organization." },
      { status: 403 }
    );
  }

  const verified = verifyKioskToken(token, office.kioskSecret, Date.now(), office.id);
  if (!verified.valid) {
    return NextResponse.json({ error: verified.reason }, { status: 422 });
  }

  const result = await recordKioskAttendanceCheck({
    orgId: auth.user.orgId,
    employeeId: auth.user.id,
    officeId: office.id,
    type,
  });

  if (result.notFound) {
    return NextResponse.json({ error: "Office or member not found." }, { status: 404 });
  }

  if (!("record" in result)) {
    return NextResponse.json({ error: result.conflict }, { status: 409 });
  }

  const event =
    type === "check_in" ? "attendance.check_in" : "attendance.check_out";
  const record = result.record;
  after(async () => {
    await dispatchWebhookEvent(auth.user.orgId, event, {
      record,
      employee: {
        id: auth.user.id,
        name: auth.user.name,
        email: auth.user.email,
        department: auth.user.department,
      },
    });
  });

  return NextResponse.json(
    {
      accepted: true,
      record: result.record,
      officeName: office.name,
    },
    { status: 201 }
  );
}
