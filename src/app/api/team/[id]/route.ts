import { NextRequest, NextResponse, connection } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { getMemberById, listRecords, updateMemberAppRole } from "@/lib/store";
import type { AppRole } from "@/lib/types";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  await connection();
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const member = await getMemberById(id, auth.user.orgId);
  if (!member) {
    return NextResponse.json(
      { error: "Team member not found." },
      { status: 404 }
    );
  }

  const records = await listRecords(auth.user.orgId, { employeeId: id });
  return NextResponse.json({ member, records });
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }
  if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
    return NextResponse.json({ error: "Invalid JSON object." }, { status: 400 });
  }
  const body = rawBody as { appRole?: AppRole };

  if (body.appRole !== "project_manager" && body.appRole !== "developer") {
    return NextResponse.json(
      { error: "Role must be 'project_manager' or 'developer'." },
      { status: 400 }
    );
  }

  const result = await updateMemberAppRole(auth.user.orgId, id, body.appRole);
  if ("notFound" in result) {
    return NextResponse.json({ error: "Team member not found." }, { status: 404 });
  }
  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }
  return NextResponse.json({ member: result.member });
}
