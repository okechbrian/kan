import {db} from "../db";
import {ownerContext} from "../dashboard/access";
import {branchCopyPlan} from "./branch-copy";
export async function copyLocalCatalogue(from:string,to:string,ids:string[]){
 return db.transaction("rw",[db.products,db.users,db.shops],async()=>{
 const actor=await ownerContext(to),source=await db.shops.get(from),target=await db.shops.get(to);
 if(from===to||!source?.active||!target?.active||source.business_id!==actor.businessId||target.business_id!==actor.businessId)throw new Error("Branch access denied");
 if(!ids.length||ids.length>100||new Set(ids).size!==ids.length)throw new Error("Select 1–100 products");
 const products=await db.products.bulkGet(ids);if(products.some(p=>!p||p.shop_id!==from))throw new Error("Product access denied");
 const plan=branchCopyPlan(products as NonNullable<typeof products[number]>[],await db.products.where('shop_id').equals(to).toArray(),to);
 if(plan.rows.some(p=>p.photo_url.startsWith('/api/')))throw new Error("Load source images before copying offline");
 if(new TextEncoder().encode(JSON.stringify(plan.rows)).length>700000)throw new Error("Choose fewer products with images so one atomic copy can sync");
 await db.products.bulkAdd(plan.rows);return {copied:plan.rows.length,skipped:plan.skipped.length};
 });
}
