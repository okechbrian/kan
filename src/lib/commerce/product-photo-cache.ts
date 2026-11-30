import Dexie from "dexie";
import {db} from "../db";
import {getDeviceToken} from "../sync";
import {REMOTE_TRANSACTION} from "../sync-tables";
import {isPrivateProductPhoto,validProductPhoto} from "./catalogue";
let active=0;const waiting:Array<()=>void>=[];const requests=new Map<string,Promise<string|null>>();
function cached(value:unknown):value is string{return typeof value==="string"&&value.startsWith("data:image/")&&validProductPhoto(value);}
export async function cacheProductPhoto(id:string,reference:string):Promise<string|null>{
 if(!isPrivateProductPhoto(reference))return validProductPhoto(reference)?reference:null;
 const local=await db.products.get(id);if(local?.photo_url===reference&&cached(local.photo_cache))return local.photo_cache;
 if(!getDeviceToken()||typeof navigator!=="undefined"&&navigator.onLine===false)return null;
 const key=id+":"+reference;if(requests.has(key))return requests.get(key)!;
 const work=(async()=>{
  if(active>=4)await new Promise<void>(resolve=>waiting.push(resolve));else active++;
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try{
   const token=getDeviceToken();
   const response=await fetch(reference,{headers:{Authorization:`Bearer ${token}`},cache:"no-store",signal:controller.signal});if(!response.ok)return null;
   const data=await response.json();if(!cached(data.image)||token!==getDeviceToken())return null;
   await db.transaction("rw",db.products,async()=>{(Dexie.currentTransaction as unknown as Record<string,unknown>)[REMOTE_TRANSACTION]=true;const current=await db.products.get(id);if(current?.photo_url===reference)await db.products.update(id,{photo_cache:data.image});});
   return data.image as string;
  }catch{return null;}finally{clearTimeout(timer);const next=waiting.shift();if(next)next();else active--;requests.delete(key);}
 })();requests.set(key,work);return work;
}
export async function warmPhotosForBackup(){
 const rows=(await db.products.toArray()).filter(row=>isPrivateProductPhoto(row.photo_url)&&!cached(row.photo_cache));
 if(!rows.length)return;
 const deadline=Date.now()+8000;
 for(let offset=0;offset<rows.length&&Date.now()<deadline;offset+=16){
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{await Promise.race([Promise.all(rows.slice(offset,offset+16).map(row=>cacheProductPhoto(row.id,row.photo_url))),new Promise<void>(resolve=>{timer=setTimeout(resolve,Math.max(1,deadline-Date.now()));})]);}finally{if(timer)clearTimeout(timer);}
 }
}
