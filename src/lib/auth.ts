import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  getMemberById,
  resolveMemberForAuthUser,
} from "@/lib/store";
import type { TeamMember } from "@/lib/types";

export const DEMO_SESSION_COOKIE = "presently_demo_member";
export const ACTIVE_ORG_COOKIE = "presently_org_id";

export const DEMO_ACCOUNTS = {
  google: "emp-akash", // Project Manager
  github: "emp-meera", // Developer
} as const;

export function isDemoLoginEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" ||
    process.env.ALLOW_DEMO_LOGIN === "true"
  );
}

export async function requireAuth(): Promise<
  | { user: TeamMember; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  const cookieStore = await cookies();
  const preferredOrgId = cookieStore.get(ACTIVE_ORG_COOKIE)?.value || null;
  const demoMemberId = cookieStore.get(DEMO_SESSION_COOKIE)?.value;

  if (
    isDemoLoginEnabled() &&
    (demoMemberId === DEMO_ACCOUNTS.google ||
      demoMemberId === DEMO_ACCOUNTS.github)
  ) {
    const member = await getMemberById(demoMemberId);
    if (member) {
      if (preferredOrgId && preferredOrgId !== member.orgId) {
        const switched = await resolveMemberForAuthUser({
          id: member.id,
          email: member.email,
          name: member.name,
          preferredOrgId,
          allowCreate: false,
        });
        if (switched) {
          return { user: switched, errorResponse: null };
        }
      }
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
    preferredOrgId,
  });

  if (!member) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: "Unable to resolve organization membership." },
        { status: 403 }
      ),
    };
  }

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
