import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { hashPin, verifyPin } from "./pin";
import { authenticateTillActor } from "./till-auth";
import { deviceIdentity, SyncError, SYNC_TRANSACTION_OPTIONS } from "./server-sync";
import { planById } from "./platform/plans";

export async function manageTillStaff(db: PrismaClient, token: string, input: unknown) {
  const scope = await deviceIdentity(db, token);
  if (!scope) throw new SyncError("Invalid token", 401);
  const body = input as Record<string, any> | null;
  if (!body || !["list", "create", "update", "disable_legacy"].includes(body.action)) throw new SyncError("Invalid staff request");
  const changes = body.action !== "list";
  if (changes && (typeof body.id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(body.id))) throw new SyncError("Invalid staff ID");
  if (body.pin !== undefined && (typeof body.pin !== "string" || !/^\d{4,6}$/.test(body.pin))) throw new SyncError("Use a 4–6 digit PIN");
  const pinHash = body.pin ? await hashPin(body.pin) : undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        const auth = await authenticateTillActor(tx, scope, body.actor);
        if (!auth.ok) return auth;
        if (auth.actor.role !== "owner") throw new SyncError("Owner only", 403);
        if (body.action === "disable_legacy") {
          const account=await tx.account.findUnique({where:{id:body.id}});
          if(!account||account.business_id!==scope.businessId||account.role==="owner") throw new SyncError("Account access denied",403);
          if(account.active){
            await tx.account.update({where:{id:account.id},data:{active:false}});
            await tx.session.updateMany({where:{account_id:account.id,revoked_at:null},data:{revoked_at:new Date()}});
            await tx.auditEvent.create({data:{id:randomUUID(),business_id:scope.businessId,action:"staff.legacy_disabled",target_type:"account",target_id:account.id,metadata:JSON.stringify({actor_user_id:auth.actor.id})}});
          }
        } else if (changes) {
          const existing = await tx.user.findUnique({ where: { id: body.id } });
          if (existing && (existing.role === "owner" || existing.business_id !== scope.businessId || existing.shop_id !== scope.shopId)) throw new SyncError("Staff access denied", 403);
          if (body.action === "update" && !existing) throw new SyncError("Staff not found", 404);
          const name = body.name === undefined ? existing?.name : typeof body.name === "string" ? body.name.trim() : "";
          const role = body.role ?? existing?.role;
          const active = body.active ?? existing?.active ?? true;
          if (!name || name.length > 80 || !["manager", "attendant"].includes(role) || typeof active !== "boolean" || (!existing && !pinHash)) throw new SyncError("Invalid staff details");
          const next = { name, role, active, pin_hash: pinHash ?? existing!.pin_hash };
          const same = existing && existing.name === name && existing.role === role && existing.active === active && existing.pin_hash === next.pin_hash;
          if (body.action === "create" && existing && !same) throw new SyncError("Staff ID already exists", 409);
          if (!same) {
            if (existing && (typeof body.expectedVersion !== "string" || new Date(body.expectedVersion).getTime() !== existing.server_updated_at.getTime())) throw new SyncError("Staff changed on another device; reload before editing", 409);
            if (existing && !existing.active && active && (!pinHash || await verifyPin(body.pin, existing.pin_hash))) throw new SyncError("Choose a new PIN when enabling staff");
            if (active && body.pin) {
              const users = await tx.user.findMany({ where: { business_id: scope.businessId, active: true, id: { not: body.id } } });
              for (const user of users) if (await verifyPin(body.pin, user.pin_hash)) throw new SyncError("Choose a different PIN");
            }
            if (active && !existing?.active) {
              const subscription = await tx.subscription.findUnique({ where: { business_id: scope.businessId } });
              const plan = planById(subscription?.plan ?? "basic");
              const count = await tx.user.count({ where: { business_id: scope.businessId, active: true, role: { in: ["manager", "attendant"] } } });
              const legacy = await tx.account.count({ where: { business_id: scope.businessId, active: true, role: { not: "owner" } } });
              if (!plan || count + legacy >= plan.staff) throw new SyncError("Staff limit reached for this plan", 409);
            }
            const server_updated_at = new Date(Math.max(Date.now(), (existing?.server_updated_at.getTime() ?? 0) + 1));
            if (existing) await tx.user.update({ where: { id: body.id }, data: { ...next, server_updated_at } });
            else await tx.user.create({ data: { id: body.id, business_id: scope.businessId, shop_id: scope.shopId, ...next, server_updated_at } });
            const action = !existing ? "staff.created" : !active ? "staff.disabled" : pinHash ? "staff.pin_reset" : "staff.updated";
            await tx.auditEvent.create({ data: { id: randomUUID(), business_id: scope.businessId, action, target_type: "user", target_id: body.id, metadata: JSON.stringify({ actor_user_id: auth.actor.id, role, active }) } });
          }
        }
        const users = await tx.user.findMany({ where: { business_id: scope.businessId, OR: [{ shop_id: scope.shopId }, { shop_id: null, role: "owner" }] }, orderBy: { name: "asc" } });
        const legacy_accounts=await tx.account.findMany({where:{business_id:scope.businessId,role:{not:"owner"}},select:{id:true,email:true,role:true,active:true}});
        return { ok: true as const, users, legacy_accounts, shop_id: scope.shopId, business_id: scope.businessId };
      }, SYNC_TRANSACTION_OPTIONS);
    } catch (error) {
      if (attempt < 2 && typeof error === "object" && error && "code" in error && ["P2034", "P2002"].includes(String(error.code))) continue;
      throw error;
    }
  }
}
