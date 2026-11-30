import {db,type Product} from "../db";
import {ownerContext} from "../dashboard/access";
import {saveCatalogueProduct} from "./catalogue-service";
import {catalogueCode} from "./catalogue-codes";
import {IMPORT_LIMIT,type ImportPreview,type ImportRow} from "./catalogue-import";
export function duplicateRows(rows:ImportRow[],existing:Product[]){
 const names=new Set(existing.map(p=>p.name.trim().toLowerCase())),codes=new Set(existing.flatMap(p=>[p.barcode,p.sku_code].filter(Boolean).map(x=>catalogueCode(x!))));const accepted:ImportRow[]=[],skipped:number[]=[];
 for(const row of rows){const name=row.input.name.trim().toLowerCase(),keys=[row.input.barcode,row.input.skuCode].filter(Boolean).map(x=>catalogueCode(x!));if(names.has(name)||keys.some(x=>codes.has(x))){skipped.push(row.line);continue;}names.add(name);keys.forEach(x=>codes.add(x));accepted.push(row);}return {accepted,skipped};
}
export async function importCatalogue(shopId:string,preview:ImportPreview){
 if(preview.errors.length||!preview.rows.length||preview.rows.length>IMPORT_LIMIT)throw new Error("Fix every file error before importing");
 // Stable automatic codes reserve the same import identity on other tills/branches.
 // Hash outside IndexedDB so WebCrypto cannot expire the write transaction.
 const prepared=await Promise.all(preview.rows.map(async row=>{
  if(row.input.skuCode)return row;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.input.name.trim().toLowerCase()));
  const code='IMP-'+Array.from(new Uint8Array(digest)).map(byte=>byte.toString(16).padStart(2,'0')).join('').toUpperCase();
  return {...row,input:{...row.input,skuCode:code}};
 }));
 return db.transaction("rw",[db.products,db.stock_movements,db.sale_lines,db.users,db.shops],async()=>{
 await ownerContext(shopId);const plan=duplicateRows(prepared,await db.products.where("shop_id").equals(shopId).toArray());
 for(const row of plan.accepted)await saveCatalogueProduct({shopId,input:row.input,openingQty:row.openingQty});return {imported:plan.accepted.length,skipped:plan.skipped.length};
 });
}
