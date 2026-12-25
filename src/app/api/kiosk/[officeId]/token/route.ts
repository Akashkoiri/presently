import { NextRequest, NextResponse, connection } from "next/server";
import QRCode from "qrcode";
import { requireProjectManager } from "@/lib/auth";
import { createKioskToken, verifyKioskDisplayKey } from "@/lib/kiosk";
import { getOrganizationById } from "@/lib/orgs";
import { getOfficeById, listRecentRecordsForOffice } from "@/lib/store";
import {
  checkRateLimitAsync,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ officeId: string }> }
) {
  await connection();
  const { officeId } = await context.params;

  const ip = getClientIp(request);
  const rl = await checkRateLimitAsync(`kiosk-token:${ip}:${officeId}`, {
    limit: 60,
    windowMs: 60_000,
  });
  if (!rl.allowed) {
    return rateLimitExceededResponse(rl);
  }
  const office = await getOfficeById(officeId, true);
  if (!office || !office.kioskSecret) {
    return NextResponse.json({ error: "Office not found." }, { status: 404 });
  }

  // Allow access via either valid office kiosk key (for unattended reception tablet)
  // OR authenticated Project Manager of the same org.
  const providedKey = new URL(request.url).searchParams.get("key")?.trim() ?? "";
  let authorized = verifyKioskDisplayKey(providedKey, office.kioskSecret);

  if (!authorized) {
    const auth = await requireProjectManager();
    if (!auth.errorResponse && auth.user.orgId === office.orgId) {
      authorized = true;
    }
  }

  if (!authorized) {
    return NextResponse.json(
      { error: "Kiosk access key or Project Manager authentication required." },
      { status: 403 }
    );
  }

  const org = await getOrganizationById(office.orgId);
  if (org && !org.kioskEnabled) {
    return NextResponse.json(
      { error: "QR kiosk check-in is disabled for this workspace." },
      { status: 403 }
    );
  }

  const { token, expiresAt, windowSeconds } = createKioskToken(
    office.id,
    office.kioskSecret
  );

  const origin = new URL(request.url).origin;
  const scanUrl = `${origin}/kiosk/scan?token=${encodeURIComponent(token)}`;
  const qrDataUrl = await QRCode.toDataURL(scanUrl, {
    width: 360,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });

  const recentChecks = await listRecentRecordsForOffice(office.id, 6);

  return NextResponse.json({
    office: {
      id: office.id,
      name: office.name,
      code: office.code,
      address: office.address,
      timezone: office.timezone,
    },
    orgName: org?.name ?? "Presently",
    token,
    scanUrl,
    qrDataUrl,
    expiresAt,
    windowSeconds,
    recentChecks: recentChecks.map((r) => ({
      id: r.id,
      employeeName: r.employeeName,
      type: r.type,
      timestamp: r.timestamp,
      source: r.source,
    })),
  });
}
