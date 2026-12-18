import { db, type User } from "./db";
import { setSyncProof, signOutCloudOwner } from "./sync-proof";
import { hasPermission, type Permission } from "./platform/access";
import { beginStaffPresence, endStaffPresence, resetStaffPresence } from "./staff-presence";
import { generateId } from "./uuid";

const USER_KEY = "duuka_user_id";
const SHOP_KEY = "duuka_shop_id";
const ROLE_KEY = "duuka_role";

export function getSession(): { userId: string; shopId: string } | null {
  if (typeof window === "undefined") return null;
  const userId = localStorage.getItem(USER_KEY);
  const shopId = localStorage.getItem(SHOP_KEY);
  if (!userId || !shopId) return null;
  return { userId, shopId };
}

export async function getCurrentUser(): Promise<{
  userId: string;
  shopId: string;
  role: User["role"];
  name: string;
} | null> {
  const session = getSession();
  if (!session) return null;
  const user = await db.users.get(session.userId);
  const shop = await db.shops.get(session.shopId);
  if (!user || !user.active || !["owner", "manager", "attendant"].includes(user.role) || !shop?.active || user.business_id !== shop.business_id ||
      (user.role !== "owner" && user.shop_id !== shop.id)) return null;
  return {
    userId: session.userId,
    shopId: session.shopId,
    role: user.role,
    name: user.name,
  };
}

export async function requireOwner(userId: string, shopId?: string): Promise<void> {
  const user = await db.users.get(userId);
  if (!user?.active || user.role !== "owner") {
    throw new Error("Owner only");
  }
  if (shopId) await requireShopUser(userId, shopId);
}

export async function requireTillPermission(userId: string, shopId: string, permission: Permission) {
  const user = await requireShopUser(userId, shopId);
  if (!hasPermission(user.role, permission)) throw new Error("Owner or manager permission required");
  return user;
}

export async function requireShopUser(userId: string, shopId: string) {
  const [user, shop] = await Promise.all([db.users.get(userId), db.shops.get(shopId)]);
  if (!user?.active || !hasPermission(user.role, "sell") || !shop?.active || user.business_id !== shop.business_id ||
      (user.role !== "owner" && user.shop_id !== shopId)) throw new Error("Shop access denied");
  return user;
}

export async function requireOpenShift(shopId: string, shiftId: string, userId: string) {
  const user = await requireShopUser(userId, shopId);
  const shift = await db.shifts.get(shiftId);
  if (!shift || shift.shop_id !== shopId || shift.status !== "open" ||
      (user.role !== "owner" && shift.user_id !== userId)) throw new Error("Till is not open");
  return shift;
}

export async function setSession(
  userId: string,
  shopId: string,
  pin?: string
): Promise<void> {
  resetStaffPresence();
  setSyncProof(pin ? { id: userId, shopId, pin } : null);
  localStorage.setItem(USER_KEY, userId);
  localStorage.setItem(SHOP_KEY, shopId);
  const user = await db.users.get(userId);
  if (user) {
    if (pin && user.role !== "owner") {
      await beginStaffPresence(shopId, userId, pin);
    } else if (pin) {
      await db.staff_sign_ins.add({ id: generateId(), shop_id: shopId, user_id: userId, created_at: new Date().toISOString() })
        .catch(() => undefined);
    }
    localStorage.setItem(ROLE_KEY, user.role);
    if (user.role !== "owner" && typeof navigator !== "undefined" && navigator.onLine) void signOutCloudOwner();
  }
  window.dispatchEvent(new Event("kan-session"));
}

export function lockTill(user: { shopId: string; userId: string; role: User["role"] }) {
  const session = getSession();
  const recorded = session?.userId === user.userId && session.shopId === user.shopId && user.role !== "owner"
    ? endStaffPresence(user.shopId, user.userId) : undefined;
  clearSession();
  return recorded;
}

export function clearSession(): void {
  resetStaffPresence();
  setSyncProof(null);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(SHOP_KEY);
  localStorage.removeItem(ROLE_KEY);
  window.dispatchEvent(new Event("kan-session"));
}
