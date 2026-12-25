import { NextRequest, NextResponse, connection } from "next/server";
import { requireAuth, requireProjectManager } from "@/lib/auth";
import { createOffice, listOffices } from "@/lib/store";
import type { GeofenceOffice } from "@/lib/types";

export async function GET() {
  await connection();
  const auth = await requireAuth();
  if (auth.errorResponse) return auth.errorResponse;

  const isPm = auth.user.appRole === "project_manager";
  const offices = await listOffices(auth.user.orgId, isPm);
  return NextResponse.json({ offices });
}

export async function POST(request: NextRequest) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  let body: Partial<GeofenceOffice>;
  try {
    body = (await request.json()) as Partial<GeofenceOffice>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const name = body.name?.trim();
  const address = body.address?.trim() ?? "";
  const lat = Number(body.lat);
  const lng = Number(body.lng);
  const radiusMeters = Math.round(Number(body.radiusMeters));
  const maxAccuracyMeters = Math.round(Number(body.maxAccuracyMeters ?? 100));

  if (
    !name ||
    !Number.isFinite(lat) ||
    lat < -90 ||
    lat > 90 ||
    !Number.isFinite(lng) ||
    lng < -180 ||
    lng > 180 ||
    !Number.isFinite(radiusMeters) ||
    radiusMeters < 20 ||
    radiusMeters > 5000
  ) {
    return NextResponse.json(
      {
        error:
          "Please provide a name, valid coordinates, and a radius between 20 m and 5,000 m.",
      },
      { status: 400 }
    );
  }

  const office = await createOffice(auth.user.orgId, {
    name,
    address,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    radiusMeters,
    maxAccuracyMeters:
      Number.isFinite(maxAccuracyMeters) && maxAccuracyMeters >= 10
        ? Math.min(maxAccuracyMeters, 500)
        : 100,
    timezone: body.timezone,
  });

  return NextResponse.json({ office }, { status: 201 });
}
