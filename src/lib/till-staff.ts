import Dexie from "dexie";
import { db, type User } from "./db";
import { getCurrentUser } from "./session";
import { getDeviceToken, isOnline } from "./sync";
import { getSyncProof, rejectSyncProof } from "./sync-proof";
import { REMOTE_TRANSACTION } from "./sync-tables";
import { hashPin, verifyPin } from "./pin";
import { generateId } from "./uuid";

export type StaffChange = { id?: string; name?: string; role?: "manager" | "attendant"; pin?: string; active?: boolean; expectedVersion?: string };
export type LegacyStaffAccount={id:string;email:string;role:string;active:boolean};
let legacy:{businessId:string;accounts:LegacyStaffAccount[]}|null=null;
async function owner() {
  const actor = await getCurrentUser();
  if (!actor || actor.role !== "owner") throw new Error("Unlock with the owner PIN to manage staff");
  const shop = await db.shops.get(actor.shopId);
  if (!shop) throw new Error("Shop not found");
  return { ...actor, businessId: shop.business_id };
}
async function cached() {
  const actor = await owner();
  return db.users.filter((u) => u.business_id === actor.businessId && (u.shop_id === actor.shopId || (u.role === "owner" && u.shop_id === null))).toArray();
}
async function request(action: "list" | "create" | "update" | "disable_legacy", change: StaffChange = {}) {
  const actor = await owner();
  const proof = getSyncProof();
  if (!proof || proof.id !== actor.userId || proof.shopId !== actor.shopId) throw new Error("Unlock again with the owner PIN before syncing staff");
  if (!isOnline()) throw new Error("Connect to the internet to change staff on a paired till");
  const response = await fetch("/api/till/staff", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", Authorization: `Bearer ${getDeviceToken()}` }, body: JSON.stringify({ action, actor: { id: proof.id, pin: proof.pin }, ...change }) });
  const data = await response.json();
  if (response.status === 401) rejectSyncProof();
  if (!response.ok) throw new Error(["invalid_pin", "pin_required"].includes(data.error) ? "Unlock again with your current owner PIN" : data.error === "pin_locked" ? "Too many PIN attempts. Wait 30 seconds." : data.error ?? "Staff changes were not saved");
  if (data.business_id !== actor.businessId || data.shop_id !== actor.shopId || !Array.isArray(data.users) || data.users.some((u:User) => u.business_id !== actor.businessId || (u.shop_id !== actor.shopId && !(u.role === "owner" && u.shop_id === null)))) throw new Error("Wrong staff response");
  legacy={businessId:actor.businessId,accounts:Array.isArray(data.legacy_accounts)?data.legacy_accounts:[]};
  await db.transaction("rw", db.users, db.outbox, async () => {
    (Dexie.currentTransaction as unknown as Record<string, unknown>)[REMOTE_TRANSACTION] = true;
    for (const row of data.users) await db.users.put(row);
  });
  return cached();
}
export async function listTillStaff() {
  await owner();
  return getDeviceToken() && isOnline() && getSyncProof() ? request("list") : cached();
}
export async function legacyTillStaffAccounts(){const actor=await owner();return legacy?.businessId===actor.businessId?legacy.accounts:[];}
export async function disableLegacyStaffAccount(id:string){return request("disable_legacy",{id});}
export async function saveTillStaff(action: "create" | "update", input: StaffChange) {
  const actor = await owner();
  const change = { ...input, id: input.id ?? generateId() };
  if (getDeviceToken()) return request(action, change);
  const pinHash = change.pin === undefined ? undefined : await hashPin(change.pin);
  await db.transaction("rw", db.users, db.shops, async () => {
    await owner();
    const existing = await db.users.get(change.id);
    if (existing && (existing.role === "owner" || existing.business_id !== actor.businessId || existing.shop_id !== actor.shopId)) throw new Error("Staff access denied");
    if (action === "update" && !existing) throw new Error("Staff not found");
    const name = (change.name ?? existing?.name ?? "").trim(), role = change.role ?? existing?.role;
    const active = change.active ?? existing?.active ?? true;
    if (!name || name.length > 80 || !["manager", "attendant"].includes(role ?? "") || (change.pin !== undefined && !/^\d{4,6}$/.test(change.pin)) || (!existing && !pinHash)) throw new Error("Enter a name and a 4–6 digit PIN");
    if (existing && change.expectedVersion !== existing.server_updated_at) throw new Error("Staff changed; reload before editing");
    if (existing && !existing.active && active && (!pinHash || await Dexie.waitFor(verifyPin(change.pin!, existing.pin_hash)))) throw new Error("Choose a new PIN when enabling staff");
    if (active && change.pin) {
      const others = await db.users.filter((u) => u.business_id === actor.businessId && u.active && u.id !== change.id).toArray();
      const matches = await Dexie.waitFor(Promise.all(others.map((u) => verifyPin(change.pin!, u.pin_hash))));
      if (matches.some(Boolean)) throw new Error("Choose a different PIN");
    }
    await db.users.put({ id: change.id, business_id: actor.businessId, shop_id: actor.shopId, name, role: role as "manager" | "attendant", active, pin_hash: pinHash ?? existing!.pin_hash, server_updated_at: new Date(Math.max(Date.now(), Date.parse(existing?.server_updated_at ?? "") + 1 || 0)).toISOString() });
  });
  return cached();
}
