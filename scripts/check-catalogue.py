"""Catalogue create/edit/variants/image/archive, code sale, permissions and recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 10 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_CATALOGUE_FIXTURE')!='1':raise SystemExit('Explicit catalogue fixture opt-in required')
f=json.loads(Path(args.fixture).read_text()) if live else {'run':str(uuid.uuid4()),'ownerPin':'5678','managerPin':'678901','attendantPin':'789012'}
def chunk(kind,data):return struct.pack('!I',len(data))+kind+data+struct.pack('!I',zlib.crc32(kind+data)&0xffffffff)
png=b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('!2I5B',8,8,8,2,0,0,0))+chunk(b'IDAT',zlib.compress((b'\0'+b'\x16\x92\x89'*8)*8))+chunk(b'IEND',b'')
def go(page,path):page.goto(base+path,wait_until='networkidle',timeout=60000)
def books(page):return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of d.objectStoreNames)out[name]=await new Promise(resolve=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)});d.close();return out;}""")
def unlock(page,kind='owner'):
 go(page,'/pin');expect(page.get_by_role('button',name='5',exact=True)).to_be_visible()
 if page.get_by_label('Till user',exact=True).count():page.get_by_label('Till user',exact=True).select_option(f[kind])
 for digit in f[kind+'Pin']:page.get_by_role('button',name=digit,exact=True).click()
 page.wait_for_url(re.compile(r'.*/(sell|shift/open)$'))
def wait_product(page,name,key,value):
 page.wait_for_function("""async args=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const rows=await new Promise(resolve=>{const r=d.transaction('products').objectStore('products').getAll();r.onsuccess=()=>resolve(r.result)});d.close();return rows.some(row=>row.name===args.name&&row[args.key]===args.value)}""",arg={'name':name,'key':key,'value':value})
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
def verify(page,parent,child,photo):
 data=books(page);a=next(p for p in data['products'] if p['id']==parent);b=next(p for p in data['products'] if p['id']==child)
 assert a['stock_qty']==1 and b['stock_qty']==2 and a['selling_price']==17000 and b['selling_price']==18000
 assert (a.get('photo_cache') or a['photo_url'])==photo and b['photo_url']=='' and a['barcode']=='00590123456789' and b['variant_of_id']==parent and b['variant_label']=='Blue / M' and b['active']
 assert len(data['sales'])==1 and data['sales'][0]['total']==33000
 assert sorted(row['unit_price'] for row in data['sale_lines'])==[15000,18000]
 assert len(data['shifts'])==1 and data['shifts'][0]['expected_cash']==83000 and data['shifts'][0]['variance']==0 and data['shifts'][0]['status']=='closed'
 return data
with sync_playwright() as p:
 options={'headless':True}
 if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
 else:options['channel']='chrome'
 browser=p.chromium.launch(**options);backup_path=Path(tempfile.gettempdir())/f"kan-step10-backup-{f['run']}.json";success=False
 try:
  for width in ([360] if live else [360,390,1440]):
   context=browser.new_context(viewport={'width':width,'height':844 if width==390 else 900});page=context.new_page();page.set_default_timeout(30000);errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
   if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);connect(page)
   else:
    context.route('**/api/pair/create',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"test cloud unavailable"}'))
    go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Catalogue owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Catalogue fixture');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click();expect(page.get_by_role('button',name='5',exact=True)).to_be_visible();data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id']
   context.route('**/api/sync*',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"isolated offline catalogue"}'))
   unlock(page);page.get_by_placeholder('0',exact=True).fill('50000');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell')
   if not live:
    go(page,'/settings/users')
    for kind in ['manager','attendant']:
     page.get_by_role('button',name='Add PIN user',exact=True).click();page.get_by_label('Name',exact=True).fill('Catalogue '+kind);page.get_by_role('combobox').select_option(kind);page.get_by_label('PIN',exact=True).fill(f[kind+'Pin']);page.get_by_role('button',name='Save PIN user',exact=True).click();expect(page.get_by_role('heading',name='Catalogue '+kind,exact=True)).to_be_visible();f[kind]=next(u['id'] for u in books(page)['users'] if u['name']=='Catalogue '+kind)
   page.evaluate('async()=>{await navigator.serviceWorker.ready}')
   for path in ['/app/products','/stock/new','/stock','/sell','/more','/shift/close','/pin']:go(page,path)
   unlock(page);go(page,'/app/products');expect(page.get_by_role('heading',name='Products',exact=True)).to_be_visible();context.set_offline(True)
   go(page,'/stock/new');page.get_by_label('Name *',exact=True).fill('Catalogue Metre');page.get_by_role('button',name='m',exact=True).click();page.get_by_label('Selling price (UGX) *',exact=True).fill('1.2');page.get_by_role('button',name='Add product',exact=True).click();expect(page.get_by_text('Prices and opening stock must be whole numbers',exact=True)).to_be_visible();assert not any(row['name']=='Catalogue Metre' for row in books(page)['products'])
   page.get_by_label('Selling price (UGX) *',exact=True).fill('3500');page.get_by_label('Buying price (UGX)',exact=True).fill('2000');page.get_by_label('Opening stock',exact=True).fill('4');page.get_by_role('button',name='Add product',exact=True).click();page.wait_for_url('**/stock');metre=next(row for row in books(page)['products'] if row['name']=='Catalogue Metre');assert metre['unit']=='m' and metre['stock_qty']==4 and metre['sku_code'];go(page,'/app/products')
   for label,value in [('Product name','Catalogue Shirt'),('Brand','Woven'),('Buy (UGX)','10000'),('Sell (UGX)','15000'),('Opening qty','2'),('SKU / QR code (optional)','CAT:SHIRT'),('Barcode (optional)','00590123456789'),('Reorder level','1')]:page.get_by_label(label,exact=True).fill(value)
   page.get_by_label('Upload product image',exact=True).set_input_files({'name':'shirt.png','mimeType':'image/png','buffer':png});expect(page.get_by_alt_text('Product image preview',exact=True)).to_be_visible()
   page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step10-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step10-editor-{width}.png'),full_page=True);save(page,'Catalogue Shirt')
   parent=next(row['id'] for row in books(page)['products'] if row['name']=='Catalogue Shirt');photo=next(row['photo_url'] for row in books(page)['products'] if row['id']==parent);assert photo.startswith('data:image/jpeg;base64,') and len(photo)<=90000
   page.get_by_role('button',name='Add variant of Catalogue Shirt',exact=True).click();expect(page.get_by_label('Barcode (optional)',exact=True)).to_have_value('')
   for label,value in [('Product name','Catalogue Shirt Blue'),('Variant label','Blue / M'),('Buy (UGX)','11000'),('Sell (UGX)','18000'),('Opening qty','3'),('SKU / QR code (optional)','CAT:BLUE'),('Barcode (optional)','00590123456790')]:page.get_by_label(label,exact=True).fill(value)
   save(page,'Catalogue Shirt Blue');child=next(row['id'] for row in books(page)['products'] if row['name']=='Catalogue Shirt Blue')
   go(page,'/sell');search=page.get_by_placeholder('Find item or scan barcode',exact=True);search.fill('00590123456789');search.press('Enter');expect(page.get_by_role('button',name='Charge UGX 15,000',exact=True)).to_be_visible();search.fill('cat:blue');search.press('Enter');page.get_by_role('button',name='Charge UGX 33,000',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click();expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
   go(page,'/app/products');page.get_by_role('button',name='Edit Catalogue Shirt',exact=True).click();page.get_by_label('Sell (UGX)',exact=True).fill('17000');page.get_by_label('Brand',exact=True).fill('Updated');save(page,'Catalogue Shirt','selling_price',17000)
   page.get_by_role('button',name='Edit Catalogue Shirt',exact=True).click();page.get_by_label('Unit',exact=True).select_option('kg');page.get_by_role('button',name='Save product',exact=True).click();expect(page.locator('p[role="alert"]')).to_contain_text('unit');page.get_by_role('button',name='Cancel edit',exact=True).click()
   page.get_by_role('button',name='Archive Catalogue Shirt Blue',exact=True).click();page.get_by_role('button',name='Archive product',exact=True).click();wait_product(page,'Catalogue Shirt Blue','active',False)
   go(page,'/sell');search=page.get_by_placeholder('Find item or scan barcode',exact=True);search.fill('CAT:BLUE');search.press('Enter');expect(page.get_by_text('No active product matches this code',exact=True)).to_be_visible();expect(page.get_by_role('button',name=re.compile('Charge UGX'))).to_have_count(0)
   go(page,'/app/products');page.get_by_label('Show products',exact=True).select_option('archived');page.get_by_role('button',name='Restore Catalogue Shirt Blue',exact=True).click();wait_product(page,'Catalogue Shirt Blue','active',True);page.get_by_label('Show products',exact=True).select_option('active');page.get_by_role('button',name='Edit Catalogue Shirt Blue',exact=True).click();page.get_by_role('button',name='Remove image',exact=True).click();save(page,'Catalogue Shirt Blue','photo_url','')
   page.get_by_role('heading',name='Catalogue Shirt',exact=True).scroll_into_view_if_needed();page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step10-scrolled-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step10-products-{width}.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   go(page,'/sell');search=page.get_by_placeholder('Find item or scan barcode',exact=True);search.fill('CAT:SHIRT');search.press('Enter');expect(page.get_by_role('button',name='Charge UGX 17,000',exact=True)).to_be_visible()
   go(page,'/shift/close');page.locator('input[inputmode="numeric"]').fill('83000');page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();verify(page,parent,child,photo)
   if live:
    unlock(page);more(page)
    with page.expect_download() as before_upload:page.get_by_role('button',name='Download backup',exact=True).click()
    before_upload.value.save_as(backup_path)
    context.set_offline(False);context.unroute('**/api/sync*');drain(page)
    uploaded=next(row for row in books(page)['products'] if row['id']==parent)
    assert uploaded['photo_url'].startswith('/api/catalogue/photos/')
    photo_proof=page.evaluate("""async args=>{const token=localStorage.getItem('duuka_device_token');const headers={Authorization:'Bearer '+token};const unauth=await fetch(args.reference);const image=await fetch(args.reference,{headers});const body=await image.json();const snapshot=await(await fetch('/api/sync',{headers})).json();const id=crypto.randomUUID();const clone=await fetch('/api/sync',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({actor:{id:args.owner,pin:args.pin},mutations:[{id:crypto.randomUUID(),table:'products',row_id:id,op:'insert',payload:{id,shop_id:args.shop,name:'Catalogue image reference clone',unit:'pc',selling_price:19000,buying_price:11000,sku_code:'CAT:CLONE',barcode:'',variant_of_id:args.parent,variant_label:'Clone',photo_url:args.reference,active:true}}]})});return {unauthorized:unauth.status,image:image.status,imageMatches:body.image===args.photo,noRawPhotos:snapshot.rows.products.every(p=>!Object.hasOwn(p,'photo_data')),snapshotContainsImage:JSON.stringify(snapshot).includes(args.photo),clone:clone.status}}""",{'reference':uploaded['photo_url'],'photo':photo,'owner':f['owner'],'pin':f['ownerPin'],'shop':f['shop'],'parent':parent})
    assert photo_proof=={'unauthorized':401,'image':200,'imageMatches':True,'noRawPhotos':True,'snapshotContainsImage':False,'clone':200},photo_proof
   unlock(page,'attendant');go(page,'/app/products');expect(page.get_by_text('Owner access required',exact=True)).to_be_visible();expect(page.get_by_role('button',name='Save product',exact=True)).to_have_count(0)
   unlock(page,'manager');go(page,'/app/products');page.get_by_role('button',name='Edit Catalogue Shirt',exact=True).click();page.get_by_label('Brand',exact=True).fill('Managed');save(page,'Catalogue Shirt','brand','Managed')
   if live:
    drain(page,'manager')
    product=next(row for row in books(page)['products'] if row['id']==parent)
    probe=page.evaluate("""async args=>{const send=async(actor,payload,id)=>{const r=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('duuka_device_token')},body:JSON.stringify({actor,mutations:[{id:crypto.randomUUID(),table:'products',row_id:id,op:'update',payload}]})});const data=await r.json();return {status:r.status,ack:Object.hasOwn(data,'acknowledged')}};return {attendant:await send({id:args.attendant,pin:args.attendantPin},{...args.product,brand:'Denied',__changed_fields:['brand']},args.product.id),foreign:await send({id:args.owner,pin:args.ownerPin},{id:args.probe,shop_id:args.shop,name:'Foreign variant probe',unit:'pc',selling_price:5000,buying_price:1000,sku_code:'FOREIGNREF',barcode:'',variant_of_id:args.foreign,variant_label:'Wrong branch'},args.probe)}}""",{'attendant':f['attendant'],'attendantPin':f['attendantPin'],'owner':f['owner'],'ownerPin':f['ownerPin'],'product':product,'probe':str(uuid.uuid4()),'shop':f['shop'],'foreign':f['control']['product']});assert probe=={'attendant':{'status':403,'ack':False},'foreign':{'status':403,'ack':False}},probe
   unlock(page);more(page)
   with page.expect_download() as downloaded:page.get_by_role('button',name='Download backup',exact=True).click()
   downloaded.value.save_as(backup_path);backup=json.loads(backup_path.read_text());assert backup['version']==3 and next(row for row in backup['products'] if row['id']==child)['variant_of_id']==parent
   restore_context=browser.new_context(viewport={'width':width,'height':900});restored=restore_context.new_page();go(restored,'/setup')
   with restored.expect_file_chooser() as choice:restored.get_by_role('button',name='Restore backup',exact=True).click()
   choice.value.set_files(str(backup_path));restored.get_by_role('button',name='Restore these books',exact=True).click();restored.wait_for_url('**/pin');verify(restored,parent,child,photo);restore_context.close()
   if live:
    replica=browser.new_context(viewport={'width':390,'height':844});replica.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);remote=replica.new_page();connect(remote);unlock(remote);go(remote,'/app/products');wait_product(remote,'Catalogue Shirt','photo_cache',photo);verify(remote,parent,child,photo);replica.close()
   assert not errors,errors;context.close();print(json.dumps({'catalogueWidthPassed':width,'transport':'real HTTP' if live else 'standalone offline'}),flush=True)
  success=True;print(json.dumps({'catalogue':'passed','create_edit_archive_reactivate':True,'independent_variants':True,'uploaded_image_and_removal':True,'barcode_qr_sku_offline_sale':True,'historical_prices_unchanged':True,'manager_allowed_attendant_denied':True,'backup_restore':True,'cloud_roundtrip':live,'expected_cash':83000,'variance':0,'seven_shop_days':'pending'}))
 except Exception:
  message=traceback.format_exc()
  for key in ['ownerPin','managerPin','attendantPin']:message=message.replace(f[key],'[test PIN]')
  for token in f.get('sessions',[]):message=message.replace(token,'[test session]')
  print(message);raise SystemExit(1)
 finally:
  browser.close()
  if success:backup_path.unlink(missing_ok=True)
