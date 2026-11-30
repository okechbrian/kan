import {beforeEach,afterEach,it,expect,vi} from "vitest";
import {db} from "../src/lib/db";
import {seedDemoData} from "../src/lib/seed";
import {parseImportCsv} from "../src/lib/commerce/catalogue-import";
import {importCatalogue} from "../src/lib/commerce/catalogue-import-service";
import {copyLocalCatalogue} from "../src/lib/commerce/branch-copy-service";
import {saveCatalogueProduct} from "../src/lib/commerce/catalogue-service";
let shop:string;
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
beforeEach(async()=>{const storage=new Map<string,string>();vi.stubGlobal("localStorage",{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)});vi.stubGlobal("window",{dispatchEvent:vi.fn()});for(const table of db.tables)await table.clear();await seedDemoData();shop=(await db.shops.toArray())[0].id;localStorage.setItem("duuka_shop_id",shop);localStorage.setItem("duuka_user_id",(await db.users.toArray())[0].id);await db.outbox.clear();});
const header="name,unit,buying_price,selling_price,stock_qty,barcode,brand,sku_code";
it("reads quoted CSV and preserves codes, rejects fractions, exponent notation and unknown units",()=>{
 const parsed=parseImportCsv(header+'\n"Soap, large",pc,1000,2000,4,00590123456789,"Brand ""A""",SOAP-A');expect(parsed.errors).toEqual([]);expect(parsed.rows[0].input.name).toBe("Soap, large");expect(parsed.rows[0].input.barcode).toBe("00590123456789");
 for(const row of ['Bad,pc,1,1.2,2,,,','Bad,pc,1,1e3,2,,,','Bad,bag,1,2,2,,,'])expect(parseImportCsv(header+'\n'+row).errors.length).toBe(1);
});
it("rejects the whole invalid file without stock writes; duplicate retries do not add stock",async()=>{
 const bad=parseImportCsv(header+'\nImport soap,pc,1000,2000,4,,,SOAP\nBad,pc,1,1.2,4,,,BAD');await expect(importCatalogue(shop,bad)).rejects.toThrow();expect(await db.products.where('name').equals('Import soap').count()).toBe(0);
 const good=parseImportCsv(header+'\nImport soap,pc,1000,2000,4,,,SOAP');expect(await importCatalogue(shop,good)).toEqual({imported:1,skipped:0});expect(await importCatalogue(shop,good)).toEqual({imported:0,skipped:1});const product=await db.products.where('name').equals('Import soap').first();expect(product?.stock_qty).toBe(4);expect(await db.stock_movements.where('product_id').equals(product!.id).count()).toBe(1);
});
it("rolls back a multi-product file and outbox on storage failure",async()=>{
 const write=vi.spyOn(db.stock_movements,'add').mockRejectedValueOnce(new Error('disk_full'));await expect(importCatalogue(shop,parseImportCsv(header+'\nA,pc,1,2,4,,,A\nB,pc,1,2,4,,,B'))).rejects.toThrow('disk_full');write.mockRestore();expect(await db.products.where('name').equals('A').count()).toBe(0);expect(await db.outbox.count()).toBe(0);
});

it("copies variants with remapped parents and zero stock; replay never duplicates books",async()=>{
 const source='source';await db.shops.add({...await db.shops.get(shop),id:source,name:'Source'} as never);
 localStorage.setItem('duuka_shop_id',source);const base=await saveCatalogueProduct({shopId:source,input:{name:'Copy shirt',unit:'pc',buyingPrice:100,sellingPrice:200,skuCode:'COPY-BASE'},openingQty:7});const child=await saveCatalogueProduct({shopId:source,input:{name:'Copy shirt Blue',unit:'pc',buyingPrice:110,sellingPrice:220,skuCode:'COPY-BLUE'},openingQty:3,variantOf:base,variantLabel:'Blue'});localStorage.setItem('duuka_shop_id',shop);await db.outbox.clear();const movements=await db.stock_movements.where('shop_id').equals(shop).count();
 expect(await copyLocalCatalogue(source,shop,[child,base])).toEqual({copied:2,skipped:0});expect(await copyLocalCatalogue(source,shop,[base,child])).toEqual({copied:0,skipped:2});const target=(await db.products.where('shop_id').equals(shop).toArray()).filter(p=>p.name.startsWith('Copy shirt'));expect(target.every(p=>p.stock_qty===0)).toBe(true);expect(target.find(p=>p.variant_label==='Blue')?.variant_of_id).toBe(target.find(p=>!p.variant_of_id)?.id);expect((await db.products.get(base))?.stock_qty).toBe(7);expect(await db.stock_movements.where('shop_id').equals(shop).count()).toBe(movements);expect(await db.outbox.count()).toBe(2);
});
it("denies foreign branch copy and attendant import without changing books",async()=>{
 const owner=(await db.users.toArray())[0];await db.users.add({...owner,id:'attendant',role:'attendant',shop_id:shop});localStorage.setItem('duuka_user_id','attendant');await expect(importCatalogue(shop,parseImportCsv(header+'\nOwner only,pc,1,2,4,,,O'))).rejects.toThrow('owner PIN');localStorage.setItem('duuka_user_id',owner.id);await db.shops.add({...await db.shops.get(shop),id:'foreign',business_id:'foreign-business'} as never);await expect(copyLocalCatalogue('foreign',shop,['missing'])).rejects.toThrow('Branch access denied');expect(await db.products.where('name').equals('Owner only').count()).toBe(0);
});

it("refuses oversized files/row sets and malformed quoted CSV",()=>{
 expect(parseImportCsv('x'.repeat(256001)).errors.length).toBe(1);expect(parseImportCsv(header+'\n'+Array.from({length:101},(_,i)=>`Item ${i},pc,1,2,1,,,P${i}`).join('\n')).errors.length).toBe(1);expect(parseImportCsv(header+'\n"Unclosed,pc,1,2,1,,,A').errors.length).toBe(1);
});

it("uses stable automatic import codes across tills and branch copies",async()=>{
 const text=header+'\nStable soap,pc,1000,2000,4,,,';await importCatalogue(shop,parseImportCsv(text));const first=await db.products.where('name').equals('Stable soap').first();const source='second-branch';await db.shops.add({...await db.shops.get(shop),id:source} as never);localStorage.setItem('duuka_shop_id',source);await importCatalogue(source,parseImportCsv(header+'\n stable SOAP ,pc,1000,2000,4,,,'));const second=await db.products.where('shop_id').equals(source).first();expect(first?.sku_code).toBe(second?.sku_code);expect(first?.sku_code).toMatch(/^IMP-/);expect(second?.stock_qty).toBe(4);
});
