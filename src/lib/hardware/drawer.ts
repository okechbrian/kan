import { db } from "../db";
import { verifyPin } from "../pin";
import { getCurrentUser, requireOpenShift } from "../session";

export function cashEligible(total: number, tenders: {method: string; amount: number}[]) {
  return Number.isSafeInteger(total) && total > 0 &&
    tenders.every(t => Number.isSafeInteger(t.amount) && t.amount >= 0) &&
    tenders.some(t => t.method === "cash" && t.amount > 0) &&
    tenders.reduce((sum,t) => sum + t.amount, 0) === total;
}

export type DrawerRequest = { userId: string; shopId: string } &
  ({saleId: string} | {pin: string});

// Called after the browser's device chooser. Never rely on the displayed receipt alone.
export async function authorizeDrawer(request: DrawerRequest) {
  const user = await getCurrentUser();
  if (!user || user.shopId !== request.shopId || user.userId !== request.userId) return false;
  if ("saleId" in request) {
    const sale = await db.sales.get(request.saleId);
    if (!sale || sale.status !== "completed" || sale.shop_id !== user.shopId ||
        sale.user_id !== user.userId) return false;
    await requireOpenShift(user.shopId, sale.shift_id, user.userId);
    const tenders = await db.tenders.where("sale_id").equals(sale.id).toArray();
    return cashEligible(sale.total, tenders);
  }

  if (user.role !== "owner" || !/^\d{4,6}$/.test(request.pin)) return false;
  const owner = await db.users.get(user.userId);
  if (!owner?.active || owner.role !== "owner") return false;
  const key = "kan.drawer.attempts." + owner.id;
  const attempts: number[] = JSON.parse(localStorage.getItem(key) ?? "[]");
  const recent = attempts.filter(time => time > Date.now() - 30000);
  if (recent.length >= 5) return false;
  localStorage.setItem(key, JSON.stringify([...recent, Date.now()]));
  if (!await verifyPin(request.pin, owner.pin_hash)) return false;
  localStorage.removeItem(key);
  return true;
}
