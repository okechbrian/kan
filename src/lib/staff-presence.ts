import { db } from "./db";
import { getDeviceToken } from "./sync";
import { getSyncProof } from "./sync-proof";
import { generateId } from "./uuid";

type Kind = "login" | "logout";
type Presence = { id: string; shopId: string; userId: string; confirmed: Promise<boolean> };
let presence: Presence | null = null;
const localSessionKey = "kan:staff-presence-session";

function localEvent(sessionId: string, shopId: string, userId: string, kind: Kind) {
  return db.staff_sign_ins.add({
    id: "staff-presence:" + sessionId + ":" + kind, shop_id: shopId, user_id: userId,
    created_at: new Date().toISOString(), kind,
  }).catch(() => undefined);
}

async function report(token: string, body: string) {
  if (!navigator.onLine) return false;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await fetch("/api/platform/staff-notifications", {
        method: "POST", keepalive: true, cache: "no-store",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(5500), body,
      });
      if (result.ok) return true;
      if (result.status !== 503) return false;
    } catch {
      if (!navigator.onLine) return false;
    }
  }
  return false;
}

export async function beginStaffPresence(shopId: string, userId: string, pin: string) {
  const id = generateId();
  const token = getDeviceToken();
  try { globalThis.sessionStorage?.setItem(localSessionKey, [shopId, userId, id].join("|")); }
  catch { /* Activity can still be recorded without tab storage. */ }
  presence = { id, shopId, userId, confirmed: token
    ? report(token, JSON.stringify({ sessionId: id, shopId, kind: "login", actor: { id: userId, pin } }))
    : Promise.resolve(false) };
  await localEvent(id, shopId, userId, "login");
}

export function endStaffPresence(shopId: string, userId: string) {
  const current = presence?.shopId === shopId && presence.userId === userId ? presence : null;
  let localSession = "";
  try { localSession = globalThis.sessionStorage?.getItem(localSessionKey) ?? ""; }
  catch { /* Use the in-memory session when tab storage is blocked. */ }
  const [localShop, localUser, localId] = localSession.split("|");
  const id = current?.id ?? (localShop === shopId && localUser === userId && localId ? localId : generateId());
  const proof = getSyncProof();
  const token = getDeviceToken();
  const saved = localEvent(id, shopId, userId, "logout");
  if (current && proof?.shopId === shopId && proof.id === userId && token && navigator.onLine) {
    const body = JSON.stringify({ sessionId: id, shopId, kind: "logout", actor: { id: userId, pin: proof.pin } });
    void current.confirmed.then(confirmed => { if (confirmed) return report(token, body); });
  }
  return saved;
}

export function resetStaffPresence() {
  presence = null;
  try { globalThis.sessionStorage?.removeItem(localSessionKey); }
  catch { /* Locking the till must also work without tab storage. */ }
}
