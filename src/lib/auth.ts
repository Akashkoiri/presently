import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getMemberById, resolveMemberForAuthUser } from "@/lib/store";
import type { TeamMember } from "@/lib/types";

export const DEMO_SESSION_COOKIE = "presently_demo_member";

export const DEMO_ACCOUNTS = {
  google: "emp-akash", // Project Manager
  github: "emp-meera", // Developer
} as const;

export async function requireAuth(): Promise<
  | { user: TeamMember; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const cookieStore = await cookies();
  const demoMemberId = cookieStore.get(DEMO_SESSION_COOKIE)?.value;
  if (
    demoMemberId === DEMO_ACCOUNTS.google ||
    demoMemberId === DEMO_ACCOUNTS.github
  ) {
    const member = await getMemberById(demoMemberId);
    if (member) {
      return { user: member, errorResponse: null };
    }
  }

  const supabase = await createClient();
  const {
    data: { user: authUser },
    error,
  } = await supabase.auth.getUser();

  if (error || !authUser || !authUser.email) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  const metadata = authUser.user_metadata;
  const displayName =
    (typeof metadata?.full_name === "string" && metadata.full_name) ||
    (typeof metadata?.name === "string" && metadata.name) ||
    (typeof metadata?.user_name === "string" && metadata.user_name) ||
    undefined;

  const member = await resolveMemberForAuthUser({
    id: authUser.id,
    email: authUser.email,
    name: displayName,
  });

  return { user: member, errorResponse: null };
}

export async function requireProjectManager(): Promise<
  | { user: TeamMember; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const auth = await requireAuth();
  if (auth.errorResponse) return auth;

  if (auth.user.appRole !== "project_manager") {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Project Manager access required." },
        { status: 403 }
      ),
    };
  }

  return auth;
}
