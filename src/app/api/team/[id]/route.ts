import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { updateMemberAppRole } from "@/lib/store";
import type { AppRole } from "@/lib/types";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  let body: { appRole?: AppRole };
  try {
    body = (await request.json()) as { appRole?: AppRole };
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  if (body.appRole !== "project_manager" && body.appRole !== "developer") {
    return NextResponse.json(
      { error: "Role must be 'project_manager' or 'developer'." },
      { status: 400 }
    );
  }

  const result = await updateMemberAppRole(id, body.appRole);
  if ("notFound" in result) {
    return NextResponse.json({ error: "Team member not found." }, { status: 404 });
  }
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }
  return NextResponse.json({ member: result.member });
}
