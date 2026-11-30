import {parseImportCells,type ImportPreview} from "./catalogue-import";
/** Read only bounded OOXML values. Never execute formulas, macros or external links. */
export async function readCatalogueFile(file:File):Promise<ImportPreview>{
 if(file.size>256000)throw new Error("Maximum file size is 256 KB");
 if(file.name.toLowerCase().endsWith(".csv")){const {parseImportCsv}=await import("./catalogue-import");return parseImportCsv(await file.text());}
 if(!file.name.toLowerCase().endsWith(".xlsx"))throw new Error("Choose .csv or .xlsx; save older Excel files as .xlsx first");
 const bytes=new Uint8Array(await file.arrayBuffer()),view=new DataView(bytes.buffer),decoder=new TextDecoder();
 let end=-1;for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
 if(end<0)throw new Error("Invalid XLSX archive");const entries=view.getUint16(end+10,true);if(entries>100||view.getUint16(end+4,true)||view.getUint16(end+6,true))throw new Error("Unsupported XLSX archive");
 const files=new Map<string,{offset:number;compressed:number;size:number;method:number}>();let at=view.getUint32(end+16,true),total=0;
 for(let i=0;i<entries;i++){
  if(view.getUint32(at,true)!==0x02014b50)throw new Error("Invalid XLSX directory");const flags=view.getUint16(at+8,true),method=view.getUint16(at+10,true),compressed=view.getUint32(at+20,true),size=view.getUint32(at+24,true),length=view.getUint16(at+28,true),name=decoder.decode(bytes.slice(at+46,at+46+length));
  if(flags&1||![0,8].includes(method)||files.has(name)||size>2000000||name.includes(".."))throw new Error("Unsupported XLSX entry");total+=size;if(total>5000000)throw new Error("Expanded workbook exceeds 5 MB");
  files.set(name,{offset:view.getUint32(at+42,true),compressed,size,method});at+=46+length+view.getUint16(at+30,true)+view.getUint16(at+32,true);
 }
 if(Array.from(files.keys()).some(name=>/vbaProject|externalLinks/i.test(name)))throw new Error("Macros and external links are not allowed");
 async function xml(name:string){const entry=files.get(name);if(!entry)throw new Error(`Missing workbook entry: ${name}`);const offset=entry.offset;if(view.getUint32(offset,true)!==0x04034b50)throw new Error("Invalid ZIP entry");const start=offset+30+view.getUint16(offset+26,true)+view.getUint16(offset+28,true);if(start+entry.compressed>bytes.length)throw new Error("Truncated workbook");
  const blob=new Blob([bytes.slice(start,start+entry.compressed)]);let result:Uint8Array;
  if(entry.method===0)result=new Uint8Array(await blob.arrayBuffer());else{
   const stream=blob.stream().pipeThrough(new DecompressionStream("deflate-raw" as CompressionFormat)),reader=stream.getReader(),parts:Uint8Array[]=[];let count=0;
   try{while(true){const next=await reader.read();if(next.done)break;count+=next.value.length;if(count>entry.size||count>2000000)throw new Error("Expanded worksheet too large");parts.push(next.value);}}finally{await reader.cancel();}
   result=new Uint8Array(count);let offset=0;parts.forEach(part=>{result.set(part,offset);offset+=part.length;});
  }
  if(result.length!==entry.size)throw new Error("Invalid worksheet length");const text=decoder.decode(result);if(/<!DOCTYPE|<!ENTITY/i.test(text))throw new Error("XML entities are not supported");const doc=new DOMParser().parseFromString(text,"application/xml");if(doc.getElementsByTagNameNS("*","parsererror").length)throw new Error("Invalid worksheet XML");return doc;
 }
 const book=await xml("xl/workbook.xml"),sheets=Array.from(book.getElementsByTagNameNS("*","sheet"));if(sheets.length!==1)throw new Error("Use exactly one worksheet for product import");
 const relation=sheets[0].getAttribute("r:id"),rels=await xml("xl/_rels/workbook.xml.rels"),target=Array.from(rels.getElementsByTagNameNS("*","Relationship")).find(row=>row.getAttribute("Id")===relation)?.getAttribute("Target");
 if(Array.from(rels.getElementsByTagNameNS("*","Relationship")).some(row=>row.getAttribute("TargetMode")==="External"))throw new Error("External workbook links are not allowed");
 if(!target||target.includes("..")||target.includes(":"))throw new Error("Unsupported worksheet reference");const sheet=await xml(target.startsWith("/")?target.slice(1):"xl/"+target);
 const shared=files.has("xl/sharedStrings.xml")?Array.from((await xml("xl/sharedStrings.xml")).getElementsByTagNameNS("*","si")).map(si=>Array.from(si.getElementsByTagNameNS("*","t")).map(t=>t.textContent??"").join("")):[];
 if(sheet.getElementsByTagNameNS("*","f").length||sheet.getElementsByTagNameNS("*","mergeCell").length)throw new Error("Use plain values without formulas or merged cells");
 const rows=Array.from(sheet.getElementsByTagNameNS("*","row"));if(rows.length>101)throw new Error("Maximum 100 products per worksheet");const cells:string[][]=[];
 for(const row of rows){const values:string[]=[];for(const cell of Array.from(row.getElementsByTagNameNS("*","c"))){const ref=cell.getAttribute("r")?.match(/^([A-Z]+)\d+$/)?.[1];if(!ref)throw new Error("Invalid cell reference");let col=0;for(const char of ref)col=col*26+char.charCodeAt(0)-64;col--;if(col>9)throw new Error("Use only the template columns");const type=cell.getAttribute("t"),value=cell.getElementsByTagNameNS("*","v")[0]?.textContent??"";
  if(type==="e"||type==="b")throw new Error("Invalid cell type");if(values[col]!==undefined)throw new Error("Duplicate worksheet cell");if(type==="s"&&(!/^\d+$/.test(value)||Number(value)>=shared.length))throw new Error("Invalid shared string reference");values[col]=type==="s"?shared[Number(value)]??"":type==="inlineStr"?Array.from(cell.getElementsByTagNameNS("*","t")).map(t=>t.textContent??"").join(""):value;
  // Numeric barcode/SKU cells cannot promise that Excel preserved leading zeros.
  if(cells.length&&["barcode","sku_code"].includes((cells[0]?.[col]??"").trim().toLowerCase())&&value&&type!=="s"&&type!=="inlineStr"&&type!=="str")throw new Error("Format barcode and SKU columns as Text before entering codes");
 }if(values.some(x=>x?.trim()))cells.push(values);}
 return parseImportCells(cells);
}
