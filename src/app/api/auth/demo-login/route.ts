import { NextRequest, NextResponse } from "next/server";
import {
  DEMO_ACCOUNTS,
  DEMO_SESSION_COOKIE,
  isDemoLoginEnabled,
} from "@/lib/auth";
import { getMemberById } from "@/lib/store";
import {
  checkRateLimitAsync,
  getClientIp,
  rateLimitExceededResponse,
} from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  if (!isDemoLoginEnabled()) {
    return NextResponse.json({ error: "Demo login is disabled." }, { status: 404 });
  }

  const ip = getClientIp(request);
  const rl = await checkRateLimitAsync(`demo-login:${ip}`, {
    limit: 10,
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
  const body = rawBody as { provider?: unknown };

  const memberId =
    body.provider === "google"
      ? DEMO_ACCOUNTS.google
      : body.provider === "github"
        ? DEMO_ACCOUNTS.github
        : null;

  if (!memberId) {
    return NextResponse.json(
      { error: "Provider must be 'google' or 'github'." },
      { status: 400 }
    );
  }

  const member = await getMemberById(memberId);
  if (!member) {
    return NextResponse.json({ error: "Demo account not found." }, { status: 404 });
  }

  const response = NextResponse.json({ user: member });
  response.cookies.set(DEMO_SESSION_COOKIE, member.id, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 7,
  });
  return response;
}
