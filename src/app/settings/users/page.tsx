"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { generateId } from "../../../lib/uuid";
import { type User } from "../../../lib/db";
import { listTillStaff, saveTillStaff, legacyTillStaffAccounts, disableLegacyStaffAccount, type LegacyStaffAccount } from "../../../lib/till-staff";
import { getDeviceToken } from "../../../lib/sync";

export default function UsersPage() {
  const [users,setUsers]=useState<User[]>([]), [error,setError]=useState("");
  const [ready,setReady]=useState(false), [busy,setBusy]=useState(false);
  const [paired,setPaired]=useState(false);
  const [legacy,setLegacy]=useState<LegacyStaffAccount[]>([]);
  const [editing,setEditing]=useState<User|null>(null), [form,setForm]=useState(false);
  const [name,setName]=useState(""), [role,setRole]=useState<"manager"|"attendant">("attendant"), [pin,setPin]=useState("");
  const saving=useRef(false);
  const creatingId=useRef<string>();
  const load=useCallback(async()=>{try{setUsers(await listTillStaff());setLegacy(await legacyTillStaffAccounts());setReady(true);setError("");}catch(e){setError(e instanceof Error?e.message:"Could not load staff");}},[]);
  useEffect(()=>{setPaired(!!getDeviceToken());void load();},[load]);
  function edit(user:User|null){creatingId.current=user?undefined:generateId();setEditing(user);setName(user?.name??"");setRole(user?.role==="manager"?"manager":"attendant");setPin("");setForm(true);setError("");}
  async function save(event:FormEvent){
    event.preventDefault();if(saving.current)return;saving.current=true;setBusy(true);setError("");
    try{setUsers(await saveTillStaff(editing?"update":"create",{id:editing?.id??creatingId.current,name,role,pin:pin||undefined,active:true,expectedVersion:editing?.server_updated_at}));setForm(false);setPin("");creatingId.current=undefined;}
    catch(e){setError(e instanceof Error?e.message:"Staff changes not saved");}
    finally{saving.current=false;setBusy(false);}
  }
  async function disable(user:User){if(saving.current)return;saving.current=true;setBusy(true);try{setUsers(await saveTillStaff("update",{id:user.id,active:false,expectedVersion:user.server_updated_at}));setError("");}catch(e){setError(e instanceof Error?e.message:"Could not disable staff");}finally{saving.current=false;setBusy(false);}}
  async function retire(id:string){if(saving.current)return;saving.current=true;setBusy(true);try{setUsers(await disableLegacyStaffAccount(id));setLegacy(await legacyTillStaffAccounts());setError("");}catch(e){setError(e instanceof Error?e.message:"Could not disable email access");}finally{saving.current=false;setBusy(false);}}
  return <main className="mx-auto min-h-screen max-w-lg space-y-5 bg-kan-white p-4 text-kan-navy">
    <Link href="/more" className="inline-flex min-h-[44px] items-center underline">Back to till</Link>
    <h1 className="text-2xl font-bold">Users &amp; PINs</h1>
    <p>Attendants sell and collect deni in this branch. Managers also manage stock, products and branch reports. Staff changes, voids, draws, expenses, billing and settings stay owner-only.</p>
    <p className="text-sm">{paired?"Staff changes need internet. Other tills receive a reset or disable when they next refresh; cached PINs and sales keep working offline.":"This standalone till keeps its PIN users locally. Back up its books."}</p>
    {error?<div className="card space-y-3" role="alert"><p>{error}</p><Link href="/pin" className="underline">Unlock with owner PIN</Link><button onClick={()=>void load()} className="btn-secondary">Reload staff</button></div>:null}
    {ready?<>{legacy.length?<section className="card space-y-3"><h2 className="font-bold">Older email logins</h2><p>Disable old email access before creating a branch PIN user. History is kept.</p>{legacy.map(account=><div key={account.id} className="space-y-2"><p className="break-all">{account.email} · {account.active?"Active":"Disabled"}</p>{account.active?<button className="btn-secondary" disabled={busy} onClick={()=>void retire(account.id)}>Disable email access</button>:null}</div>)}</section>:null}<div className="space-y-3">{users.map(user=><section className="card space-y-3" key={user.id}><div><h2 className="break-words font-bold">{user.name}</h2><p className="capitalize">{user.role} · {user.active?"Active":"Disabled"}</p></div>{user.role!=="owner"?<div className="flex flex-wrap gap-3"><button className="btn-secondary" disabled={busy} onClick={()=>edit(user)}>{user.active?"Edit / reset PIN":"Enable with new PIN"}</button>{user.active?<button className="btn-secondary" disabled={busy} onClick={()=>void disable(user)}>Disable {user.name}</button>:null}</div>:null}</section>)}</div>
    {!form?<button className="btn-primary w-full" onClick={()=>edit(null)}>Add PIN user</button>:<form onSubmit={save} className="card space-y-4"><h2 className="text-xl font-bold">{editing?"Edit PIN user":"New PIN user"}</h2><label className="block font-semibold">Name<input className="mt-2 min-h-[44px] w-full rounded-xl border border-kan-navy/25 bg-white px-3 py-3" value={name} maxLength={80} required onChange={e=>setName(e.target.value)}/></label><label className="block font-semibold">Role<select className="mt-2 min-h-[44px] w-full rounded-xl border border-kan-navy/25 bg-white px-3 py-3" value={role} onChange={e=>setRole(e.target.value as typeof role)}><option value="attendant">Attendant</option><option value="manager">Manager</option></select></label><label className="block font-semibold">{editing?"New PIN":"PIN"}<input className="mt-2 min-h-[44px] w-full rounded-xl border border-kan-navy/25 bg-white px-3 py-3" type="password" inputMode="numeric" autoComplete="off" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required={!editing||!editing.active} value={pin} onChange={e=>setPin(e.target.value)}/></label>{editing?.active?<p className="text-sm">Leave PIN empty to keep it. A reset uses the new PIN on this till immediately and on other tills after refresh.</p>:null}<div className="flex gap-3"><button disabled={busy} className="btn-primary">{busy?"Saving…":"Save PIN user"}</button><button type="button" className="btn-secondary" disabled={busy} onClick={()=>{setForm(false);setPin("");}}>Cancel</button></div></form>}</>:!error?<p>Checking owner access…</p>:null}
  </main>;
}
