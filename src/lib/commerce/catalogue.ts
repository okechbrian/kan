import { isValidUgxAmount } from "../money";
export const UNITS = ["pc", "kg", "g", "l", "ml", "m", "packet", "dozen", "sachet"] as const;
export type Unit = (typeof UNITS)[number];
export const MAX_PHOTO_LENGTH = 90000;
export type CatalogueProductInput = { name:string; unit:string; sellingPrice:number; buyingPrice:number; barcode?:string; reorderLevel?:number; brand?:string; expiryTracked?:boolean; skuCode?:string; photoUrl?:string; fastMover?:boolean };
export type CatalogueValidation = {ok:true;value:Required<CatalogueProductInput>} | {ok:false;error:string};
export function normaliseBarcode(input:string|undefined) {
 const barcode=(input??"").replace(/[\s-]/g,"");
 if(barcode&&!/^\d{8,14}$/.test(barcode))throw new Error("invalid_barcode");
 return barcode;
}
export function isPrivateProductPhoto(value:string){return /^\/api\/catalogue\/photos\/[^/?#]+\?v=[a-f0-9]{64}$/.test(value);}
export function validProductPhoto(value:unknown):value is string {
 if(typeof value!=="string"||value.length>MAX_PHOTO_LENGTH)return false;
 if(!value)return true;
 if(isPrivateProductPhoto(value))return true;
 if(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value))return true;
 if(value.length>2048)return false;
 try{const url=new URL(value);return url.protocol==="https:"&&!url.username&&!url.password;}catch{return false;}
}
export function validateProduct(input:CatalogueProductInput):CatalogueValidation {
 if(typeof input?.name!=="string"||!input.name.trim()||input.name.trim().length>120)return {ok:false,error:"invalid_name"};
 if(!(UNITS as readonly string[]).includes(input.unit))return {ok:false,error:"invalid_unit"};
 if(!isValidUgxAmount(input.sellingPrice)||input.sellingPrice<1||input.sellingPrice>2147483647)return {ok:false,error:"invalid_selling_price"};
 if(!isValidUgxAmount(input.buyingPrice)||input.buyingPrice>2147483647)return {ok:false,error:"invalid_buying_price"};
 if(input.reorderLevel!==undefined&&(!Number.isSafeInteger(input.reorderLevel)||input.reorderLevel<0||input.reorderLevel>2147483647))return {ok:false,error:"invalid_reorder_level"};
 if(input.brand!==undefined&&(typeof input.brand!=="string"||input.brand.trim().length>80))return {ok:false,error:"invalid_brand"};
 if(input.skuCode!==undefined&&(typeof input.skuCode!=="string"||(input.skuCode.trim()&&!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/.test(input.skuCode.trim()))))return {ok:false,error:"invalid_sku"};
 if(!validProductPhoto(input.photoUrl??""))return {ok:false,error:"invalid_photo"};
 if((input.fastMover!==undefined&&typeof input.fastMover!=="boolean")||(input.expiryTracked!==undefined&&typeof input.expiryTracked!=="boolean"))return {ok:false,error:"invalid_flag"};
 let barcode:string;try{barcode=normaliseBarcode(input.barcode);}catch{return {ok:false,error:"invalid_barcode"};}
 return {ok:true,value:{name:input.name.trim(),unit:input.unit,sellingPrice:input.sellingPrice,buyingPrice:input.buyingPrice,barcode,reorderLevel:input.reorderLevel??5,brand:(input.brand??"").trim(),expiryTracked:input.expiryTracked??false,skuCode:(input.skuCode??"").trim().toUpperCase(),photoUrl:input.photoUrl??"",fastMover:input.fastMover??true}};
}
export function isLowStock(quantity:number,reorderLevel:number){return quantity<=reorderLevel;}
