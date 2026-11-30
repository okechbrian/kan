import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { manageTillStaff } from "../../../../lib/till-staff-server";
import { SyncError } from "../../../../lib/server-sync";
export const maxDuration = 60;
export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers });
  const token = request.headers.get("authorization");
  if (!token?.startsWith("Bearer ")) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  const db = getServerDb();
  if (!db) return NextResponse.json({ error: "Cloud not configured" }, { status: 503, headers });
  try {
    const result = await manageTillStaff(db, token.slice(7), await request.json().catch(() => null));
    return NextResponse.json(result.ok ? result : { error: result.error }, { status: result.ok ? 200 : result.status, headers: { ...headers, ...(!result.ok && result.status === 429 ? { "Retry-After": "30" } : {}) } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof SyncError ? error.message : "Staff changes not committed; retry after reloading" }, { status: error instanceof SyncError ? error.status : 503, headers });
  }
}
