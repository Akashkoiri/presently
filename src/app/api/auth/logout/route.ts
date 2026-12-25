import { NextResponse } from "next/server";
import { ACTIVE_ORG_COOKIE, DEMO_SESSION_COOKIE } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut().catch(() => {});

  const isProd = process.env.NODE_ENV === "production";
  const response = NextResponse.json({ ok: true });
  response.cookies.set(DEMO_SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProd,
    maxAge: 0,
  });
  response.cookies.set(ACTIVE_ORG_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: isProd,
    maxAge: 0,
  });
  return response;
}
