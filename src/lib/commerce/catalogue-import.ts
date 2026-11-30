import {validateProduct,type CatalogueProductInput} from "./catalogue";
export const IMPORT_LIMIT=100;
export const HEADERS=["name","unit","buying_price","selling_price","stock_qty","barcode","brand","sku_code","reorder_level","photo_url"];
export type ImportRow={input:CatalogueProductInput;openingQty:number;line:number};
export type ImportPreview={rows:ImportRow[];errors:string[]};
export function csvCells(text:string):string[][]{
 if(text.length>256000)throw new Error("Maximum file size is 256 KB");
 const rows:string[][]=[];let row:string[]=[],cell="",quoted=false,closed=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;}else if(c==='"'){if(cell||closed)throw new Error("Unexpected quote");quoted=true;}else if(c===','||c==='\n'||c==='\r'){row.push(cell);cell="";closed=false;if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(x=>x.trim()))rows.push(row);row=[];}}else{if(closed&&c.trim())throw new Error("Unexpected text after quote");if(!closed)cell+=c;}}
 if(quoted)throw new Error("Unclosed quote");row.push(cell);if(row.some(x=>x.trim()))rows.push(row);return rows;
}
export function parseImportCells(cells:string[][]):ImportPreview{
 const errors:string[]=[],rows:ImportRow[]=[];if(!cells.length)return {rows,errors:["Choose a file with a header and products"]};
 const header=cells[0].map(x=>x.replace(/^\uFEFF/,"").trim().toLowerCase());
 if(new Set(header).size!==header.length||header.some(x=>!HEADERS.includes(x))||!["name","unit","buying_price","selling_price"].every(x=>header.includes(x)))return {rows,errors:["Use the template headers; name, unit, buying_price and selling_price are required"]};
 if(cells.length-1>IMPORT_LIMIT)return {rows,errors:[`Maximum ${IMPORT_LIMIT} products per file. Split larger catalogues into separate files.`]};
 cells.slice(1).forEach((values,index)=>{const line=index+2;try{
  if(values.length>header.length)throw new Error("Too many columns");const r=Object.fromEntries(header.map((key,i)=>[key,(values[i]??"").trim()]));
  const integer=(key:string,fallback?:string)=>{const raw=r[key]||fallback||"";if(!/^\d+$/.test(raw))throw new Error(`${key} must be a whole number`);return Number(raw);};
  const input:CatalogueProductInput={name:r.name,unit:r.unit,buyingPrice:integer("buying_price","0"),sellingPrice:integer("selling_price"),barcode:r.barcode,brand:r.brand,skuCode:r.sku_code,reorderLevel:integer("reorder_level","5"),photoUrl:r.photo_url};
  if(input.photoUrl&&(!input.photoUrl.startsWith("https://")||input.photoUrl.length>2048))throw new Error("photo_url must be an HTTPS link; upload photos in Products");
  const result=validateProduct(input),openingQty=integer("stock_qty","0");if(!result.ok)throw new Error(result.error.replaceAll("_"," "));if(!Number.isSafeInteger(openingQty)||openingQty>2147483647)throw new Error("Invalid opening quantity");
  rows.push({input:result.value,openingQty,line});
 }catch(e){errors.push(`Row ${line}: ${e instanceof Error?e.message:"Invalid row"}`);}});
 return {rows,errors};
}
export function parseImportCsv(text:string):ImportPreview{try{return parseImportCells(csvCells(text));}catch(e){return {rows:[],errors:[e instanceof Error?e.message:"Invalid CSV"]};}}
