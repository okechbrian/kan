import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { verifyPin } from "./pin";

export type TillActor = { id: string; role: string };
type Scope = { businessId: string; shopId: string; deviceId?: string };
export async function authenticateTillActor(tx: Prisma.TransactionClient, scope: Scope, input: unknown) {
  const body = input as Record<string, unknown> | null;
  if (!body || typeof body.id !== "string" || typeof body.pin !== "string" || !/^\d{4,6}$/.test(body.pin)) {
    return { ok: false as const, status: 401, error: "pin_required" };
  }
  const target = scope.deviceId ?? scope.shopId;
  const recent = { business_id: scope.businessId, action: "till.pin_denied", target_id: target, created_at: { gte: new Date(Date.now() - 30000) } };
  if (await tx.auditEvent.count({ where: recent }) >= 5) return { ok: false as const, status: 429, error: "pin_locked" };
  const user = await tx.user.findUnique({ where: { id: body.id } });
  if (!user?.active || !["owner", "manager", "attendant"].includes(user.role) || user.business_id !== scope.businessId ||
      (user.role !== "owner" && user.shop_id !== scope.shopId) || !await verifyPin(body.pin, user.pin_hash)) {
    // Return rather than throw: the enclosing transaction must commit this attempt.
    await tx.auditEvent.create({ data: { id: randomUUID(), business_id: scope.businessId, action: "till.pin_denied", target_type: "device", target_id: target } });
    return { ok: false as const, status: 401, error: "invalid_pin" };
  }
  return { ok: true as const, actor: { id: user.id, role: user.role } };
}
