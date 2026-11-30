// PIN proof lives only in this page's memory. It never enters the outbox or backup.
type Proof = { id: string; pin: string; shopId: string };
let proof: Proof | null = null;
let rejected = false;
export function setSyncProof(value: Proof | null) { proof = value; rejected = false; }
export function getSyncProof() {
  if (proof && typeof localStorage !== "undefined" && localStorage.getItem("duuka_user_id") !== proof.id) {proof=null;rejected=false;}
  return proof;
}
export function rejectSyncProof() { proof = null; rejected = true; if (typeof window !== "undefined") window.dispatchEvent(new Event("kan-session")); }
export function syncProofRejected() { return rejected; }

export async function signOutCloudOwner() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2000);
  try {
    const response = await fetch("/api/platform/logout", {method:"POST",cache:"no-store",signal:controller.signal});
    return response.ok || response.status === 401;
  } catch { return false; }
  finally { clearTimeout(timer); }
}
