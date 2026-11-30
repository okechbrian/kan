import type {Batch} from "../db";
export function ugandaDate(at:Date|string=new Date()){return new Date(new Date(at).getTime()+3*60*60*1000).toISOString().slice(0,10);}
export function validBatchDate(value:unknown):value is string{
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const date=new Date(value+'T00:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function validateBatchDates(manufactured:string|null,expiry:string|null,received:string){
 if(manufactured&&!validBatchDate(manufactured)||expiry&&!validBatchDate(expiry))throw new Error('Enter a valid calendar date');
 if(manufactured&&(manufactured>ugandaDate(received)||expiry&&manufactured>expiry))throw new Error('Production date must precede receipt and expiry');
}
export function batchBalance(id:string,movements:ReadonlyArray<{batch_id?:unknown;qty_delta?:unknown}>){const total=movements.filter(m=>m.batch_id===id).reduce((sum,m)=>{if(!Number.isSafeInteger(m.qty_delta))throw new Error('Invalid batch movement');return sum+Number(m.qty_delta);},0);if(!Number.isSafeInteger(total))throw new Error('Invalid batch balance');return total;}
export type BatchSlice={batchId:string|null;qty:number;cost:number};
export function allocateBatches(batches:Batch[],requested:number,fallbackCost:number,at:Date|string=new Date()){
 if(!Number.isSafeInteger(requested)||requested<0)throw new Error('Invalid quantity');const today=ugandaDate(at);
 const eligible=batches.filter(b=>b.ledger_tracked&&(!b.expiry_date||b.expiry_date>=today)).sort((a,b)=>(a.expiry_date??'9999-99-99').localeCompare(b.expiry_date??'9999-99-99')||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
 let remaining=requested;const slices:BatchSlice[]=[];
 for(const batch of eligible){const qty=Math.min(Math.max(0,batch.quantity),remaining);if(qty){slices.push({batchId:batch.id,qty,cost:batch.unit_cost??0});remaining-=qty;}if(!remaining)break;}
 if(remaining)slices.push({batchId:null,qty:remaining,cost:fallbackCost});
 return {slices,shortfall:remaining,expired:batches.some(b=>b.ledger_tracked&&b.quantity>0&&b.expiry_date&&b.expiry_date<today)};
}
