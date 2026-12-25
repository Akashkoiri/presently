import { NextRequest, NextResponse } from "next/server";
import { requireProjectManager } from "@/lib/auth";
import { deleteOffice, updateOffice } from "@/lib/store";
import type { GeofenceOffice } from "@/lib/types";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  let body: Partial<GeofenceOffice>;
  try {
    body = (await request.json()) as Partial<GeofenceOffice>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const updated = await updateOffice(auth.user.orgId, id, body);
  if (!updated) {
    return NextResponse.json({ error: "Office not found." }, { status: 404 });
  }
  return NextResponse.json({ office: updated });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireProjectManager();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const result = await deleteOffice(auth.user.orgId, id);

  if ("error" in result) {
    return NextResponse.json({ error: result.error }, { status: 409 });
  }
  if ("notFound" in result) {
    return NextResponse.json({ error: "Office not found." }, { status: 404 });
  }
  return NextResponse.json({ deleted: true });
}
