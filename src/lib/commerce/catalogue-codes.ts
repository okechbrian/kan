import { normaliseScan } from "../hardware/barcode";
export function catalogueCode(value:string){return normaliseScan(value).toUpperCase();}
