export type TransferAction = "dispatch" | "receive" | "cancel";
export type TransferDraft = {fromShopId:string;toShopId:string;fromWarehouseId:string|null;toWarehouseId:string|null;note:string;lines:{productId:string;toProductId:string;quantity:number}[]};
function id(value:unknown):value is string{return typeof value==="string"&&value.length>0&&value.length<=120&&!/[\x00-\x1f]/.test(value);}
export function parseTransferDraft(value:unknown):TransferDraft{
 const d=value as TransferDraft|null;
 if(!d||!id(d.fromShopId)||!id(d.toShopId)||d.fromWarehouseId!=null&&!id(d.fromWarehouseId)||d.toWarehouseId!=null&&!id(d.toWarehouseId)||!Array.isArray(d.lines)||!d.lines.length||d.lines.length>20||typeof d.note!=="string"||d.note.length>300)throw new Error("Invalid transfer draft");
 if(d.fromShopId===d.toShopId&&(d.fromWarehouseId??null)===(d.toWarehouseId??null))throw new Error("Choose different source and destination");
 const seen=new Set<string>(),targets=new Set<string>();
 for(const line of d.lines){if(!id(line.productId)||!id(line.toProductId)||!Number.isSafeInteger(line.quantity)||line.quantity<=0||line.quantity>2147483647||seen.has(line.productId)||targets.has(line.toProductId)||d.fromShopId===d.toShopId&&line.productId!==line.toProductId)throw new Error("Invalid transfer lines");seen.add(line.productId);targets.add(line.toProductId);}
 return {fromShopId:d.fromShopId,toShopId:d.toShopId,fromWarehouseId:d.fromWarehouseId||null,toWarehouseId:d.toWarehouseId||null,note:d.note.trim(),lines:d.lines.map(l=>({productId:l.productId,toProductId:l.toProductId,quantity:l.quantity}))};
}
type Identity={name:string;unit:string;brand?:string;variant_label?:string;sku_code?:string;barcode?:string};
export function compatibleTransferProducts(a:Identity,b:Identity){const normal=(s:string|undefined)=>(s??"").trim().toLowerCase();return a.unit===b.unit&&normal(a.brand)===normal(b.brand)&&normal(a.variant_label)===normal(b.variant_label)&&!!(normal(a.name)===normal(b.name)||a.sku_code&&normal(a.sku_code)===normal(b.sku_code)||a.barcode&&a.barcode===b.barcode);}
export function transitionTransfer(status:string,action:TransferAction){if(action==="dispatch"&&["pending","dispatched"].includes(status))return "dispatched";if(action==="receive"&&["dispatched","completed"].includes(status))return "completed";if(action==="cancel"&&["pending","dispatched","cancelled"].includes(status))return "cancelled";throw new Error("Transfer state changed; refresh before acting");}
export type TransferSlice={productId:string;toProductId:string;batchId:string|null;qty:number;cost:number;estimated:boolean;expiry:string|null;production:string|null;name:string;unit:string};
export type TransferManifest={version:1;draft:TransferDraft;slices:TransferSlice[];warnings:string[];dispatchedAt?:string;receivedAt?:string;cancelledAt?:string;cancelReason?:string;createdBy:string;preview?:{name:string;targetName:string;unit:string;quantity:number}[];dispatchedBy?:string;receivedBy?:string;cancelledBy?:string};
export function transferManifest(value:unknown):TransferManifest{const m=value as TransferManifest;if(m?.version!==1||!Array.isArray(m.slices)||!Array.isArray(m.warnings))throw new Error("Legacy transfer requires review; no stock was posted by this tool");parseTransferDraft(m.draft);return m;}
