import { createHash } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { parseReturn, reconcileReturn, returnAction } from "../commerce/sale-returns";
import { applySyncBatch, deviceIdentity, SyncError, SYNC_TRANSACTION_OPTIONS } from "../server-sync";
import { authenticateTillActor } from "../till-auth";
import { owner, branch } from "./suppliers";
import { PlatformError, type SessionContext } from "./service";

type Command = ReturnType<typeof parseReturn>;
type History = Pick<Command, "lines" | "refunds" | "externalReference"> & { fingerprint:string; total:number; shopId:string };

export async function postSaleReturn(db: PrismaClient, ctx: SessionContext, session: string, deviceToken: string, input: Record<string,unknown>) {
  let command: Command;
  try {
    command = parseReturn(input);
  } catch (error) {
    throw new PlatformError(error instanceof Error ? error.message : "Invalid return", 400);
  }
  const fingerprint = createHash("sha256").update(JSON.stringify(command)).digest("hex");
  const eventId = "ret:" + command.id;
  const result = await db.$transaction(async tx => {
    await owner(tx, ctx, session);
    await branch(tx, ctx, command.shopId);
    const device = await deviceIdentity(tx, deviceToken);
    if (!device || device.shopId !== command.shopId || device.businessId !== ctx.businessId) throw new PlatformError("Use this branch's paired till", 403);
    const auth = await authenticateTillActor(tx, device, input.actor);
    if (!auth.ok) return { denied:auth };
    if (auth.actor.role !== "owner") throw new PlatformError("Owner only", 403);

    const existing = await tx.auditEvent.findUnique({where:{id:eventId}});
    if (existing) {
      if (existing.business_id !== ctx.businessId || existing.target_id !== command.saleId || existing.action !== returnAction) throw new PlatformError("Return not found", 404);
      const previous:History = JSON.parse(existing.metadata);
      if (previous.fingerprint !== fingerprint) throw new PlatformError("Retry the original saved return", 409);
      return { id:command.id, total:previous.total, replayed:true };
    }
    const sale = await tx.sale.findUnique({where:{id:command.saleId},include:{sale_lines:true,tenders:true,customer:true}});
    if (!sale || sale.shop_id !== command.shopId) throw new PlatformError("Sale not found", 404);
    if (sale.status !== "completed") throw new PlatformError("Only completed sales can be returned", 409);
    if (command.shiftId) {
      const shift = await tx.shift.findUnique({where:{id:command.shiftId}});
      if (!shift || shift.shop_id !== command.shopId || shift.status !== "open") throw new PlatformError("Open and sync this branch's till before a cash refund", 409);
    }
    const events = await tx.auditEvent.findMany({where:{business_id:ctx.businessId,action:returnAction,target_id:sale.id}});
    const history:History[] = events.map(event => JSON.parse(event.metadata));
    const balance = sale.customer?.balance ?? 0;
    if ((command.refunds.credit || command.refunds.collected_credit_cash) && input.reviewedBalance !== balance) {
      throw new PlatformError("Customer balance changed. Refresh and review the credit again.", 409);
    }
    let posting;
    try {
      posting = reconcileReturn(command, sale.sale_lines, sale.tenders, history, balance);
    } catch (error) {
      throw new PlatformError(error instanceof Error ? error.message : "Invalid refund allocation", 409);
    }
    const common = { shop_id:command.shopId, user_id:auth.actor.id, created_at:new Date().toISOString() };
    const rows = posting.slices.map(({line,qty}) => ({
      table:"stock_movements", id:eventId+":"+line.id, row_id:eventId+":"+line.id, op:"insert",
      payload:{...common, type:"sale_return", product_id:line.product_id, batch_id:line.batch_id, unit_cost:line.buying_price_snapshot, qty_delta:qty, reason:command.reason, ref_id:sale.id},
    }));
    const mutations:unknown[] = [...rows];
    if (command.refunds.credit) mutations.push({
      table:"deni_ledger", id:eventId+":deni", row_id:eventId+":deni", op:"insert",
      payload:{...common, type:"sale_return", customer_id:sale.customer_id, sale_id:sale.id, amount:-command.refunds.credit, note:command.reason},
    });
    if (command.cash) mutations.push({
      table:"cash_movements", id:eventId+":cash", row_id:eventId+":cash", op:"insert",
      payload:{...common, type:"refund", shift_id:command.shiftId, amount:command.cash, reason:command.reason},
    });
    await applySyncBatch(tx, {...device,actor:auth.actor,authorizedReturnId:eventId}, mutations);
    await tx.auditEvent.create({data:{
      id:eventId, business_id:ctx.businessId, account_id:ctx.accountId, target_type:"sale", target_id:sale.id, action:returnAction,
      metadata:JSON.stringify({...command,fingerprint,total:posting.total,actorId:auth.actor.id,reviewedBalance:balance}),
    }});
    return { id:command.id, total:posting.total, replayed:false };
  }, SYNC_TRANSACTION_OPTIONS).catch(error => {
    if (error instanceof SyncError) throw new PlatformError(error.message,error.status);
    if (error?.code === "P2002") throw new PlatformError("Retry the same saved return",503);
    throw error;
  });
  if (result.denied) throw new PlatformError(result.denied.error,result.denied.status);
  return result;
}

export async function readSaleReturns(db: PrismaClient, ctx: SessionContext, session: string, shopId: string, saleId: string) {
  return db.$transaction(async tx => {
    await owner(tx,ctx,session);
    await branch(tx,ctx,shopId);
    const sale = await tx.sale.findUnique({where:{id:saleId},include:{sale_lines:{include:{product:{select:{name:true}}}},tenders:true,customer:{select:{id:true,name:true,balance:true}}}});
    if (!sale || sale.shop_id !== shopId) throw new PlatformError("Sale not found",404);
    const returns = await tx.auditEvent.findMany({where:{business_id:ctx.businessId,action:returnAction,target_id:sale.id},orderBy:{created_at:"desc"}});
    return {sale, returns:returns.map(event=>({...JSON.parse(event.metadata),createdAt:event.created_at}))};
  },SYNC_TRANSACTION_OPTIONS);
}
