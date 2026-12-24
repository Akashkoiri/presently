import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { recordAttendanceCheck } from "@/lib/store";
import type { CheckType } from "@/lib/types";

interface CheckRequestBody {
  officeId: string;
  type: CheckType;
  lat: number;
  lng: number;
  accuracyMeters: number;
  source?: "gps" | "simulated";
  note?: string;
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  let body: CheckRequestBody;
  try {
    body = (await request.json()) as CheckRequestBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const { officeId, type, lat, lng, accuracyMeters, source = "gps", note } = body;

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
    accuracyMeters < 0
  ) {
    return NextResponse.json(
      { error: "Valid officeId, type, coordinates, and accuracy are required." },
      { status: 400 }
    );
  }

  const cleanNote = typeof note === "string" ? note.trim().slice(0, 180) : undefined;

  const result = await recordAttendanceCheck({
    employeeId: auth.user.id,
    officeId,
    type,
    lat,
    lng,
    accuracyMeters,
    source: source === "simulated" ? "simulated" : "gps",
    note: cleanNote || undefined,
  });

  if (result.notFound) {
    return NextResponse.json({ error: "Selected office not found." }, { status: 404 });
  }

  if (result.validation.status !== "verified") {
    return NextResponse.json(
      {
        accepted: false,
        error: result.validation.reason,
        record: null,
        validation: result.validation,
      },
      { status: 422 }
    );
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
