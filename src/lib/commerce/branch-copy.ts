import type {Product} from "../db";
import {catalogueCode} from "./catalogue-codes";
import {validateProduct,isPrivateProductPhoto} from "./catalogue";
import {generateId} from "../uuid";
export function branchCopyPlan(source:Product[],target:Product[],shopId:string){
 if(source.length>100)throw new Error("Copy up to 100 selected products at a time");
 const names=new Set(target.map(p=>p.name.trim().toLowerCase())),codes=new Set(target.flatMap(p=>[p.barcode,p.sku_code].filter(Boolean).map(x=>catalogueCode(x!)))),mapped=new Map<string,string>(),rows:Product[]=[],skipped:string[]=[];
 for(const p of [...source.filter(x=>!x.variant_of_id),...source.filter(x=>x.variant_of_id)]){
  const keys=[p.barcode,p.sku_code].filter(Boolean).map(x=>catalogueCode(x!));const match=target.find(t=>t.name.trim().toLowerCase()===p.name.trim().toLowerCase()||keys.some(k=>[t.barcode,t.sku_code].some(x=>x&&catalogueCode(x)===k)));
  if(match||names.has(p.name.trim().toLowerCase())||keys.some(k=>codes.has(k))){if(match&&!match.variant_of_id&&!p.variant_of_id)mapped.set(p.id,match.id);skipped.push(p.name);continue;}
  if(!p.variant_of_id&&p.variant_label?.trim())throw new Error("Invalid variant family");
  if(p.variant_of_id&&(source.find(parent=>parent.id===p.variant_of_id)?.variant_of_id||!p.variant_label?.trim()||p.variant_label.length>80))throw new Error("Invalid variant family");
  if(p.variant_of_id&&!mapped.has(p.variant_of_id))throw new Error("Include each variant's base product; an existing base is skipped");
  const photo=isPrivateProductPhoto(p.photo_url)?p.photo_cache||p.photo_url:p.photo_url;
  const valid=validateProduct({name:p.name,unit:p.unit,buyingPrice:p.buying_price,sellingPrice:p.selling_price,brand:p.brand,barcode:p.barcode,skuCode:p.sku_code,reorderLevel:p.reorder_level,photoUrl:photo,fastMover:p.is_fast_mover,expiryTracked:p.expiry_tracked});if(!valid.ok)throw new Error(`${p.name}: ${valid.error}`);
  const value=valid.value,id=generateId(),sku=value.skuCode||`KAN-${id.slice(0,8).toUpperCase()}`;if(codes.has(catalogueCode(sku)))throw new Error("Generated code collision; preview again");codes.add(catalogueCode(sku));mapped.set(p.id,id);names.add(p.name.trim().toLowerCase());keys.forEach(k=>codes.add(k));
  rows.push({id,shop_id:shopId,name:value.name,unit:value.unit,buying_price:value.buyingPrice,selling_price:value.sellingPrice,stock_qty:0,sku_code:sku,barcode:value.barcode,brand:value.brand,reorder_level:value.reorderLevel,is_fast_mover:value.fastMover,expiry_tracked:value.expiryTracked,photo_url:photo,photo_cache:"",active:p.active,variant_of_id:p.variant_of_id?mapped.get(p.variant_of_id)!:null,variant_label:p.variant_label?.trim()??"",server_updated_at:new Date().toISOString()});
 }return {rows,skipped};
}
