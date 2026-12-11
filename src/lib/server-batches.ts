import type {Prisma} from "@prisma/client";
import {ugandaDate} from "./commerce/batch-ledger";
export class BatchLedgerError extends Error{constructor(message:string,public status=409){super(message);}}
export async function validateBatchSync(tx:Prisma.TransactionClient,shopId:string,mutations:Array<{table:string;row_id:string;payload:any}>){
 const ids=Array.from(new Set(mutations.flatMap(m=>m.table==='batches'?[m.row_id]:['sale_lines','stock_movements'].includes(m.table)&&m.payload.batch_id?[m.payload.batch_id]:[])));
 if(!ids.length)return;
 const batches=await tx.batch.findMany({where:{shop_id:shopId,id:{in:ids}}});if(batches.length!==ids.length)throw new BatchLedgerError('Batch access denied',403);
 const movements=await tx.stockMovement.findMany({where:{shop_id:shopId,batch_id:{in:ids}}});
 for(const batch of batches){const events=movements.filter(m=>m.batch_id===batch.id);
  if(!batch.ledger_tracked){if(events.length)throw new BatchLedgerError('Legacy batches require review');continue;}
  const receipts=events.filter(m=>m.type==='receive');if(receipts.length!==1||receipts[0].qty_delta<=0||receipts[0].ref_id!==batch.receive_id||receipts[0].created_at.toISOString()!==batch.created_at.toISOString())throw new BatchLedgerError('Batch receipt must reconcile exactly once');
  for(const movement of events)if(movement.product_id!==batch.product_id||movement.unit_cost!==batch.unit_cost||!['receive','sale','void','adjust','transfer_out','transfer_return','purchase_return','sale_return','production_input'].includes(movement.type))throw new BatchLedgerError('Batch movement does not match its product and cost');
  const quantity=events.reduce((sum,m)=>sum+m.qty_delta,0);if(!Number.isSafeInteger(quantity)||quantity< -2147483648||quantity>2147483647)throw new BatchLedgerError('Batch balance out of range');await tx.batch.update({where:{id:batch.id},data:{quantity}});
 }
 const saleIds=Array.from(new Set(mutations.filter(m=>m.table==='sale_lines'&&m.payload.batch_id||m.table==='stock_movements'&&m.payload.batch_id&&['sale','void'].includes(m.payload.type)).map(m=>m.table==='sale_lines'?m.payload.sale_id:m.payload.ref_id)));
 if(!saleIds.length)return;
 const sales=await tx.sale.findMany({where:{shop_id:shopId,id:{in:saleIds}},include:{sale_lines:true}}),saleMoves=await tx.stockMovement.findMany({where:{shop_id:shopId,ref_id:{in:saleIds},type:{in:['sale','void']}}});
 if(sales.length!==saleIds.length)throw new BatchLedgerError('Batch sale not found');
 const key=(product:string,batch:string|null|undefined,cost:number)=>JSON.stringify([product,batch??null,cost]);
 for(const sale of sales){const expected=new Map<string,number>();for(const line of sale.sale_lines){
  if(line.batch_id){const batch=batches.find(b=>b.id===line.batch_id)??await tx.batch.findUnique({where:{id:line.batch_id}});if(!batch?.ledger_tracked||batch.shop_id!==shopId||batch.product_id!==line.product_id||batch.unit_cost!==line.buying_price_snapshot||batch.expiry_date&&batch.expiry_date.toISOString().slice(0,10)<ugandaDate(sale.created_at))throw new BatchLedgerError('Batch sale allocation or expiry denied');}
  const id=key(line.product_id,line.batch_id,line.buying_price_snapshot);expected.set(id,(expected.get(id)??0)+line.qty);
 }
 for(const type of ['sale','void']){const actual=new Map<string,number>();for(const movement of saleMoves.filter(m=>m.ref_id===sale.id&&m.type===type)){if(movement.unit_cost===null||movement.qty_delta*(type==='sale'?-1:1)<=0)throw new BatchLedgerError('Invalid batch sale reversal');const id=key(movement.product_id,movement.batch_id,movement.unit_cost);actual.set(id,(actual.get(id)??0)+movement.qty_delta*(type==='sale'?-1:1));}
 const wanted=type==='void'&&sale.status!=='voided'?new Map<string,number>():expected;if(actual.size!==wanted.size||Array.from(wanted).some(([id,qty])=>actual.get(id)!==qty))throw new BatchLedgerError('Sale batch allocations do not reconcile');}
 }
}
