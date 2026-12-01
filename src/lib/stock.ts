import { db } from "./db";
import { generateId } from "./uuid";
import { requireTillPermission } from "./session";
import {batchBalance,validateBatchDates} from "./commerce/batch-ledger";
import { syncNow } from "./sync";

export type ReceiveLineInput = {
  productId: string;
  qty: number;
  unitCost: number;
  batch?: {warehouseId?:string|null;code?:string;expiryDate?:string|null;manufacturedDate?:string|null};
};

export async function receiveStock(opts:{shopId:string;userId:string;lines:ReceiveLineInput[];supplier?:string;operationId?:string}):Promise<{receiveId:string}>{
 const {shopId,userId,lines}=opts,receiveId=opts.operationId??generateId(),now=new Date().toISOString(),reason=opts.supplier?.trim()||"Stock received";
 if(!/^[A-Za-z0-9:_-]{1,100}$/.test(receiveId)||!lines.length||lines.length>100)throw new Error("Add 1–100 valid receipt lines");
 for(const line of lines){if(!Number.isSafeInteger(line.qty)||line.qty<=0||line.qty>2147483647||!Number.isSafeInteger(line.unitCost)||line.unitCost<0||line.unitCost>2147483647)throw new Error("Quantity and unit cost must be whole numbers");if(line.batch){if(typeof line.batch.code!=="undefined"&&(typeof line.batch.code!=="string"||line.batch.code.length>80))throw new Error("Batch code is too long");validateBatchDates(line.batch.manufacturedDate||null,line.batch.expiryDate||null,now);}}
 await db.transaction("rw",[db.stock_movements,db.products,db.batches,db.warehouses,db.users,db.shops],async()=>{
  await requireTillPermission(userId,shopId,"manage_stock");
  const existing=await db.stock_movements.where("ref_id").equals(receiveId).toArray();
  if(existing.length){if(existing.length!==lines.length)throw new Error("Receipt replay conflicts with saved lines");for(let i=0;i<lines.length;i++){const line=lines[i],movement=existing.find(m=>m.id===`receive-${receiveId}-${i}`);if(!movement||movement.shop_id!==shopId||movement.user_id!==userId||movement.type!=="receive"||movement.product_id!==line.productId||movement.qty_delta!==line.qty||movement.unit_cost!==line.unitCost||movement.reason!==reason)throw new Error("Receipt replay conflicts with saved lines");if(line.batch){const batch=movement.batch_id?await db.batches.get(movement.batch_id):null;if(!batch||batch.batch_code!==(line.batch.code?.trim()||`Receipt ${receiveId.slice(0,8)} / ${i+1}`)||batch.expiry_date!==(line.batch.expiryDate||null)||batch.manufactured_date!==(line.batch.manufacturedDate||null)||(batch.warehouse_id||null)!==(line.batch.warehouseId||null))throw new Error("Receipt replay conflicts with saved batch");}}return;}
  for(let i=0;i<lines.length;i++){
   const line=lines[i],product=await db.products.get(line.productId);if(!product?.active||product.shop_id!==shopId)throw new Error("Product not found");
   if(line.batch?.warehouseId){const location=await db.warehouses.get(line.batch.warehouseId);if(!location?.active||location.shop_id!==shopId)throw new Error("Location access denied or inactive");}
   let batchId:string|null=null;
   if(line.batch||product.expiry_tracked){batchId=`batch-${receiveId}-${i}`;await db.batches.add({id:batchId,shop_id:shopId,product_id:product.id,warehouse_id:line.batch?.warehouseId||null,quantity:0,ledger_tracked:true,receive_id:receiveId,batch_code:line.batch?.code?.trim()||`Receipt ${receiveId.slice(0,8)} / ${i+1}`,unit_cost:line.unitCost,manufactured_date:line.batch?.manufacturedDate||null,expiry_date:line.batch?.expiryDate||null,created_at:now});}
   await db.stock_movements.add({id:`receive-${receiveId}-${i}`,shop_id:shopId,product_id:product.id,type:"receive",qty_delta:line.qty,reason,user_id:userId,created_at:now,ref_id:receiveId,batch_id:batchId,unit_cost:line.unitCost});
   const movements=await db.stock_movements.where("product_id").equals(product.id).toArray();
   await db.products.update(product.id,{stock_qty:movements.reduce((sum,m)=>sum+m.qty_delta,0),buying_price:line.unitCost,...(batchId?{expiry_tracked:true}:{})});
   if(batchId)await db.batches.update(batchId,{quantity:batchBalance(batchId,movements)});
  }
 });void syncNow();return {receiveId};
}

export async function adjustStock(opts: {
  shopId: string;
  userId: string;
  productId: string;
  countedQty: number;
  batchId?:string;
  reason: string;
}): Promise<void> {
  const { shopId, userId, productId, countedQty, reason } = opts;
  await requireTillPermission(userId, shopId, "manage_stock");

  if (!Number.isSafeInteger(countedQty) || countedQty < 0||countedQty>2147483647) {
    throw new Error("Counted quantity must be a whole number");
  }
  if (!reason.trim()) {
    throw new Error("Reason is required");
  }

  const now = new Date().toISOString();
  await db.transaction("rw", [db.stock_movements, db.products,db.batches,db.warehouses,db.users,db.shops], async () => {
    await requireTillPermission(userId,shopId,"manage_stock");
    const product = await db.products.get(productId);
    if (!product || product.shop_id !== shopId) throw new Error("Product not found");
    const movements=await db.stock_movements.where("product_id").equals(productId).toArray(),batch=opts.batchId?await db.batches.get(opts.batchId):null;
    if(opts.batchId&&(!batch?.ledger_tracked||batch.shop_id!==shopId||batch.product_id!==productId))throw new Error("Batch access denied");
    const stock=movements.reduce((sum,m)=>sum+m.qty_delta,0),delta=countedQty-(batch?batchBalance(batch.id,movements):stock);
    await db.stock_movements.add({
      id: generateId(),
      shop_id: shopId,
      product_id: productId,
      type: "adjust",
      qty_delta: delta,
      reason: reason.trim(),
      user_id: userId,
      created_at: now,
      ref_id: "",
      batch_id:batch?.id??null,unit_cost:batch?.unit_cost??null,
    });
    await db.products
      .where("id")
      .equals(productId)
      .modify((p) => {
        p.stock_qty = stock+delta;
      });
    if(batch)await db.batches.update(batch.id,{quantity:countedQty});
  });
  void syncNow();
}
