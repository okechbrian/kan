import type { Prisma } from "@prisma/client";
import { returnAction } from "../commerce/sale-returns";
import { loyaltyEarned } from "../commerce/loyalty";

export const loyaltyRedemptionAction = "loyalty.redeem";

export async function loyaltyBalance(tx: Prisma.TransactionClient, businessId: string, shopId: string, customerId: string) {
  const links = await tx.auditEvent.findMany({
    where: { business_id: businessId, target_id: customerId, target_type: "customer_profile", action: "customer.link.store" },
    select: { metadata: true },
  });
  const orderIds = links.map(link => link.metadata);
  const sales = await tx.sale.findMany({
    where: { shop_id: shopId, OR: [
      { customer_id: customerId },
      { customer_id: null, store_order: { is: { id: { in: orderIds } } } },
    ] },
    select: { id: true, status: true, total: true, delivery_fee: true },
  });
  if (!sales.length) return 0;
  const events = await tx.auditEvent.findMany({
    where: { business_id: businessId, target_id: { in: sales.map(sale => sale.id) },
      action: { in: [returnAction, loyaltyRedemptionAction] } },
    select: { target_id: true, action: true, metadata: true },
  });
  const refunded = new Map<string, number>();
  const redeemed = new Map<string, number>();
  for (const event of events) {
    if (!event.target_id) continue;
    const data = JSON.parse(event.metadata);
    if (event.action === returnAction) {
      if (Number.isSafeInteger(data.total) && data.total > 0) {
        refunded.set(event.target_id, (refunded.get(event.target_id) ?? 0) + data.total);
      }
    } else if (Number.isSafeInteger(data.points) && data.points > 0) {
      redeemed.set(event.target_id, data.points);
    }
  }
  return sales.reduce((balance, sale) => {
    const returns = refunded.get(sale.id) ?? 0;
    const completed = sale.status === "completed";
    const spent = completed && returns < sale.total - sale.delivery_fee ? redeemed.get(sale.id) ?? 0 : 0;
    return balance + loyaltyEarned(sale.total, sale.delivery_fee, returns, completed) - spent;
  }, 0);
}
