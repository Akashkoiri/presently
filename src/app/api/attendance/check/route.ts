import { NextRequest, NextResponse, after } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAttendanceCheck } from "@/lib/store";
import { getOrganizationById } from "@/lib/orgs";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { dispatchWebhookEvent } from "@/lib/webhooks";
import { checkRateLimitAsync, rateLimitExceededResponse } from "@/lib/rate-limit";
import type { CheckType } from "@/lib/types";

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const rl = await checkRateLimitAsync(`attendance-check:${auth.user.id}`, {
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
  const officeId = typeof body.officeId === "string" ? body.officeId.trim() : "";
  const type = body.type as CheckType;
  const lat = body.lat;
  const lng = body.lng;
  const accuracyMeters = body.accuracyMeters;
  const source = body.source === "simulated" ? "simulated" : "gps";

  if (
    !officeId ||
    (type !== "check_in" && type !== "check_out") ||
    typeof lat !== "number" ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    typeof lng !== "number" ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180 ||
    typeof accuracyMeters !== "number" ||
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0 ||
    accuracyMeters > 50_000
  ) {
    return NextResponse.json(
      { error: "Valid officeId, type, coordinates, and accuracy are required." },
      { status: 400 }
    );
  }

  if (source === "simulated") {
    const testModeEnabled = await isFeatureEnabled(auth.user.orgId, "test_mode");
    if (!testModeEnabled) {
      return NextResponse.json(
        { error: "Test mode (simulated GPS) is disabled for this workspace." },
        { status: 403 }
      );
    }
    const org = await getOrganizationById(auth.user.orgId);
    if (org && !org.allowSimulatedGps) {
      return NextResponse.json(
        { error: "Simulated GPS check-ins are disabled by your workspace policy." },
        { status: 403 }
      );
    }
  }

  const result = await recordAttendanceCheck({
    orgId: auth.user.orgId,
    employeeId: auth.user.id,
    officeId,
    type,
    lat,
    lng,
    accuracyMeters,
    source,
  });

  if (result.notFound) {
    return NextResponse.json({ error: "Selected office not found." }, { status: 404 });
  }

  if (result.conflict) {
    return NextResponse.json({ error: result.conflict }, { status: 409 });
  }

  if (!result.validation || result.validation.status !== "verified") {
    return NextResponse.json(
      {
        accepted: false,
        error: result.validation?.reason ?? "Geofence validation failed.",
        record: null,
        validation: result.validation,
      },
      { status: 422 }
    );
  }

  if (result.record) {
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
  }

  return NextResponse.json(
    {
      accepted: true,
      record: result.record,
      validation: result.validation,
    },
    { status: 201 }
  );
}
