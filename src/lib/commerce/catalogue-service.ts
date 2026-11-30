import {db} from "../db";
import {permissionContext} from "../dashboard/access";
import {generateId} from "../uuid";
import {catalogueCode} from "./catalogue-codes";
import {validateProduct,UNITS,type CatalogueProductInput} from "./catalogue";
export async function saveCatalogueProduct(args:{shopId:string;id?:string;input:CatalogueProductInput;openingQty?:number;variantOf?:string|null;variantLabel?:string}) {
 return db.transaction("rw",[db.products,db.stock_movements,db.sale_lines,db.users,db.shops],async()=>{
  const actor=await permissionContext("manage_products",args.shopId);
  const existing=args.id?await db.products.get(args.id):undefined;
  if(args.id&&(!existing||existing.shop_id!==args.shopId))throw new Error("Product access denied");
  const legacyUnit=existing&&args.input.unit===existing.unit&&!(UNITS as readonly string[]).includes(existing.unit);
  const result=validateProduct({...args.input,unit:legacyUnit?"pc":args.input.unit});
  if(!result.ok)throw new Error(result.error.replaceAll("_"," "));
  const value=result.value;if(legacyUnit)value.unit=existing.unit;
  const qty=args.openingQty??0;
  if(!Number.isSafeInteger(qty)||qty<0||qty>2147483647||(existing&&qty!==0))throw new Error("Opening stock must be a non-negative integer on a new product only");
  if(existing&&value.unit!==existing.unit&&(await db.stock_movements.where("product_id").equals(existing.id).count()||await db.sale_lines.where("product_id").equals(existing.id).count()))throw new Error("The unit is locked after stock or sales. Create another SKU for another pack size.");
  const id=existing?.id??generateId(),parentId=existing?.variant_of_id??args.variantOf??null,label=(args.variantLabel??existing?.variant_label??"").trim();
  if(label.length>80||(parentId&&!label)||(!parentId&&label))throw new Error("Enter a variant label for a linked variant");
  if(parentId){const parent=await db.products.get(parentId);if(!parent||parent.shop_id!==args.shopId||parent.id===id||parent.variant_of_id)throw new Error("Variant parent must be a base product in this branch");}
  const sku=value.skuCode||(!existing?`KAN-${id.slice(0,8).toUpperCase()}`:"");
  const codes=new Set([value.barcode,sku].filter(Boolean).map(catalogueCode));
  const conflict=(await db.products.where("shop_id").equals(args.shopId).toArray()).some(p=>p.id!==id&&[p.barcode??"",p.sku_code].some(code=>code&&codes.has(catalogueCode(code))));
  if(conflict)throw new Error("This code belongs to another product, including archived products");
  const row={id,shop_id:args.shopId,name:value.name,unit:value.unit,buying_price:value.buyingPrice,selling_price:value.sellingPrice,brand:value.brand,barcode:value.barcode,sku_code:sku,photo_url:value.photoUrl,photo_cache:existing?.photo_url===value.photoUrl?existing.photo_cache??"":"",is_fast_mover:value.fastMover,reorder_level:value.reorderLevel,expiry_tracked:existing?.expiry_tracked??value.expiryTracked,variant_of_id:parentId,variant_label:label,active:existing?.active??true,stock_qty:existing?.stock_qty??qty,server_updated_at:existing?.server_updated_at??new Date().toISOString()};
  if(existing)await db.products.update(id,row);else await db.products.add(row);
  if(qty)await db.stock_movements.add({id:generateId(),shop_id:args.shopId,product_id:id,user_id:actor.userId,type:"receive",qty_delta:qty,reason:"Opening catalogue stock",ref_id:id,created_at:new Date().toISOString()});
  return id;
 });
}
export async function setCatalogueActive(shopId:string,id:string,active:boolean){
 await db.transaction("rw",[db.products,db.users,db.shops],async()=>{await permissionContext("manage_products",shopId);const product=await db.products.get(id);if(!product||product.shop_id!==shopId)throw new Error("Product access denied");await db.products.update(id,{active});});
}
