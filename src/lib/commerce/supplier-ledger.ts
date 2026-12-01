export const SUPPLIER_AMOUNT_MAX = 2147483647;
export function supplierName(value: unknown): string {
 if(typeof value!=="string"||!value.trim()||value.trim().length>120||/[\x00-\x1f]/.test(value))throw new Error("invalid_supplier_name");
 return value.trim().replace(/\s+/g," ");
}
export function supplierKey(value: unknown){return supplierName(value).toLowerCase();}
export function supplierAmount(value:unknown):number{
 if(!Number.isSafeInteger(value)||Number(value)<1||Number(value)>SUPPLIER_AMOUNT_MAX)throw new Error("invalid_supplier_amount");return Number(value);
}
export function supplierText(value:unknown,max:number,required=false){if(typeof value!=="string"||value.trim().length>max||required&&!value.trim()||/[\x00-\x1f]/.test(value))throw new Error("invalid_supplier_text");return value.trim();}
export function ugandaDate(now=new Date()){return new Date(now.getTime()+10800000).toISOString().slice(0,10);}
export function supplierDate(value:unknown,now=new Date()){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value||value>ugandaDate(now))throw new Error("invalid_supplier_date");return value;
}
export type SupplierEntry={id:string;kind:string;amount:number;reversal_of:string|null};
export function supplierBalance(entries:Pick<SupplierEntry,"amount">[]){let total=0;for(const row of entries){if(!Number.isSafeInteger(row.amount))throw new Error("invalid_supplier_amount");total+=row.amount;if(!Number.isSafeInteger(total))throw new Error("supplier_balance_out_of_range");}return total;}
export function checkedSupplierBalance(current:number,delta:number){const next=supplierBalance([{amount:current},{amount:delta}]);if(next<0)throw new Error("payment_exceeds_supplier_balance");if(next>SUPPLIER_AMOUNT_MAX)throw new Error("supplier_balance_out_of_range");return next;}
export function supplierEntryDelta(action:"bill"|"payment"|"refund"|"reverse",amount:unknown,original?:SupplierEntry){
 if(action!=="reverse")return supplierAmount(amount)*(action==="payment"?-1:1);
 if(!original||!['bill','payment','refund'].includes(original.kind)||original.reversal_of)throw new Error("entry_cannot_be_reversed");return -original.amount;
}

export type SupplierCommand={id:string;shopId:string;action:"create"|"edit"|"bill"|"payment"|"refund"|"reverse";supplierId:string;name:string;phone:string;revision:number;amount:number;reference:string;note:string;occurredOn:string;entryId:string};
export function parseSupplierCommand(input:unknown):SupplierCommand{
 const b=input as Record<string,unknown>|null;
 const validId=(v:unknown):v is string=>typeof v==="string"&&/^[-a-zA-Z0-9_]{1,80}$/.test(v);
 if(!b||!validId(b.id)||!validId(b.shopId)||!['create','edit','bill','payment','refund','reverse'].includes(String(b.action)))throw new Error('invalid_supplier_command');
 const action=b.action as SupplierCommand['action'],supplierId=action==='create'?b.id:b.supplierId;if(!validId(supplierId))throw new Error('invalid_supplier');
 const contact=action==='create'||action==='edit';
 const revision=action==='edit'?b.revision:0;if(!Number.isSafeInteger(revision)||Number(revision)<0||Number(revision)>SUPPLIER_AMOUNT_MAX)throw new Error('invalid_supplier_revision');
 if(action==='reverse'&&!validId(b.entryId))throw new Error('invalid_supplier_entry');
 return {id:b.id,shopId:b.shopId,action,supplierId,name:contact?supplierName(b.name):'',phone:contact?supplierText(b.phone??'',40):'',revision:Number(revision),amount:action==='bill'||action==='payment'||action==='refund'?supplierAmount(b.amount):0,reference:action==='bill'||action==='payment'||action==='refund'?supplierText(b.reference,120,true):'',note:contact?'':supplierText(b.note??'',300,action==='reverse'),occurredOn:contact?'':supplierDate(b.occurredOn),entryId:action==='reverse'?String(b.entryId):''};
}

export function signedSupplierBalance(current:number,delta=0){const n=supplierBalance([{amount:current},{amount:delta}]);if(Math.abs(n)>SUPPLIER_AMOUNT_MAX)throw new Error("supplier_balance_out_of_range");return n;}
