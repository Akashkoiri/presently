import { NextRequest, NextResponse } from "next/server";
import { DEMO_ACCOUNTS, DEMO_SESSION_COOKIE } from "@/lib/auth";
import { getMemberById } from "@/lib/store";

export async function POST(request: NextRequest) {
  let body: { provider?: string };
  try {
    body = (await request.json()) as { provider?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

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
