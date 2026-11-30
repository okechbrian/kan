"""Bulk CSV/XLSX import, duplicate-safe opening stock and branch catalogue copy."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 11 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_IMPORT_FIXTURE')!='1':raise SystemExit('Explicit catalogue fixture opt-in required')
f=json.loads(Path(args.fixture).read_text()) if live else {'run':str(uuid.uuid4()),'ownerPin':'5678','managerPin':'678901','attendantPin':'789012'}
def go(page,path):page.goto(base+path,wait_until='networkidle',timeout=60000)
def books(page):return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of d.objectStoreNames)out[name]=await new Promise(resolve=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)});d.close();return out;}""")
def unlock(page,kind='owner'):
 go(page,'/pin');expect(page.get_by_role('button',name='5',exact=True)).to_be_visible()
 if page.get_by_label('Till user',exact=True).count():page.get_by_label('Till user',exact=True).select_option(f[kind])
 for digit in f[kind+'Pin']:page.get_by_role('button',name=digit,exact=True).click()
 page.wait_for_url(re.compile(r'.*/(sell|shift/open)$'))
def wait_product(page,name,key,value):
 end=time.monotonic()+60
 while time.monotonic()<end:
  if any(row['name']==name and row.get(key)==value for row in books(page)['products']):return
  page.wait_for_timeout(150)
 raise AssertionError(f'Product state did not commit: {name}, {key}')

def save(page,name,key='active',value=True):page.get_by_role('button',name='Save product',exact=True).click();wait_product(page,name,key,value);expect(page.get_by_role('heading',name=name,exact=True)).to_be_visible()
def connect(page):
 go(page,'/app/business/pair?shop='+f['shop']);expect(page.get_by_label('Owner PIN',exact=True)).to_be_visible()
 for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill(f['ownerPin'])
 page.get_by_role('button',name='Connect till',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)
def more(page):
 if page.url.endswith('/shift/open'):page.get_by_role('link',name='More tools',exact=True).click()
 else:page.get_by_role('link',name='More',exact=True).click()
def drain(page,kind='owner'):
 unlock(page,kind);end=time.monotonic()+120
 while time.monotonic()<end:
  if all(row['synced_at'] is not None for row in books(page)['outbox']):
   cursor=page.evaluate("localStorage.getItem('duuka_sync_cursor')");page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");page.wait_for_function("previous=>localStorage.getItem('duuka_sync_cursor')!==previous",arg=cursor,timeout=60000);return
  page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");page.wait_for_timeout(1500)
 raise AssertionError('Catalogue work did not receive committed acknowledgements')
import io,zipfile
workbook=io.BytesIO()
with zipfile.ZipFile(workbook,'w',zipfile.ZIP_DEFLATED) as z:
 z.writestr('[Content_Types].xml','<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>')
 z.writestr('_rels/.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
 z.writestr('xl/workbook.xml','<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Products" sheetId="1" r:id="rId1"/></sheets></workbook>')
 z.writestr('xl/_rels/workbook.xml.rels','<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>')
 headers=['name','unit','buying_price','selling_price','stock_qty','barcode','brand','sku_code']
 rows=[headers,['Excel soap','pc','1000','2500','4','00590123456780','Excel brand','EXCEL-SOAP']]
 xml='<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'
 for number,row in enumerate(rows,1):
  xml+='<row>'
  for i,value in enumerate(row):
   ref=f'{chr(65+i)}{number}'
   if number==1:xml+=f'<c r="{ref}" t="s"><v>{i}</v></c>'
   elif i in [2,3,4]:xml+=f'<c r="{ref}"><v>{value}</v></c>'
   else:xml+=f'<c r="{ref}" t="inlineStr"><is><t>{value}</t></is></c>'
  xml+='</row>'
 xml+='</sheetData></worksheet>';z.writestr('xl/worksheets/sheet1.xml',xml);z.writestr('xl/sharedStrings.xml','<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'+''.join('<si><t>'+value+'</t></si>' for value in headers)+'</sst>')
invalid_workbook=io.BytesIO()
with zipfile.ZipFile(io.BytesIO(workbook.getvalue())) as original,zipfile.ZipFile(invalid_workbook,'w',zipfile.ZIP_DEFLATED) as invalid:
 for name in original.namelist():
  content=original.read(name)
  if name.endswith('sheet1.xml'):content=content.replace(b'<sheetData>',b'<sheetData><row><c r="A1"><f>1+1</f><v>2</v></c></row>')
  invalid.writestr(name,content)
header='name,unit,buying_price,selling_price,stock_qty,barcode,brand,sku_code'
def run():
 expect.set_options(timeout=60000 if live else 10000)
 with sync_playwright() as p:
  options={'headless':True}
  if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
  else:options['channel']='chrome'
  browser=p.chromium.launch(**options)
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(60000 if live else 30000);errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    if live:
     context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);connect(page)
    else:
     context.route('**/api/pair/create',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"test cloud unavailable"}'))
     go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Import owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Import destination');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click();data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id']
    unlock(page)
    if not live:
     page.evaluate("""async()=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const shop=await new Promise(resolve=>{const r=d.transaction('shops').objectStore('shops').getAll();r.onsuccess=()=>resolve(r.result[0])});await new Promise((resolve,reject)=>{const t=d.transaction(['shops','products'],'readwrite');t.objectStore('shops').add({...shop,id:'import-source',name:'Import source'});for(const p of [{id:'branch-base',name:'Branch shirt',sku_code:'BRANCH-BASE',stock_qty:7,variant_of_id:null,variant_label:''},{id:'branch-blue',name:'Branch shirt Blue',sku_code:'BRANCH-BLUE',stock_qty:3,variant_of_id:'branch-base',variant_label:'Blue'}])t.objectStore('products').add({...p,shop_id:'import-source',unit:'pc',buying_price:10000,selling_price:15000,active:true,is_fast_mover:true,photo_url:'',server_updated_at:new Date().toISOString()});t.oncomplete=resolve;t.onerror=()=>reject(t.error)});d.close()}""")
    if not live:
     page.evaluate('async()=>{await navigator.serviceWorker.ready}');go(page,'/app/products/copy-branch');go(page,'/app/products/bulk-csv');context.set_offline(True)
    go(page,'/app/products/bulk-csv');expect(page.get_by_role('heading',name='Bulk product import',exact=True)).to_be_visible()
    area=page.get_by_label('CSV product rows',exact=True);area.fill(header+'\n"Import sugar, large",kg,4000,5000,6,00590123456789,Brand,\nBad,pc,1,1.2,2,,,BAD');expect(page.get_by_role('button',name='Import reviewed products',exact=True)).to_be_disabled();assert not any(row['name']=='Import sugar, large' for row in books(page)['products'])
    area.fill(header+'\n"Import sugar, large",kg,4000,5000,6,00590123456789,Brand,');page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step11-import-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step11-import-{width}.png'),full_page=True);page.get_by_role('button',name='Import reviewed products',exact=True).click();wait_product(page,'Import sugar, large','stock_qty',6);assert next(row for row in books(page)['products'] if row['name']=='Import sugar, large')['sku_code'].startswith('IMP-');expect(page.get_by_text(re.compile('Imported 1 products; skipped 0 duplicates'))).to_be_visible();expect(page.get_by_role('button',name='Import reviewed products',exact=True)).to_be_disabled()
    page.get_by_label('Choose CSV or Excel file',exact=True).set_input_files({'name':'formulas.xlsx','mimeType':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','buffer':invalid_workbook.getvalue()});expect(page.get_by_text('Use plain values without formulas or merged cells',exact=True)).to_be_visible();expect(page.get_by_role('button',name='Import reviewed products',exact=True)).to_be_disabled()
    page.get_by_label('Choose CSV or Excel file',exact=True).set_input_files({'name':'products.xlsx','mimeType':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','buffer':workbook.getvalue()});expect(page.get_by_text(re.compile('Row 2: Excel soap'))).to_be_visible();page.get_by_role('button',name='Import reviewed products',exact=True).click();wait_product(page,'Excel soap','stock_qty',4)
    if live:drain(page)
    go(page,'/app/products/copy-branch');page.get_by_label('Copy from',exact=True).select_option(f['source'] if live else 'import-source');expect(page.get_by_label('Branch shirt',exact=True)).to_be_visible();page.get_by_label('Branch shirt',exact=True).check();page.get_by_label('Branch shirt Blue · Blue',exact=True).check();page.get_by_role('button',name='Preview branch copy',exact=True).click();expect(page.get_by_text('2 new products · 0 duplicates skipped · opening stock 0',exact=True)).to_be_visible();
    if live:page.get_by_label('Owner PIN',exact=True).fill(f['ownerPin'])
    page.get_by_role('button',name='Confirm branch copy',exact=True).click();expect(page.get_by_text(re.compile('Copied 2 products; skipped 0 duplicates'))).to_be_visible();wait_product(page,'Branch shirt','stock_qty',0)
    data=books(page);products=[row for row in data['products'] if row['shop_id']==f['shop']];baseProduct=next(row for row in products if row['name']=='Branch shirt');child=next(row for row in products if row['name']=='Branch shirt Blue');assert child['variant_of_id']==baseProduct['id'] and child['stock_qty']==0;assert not any(row['product_id'] in [baseProduct['id'],child['id']] for row in data['stock_movements']);assert next(row for row in products if row['name']=='Excel soap')['barcode']=='00590123456780'
    page.get_by_role('button',name='Preview branch copy',exact=True).click();expect(page.get_by_text('0 new products · 2 duplicates skipped · opening stock 0',exact=True)).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step11-copy-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step11-copy-{width}.png'),full_page=True);page.get_by_role('button',name='Confirm branch copy',exact=True).scroll_into_view_if_needed();page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step11-copy-scrolled-{width}.png'))
    if live:
     replica=browser.new_context(viewport={'width':390,'height':844});replica.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);other=replica.new_page();connect(other);assert next(row for row in books(other)['products'] if row['name']=='Import sugar, large')['stock_qty']==6;assert next(row for row in books(other)['products'] if row['name']=='Branch shirt Blue')['stock_qty']==0;replica.close()
    if not live:
     page.evaluate("""async()=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const user=await new Promise(resolve=>{const r=d.transaction('users').objectStore('users').getAll();r.onsuccess=()=>resolve(r.result.find(u=>u.role==='owner'))});await new Promise(resolve=>{const t=d.transaction('users','readwrite');t.objectStore('users').add({...user,id:'import-attendant',role:'attendant',shop_id:localStorage.getItem('duuka_shop_id')});t.oncomplete=resolve});d.close();localStorage.setItem('duuka_user_id','import-attendant')}""")
     for route in ['/app/products/bulk-csv','/app/products/copy-branch']:
      go(page,route);expect(page.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible()
    assert not errors,errors
    context.close();print(json.dumps({'importWidthPassed':width,'transport':'real HTTP' if live else 'local IndexedDB'}),flush=True)
   print(json.dumps({'catalogue_import':'passed','csv_xlsx':True,'whole_file_validation':True,'duplicate_stock_safe':True,'zero_stock_variant_copy':True,'cloud_roundtrip':live,'seven_shop_days':'pending'}))
  finally:browser.close()

try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
