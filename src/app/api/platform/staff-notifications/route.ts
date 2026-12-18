import { NextResponse } from "next/server";
import { getServerDb } from "../../../../lib/server-db";
import { deviceIdentity, SYNC_TRANSACTION_OPTIONS } from "../../../../lib/server-sync";
import { authenticateTillActor } from "../../../../lib/till-auth";
import { platformErrorResponse, sessionToken } from "../../../../lib/platform/http";
import { PlatformError, PlatformService } from "../../../../lib/platform/service";
import { branch, owner } from "../../../../lib/platform/suppliers";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
const actionFor = (kind: string) => "till.staff_" + kind;
const eventId = (sessionId: string, kind: string) => "staff-presence:" + sessionId + ":" + kind;

export async function GET(request: Request) {
  try {
    const token = sessionToken(request);
    const actor = await PlatformService.create().requireSession(token);
    const shopId = new URL(request.url).searchParams.get("shop") ?? "";
    const rows = await getServerDb()!.$transaction(async tx => {
      await owner(tx, actor, token!);
      await branch(tx, actor, shopId);
      return tx.auditEvent.findMany({
        where: { business_id: actor.businessId, target_type: "staff_presence", target_id: shopId,
          action: { in: [actionFor("login"), actionFor("logout")] } },
        orderBy: [{ created_at: "desc" }, { id: "desc" }],
        take: 25, select: { id: true, action: true, metadata: true, created_at: true },
      });
    }, SYNC_TRANSACTION_OPTIONS);
    const events = rows.map(row => {
      const data = JSON.parse(row.metadata) as { name: string };
      return { id: row.id, kind: row.action === actionFor("login") ? "login" : "logout",
        name: data.name, created_at: row.created_at };
    });
    return NextResponse.json({ events }, { headers });
  } catch (error) { return platformErrorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) throw new PlatformError("forbidden", 403);
    const token = request.headers.get("authorization")?.match(/^Bearer (\S{1,256})$/)?.[1];
    if (!token) throw new PlatformError("paired_device_required", 401);
    if (Number(request.headers.get("content-length")) > 2048) throw new PlatformError("invalid_presence_event", 400);
    const text = await request.text();
    if (text.length > 2048) throw new PlatformError("invalid_presence_event", 400);
    let command;
    try { command = JSON.parse(text); } catch { throw new PlatformError("invalid_presence_event", 400); }
    const { kind, sessionId, actor, shopId } = command ?? {};
    if ((kind !== "login" && kind !== "logout") || typeof sessionId !== "string" ||
        !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(sessionId) ||
        typeof shopId !== "string" || shopId.length > 128) throw new PlatformError("invalid_presence_event", 400);

    const db = getServerDb();
    if (!db) throw new PlatformError("database_not_configured", 503);
    const result = await db.$transaction(async tx => {
      const device = await deviceIdentity(tx, token);
      if (!device || device.shopId !== shopId) return { status: 403, error: "paired_branch_required" };
      const authenticated = await authenticateTillActor(tx, device, actor);
      if (!authenticated.ok) return { status: authenticated.status, error: authenticated.error };
      if (!["attendant", "manager"].includes(authenticated.actor.role)) return { status: 403, error: "staff_required" };
      const user = await tx.user.findUniqueOrThrow({ where: { id: authenticated.actor.id }, select: { name: true } });
      const identity = { userId: authenticated.actor.id, deviceId: device.deviceId, name: user.name };
      const sameSession = (row: { business_id: string; target_id: string | null; metadata: string }) => {
        const data = JSON.parse(row.metadata);
        return row.business_id === device.businessId && row.target_id === device.shopId &&
          data.userId === identity.userId && data.deviceId === identity.deviceId;
      };
      if (kind === "logout") {
        const signIn = await tx.auditEvent.findUnique({ where: { id: eventId(sessionId, "login") } });
        if (!signIn || !sameSession(signIn)) return { status: 409, error: "verified_sign_in_required" };
      }
      const id = eventId(sessionId, kind);
      await tx.auditEvent.createMany({ skipDuplicates: true, data: {
        id, business_id: device.businessId, action: actionFor(kind), target_type: "staff_presence",
        target_id: device.shopId, metadata: JSON.stringify(identity),
      } });
      const saved = await tx.auditEvent.findUniqueOrThrow({ where: { id } });
      if (!sameSession(saved)) return { status: 409, error: "presence_session_conflict" };
      return { status: 200 };
    }, SYNC_TRANSACTION_OPTIONS);
    return NextResponse.json(result.error ? { error: result.error } : { ok: true }, { status: result.status, headers });
  } catch (error) { return platformErrorResponse(error); }
}
