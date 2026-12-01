"""Owner transfer dispatch, whole receipt, confirmed return, replay and recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 14 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_TRANSFER_FIXTURE')!='1':raise SystemExit('Explicit transfer fixture opt-in required')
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
   return
  page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");page.wait_for_timeout(1500)
 raise AssertionError('Warehouse work did not receive committed acknowledgements')

def restore(page,file):
 go(page,'/setup')
 with page.expect_file_chooser() as choice:page.get_by_role('button',name='Restore backup',exact=True).click()
 choice.value.set_files(str(file));expect(page.get_by_role('alertdialog',name='Confirm backup restore')).to_be_visible();page.get_by_role('button',name='Restore these books',exact=True).click();page.wait_for_url('**/pin')

def reconnect(page):
 go(page,'/app/business/pair?shop='+f['shop'])
 for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill(f['ownerPin'])
 page.get_by_role('button',name='Reconnect local books',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)


SYNC=['shops','users','warehouses','products','customers','batches','shifts','sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','expenses']
def inject(page,rows):
 page.evaluate("""async rows=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});for(const [name,items] of Object.entries(rows))await new Promise(resolve=>{const t=d.transaction(name,'readwrite');for(const row of items)t.objectStore(name).put(row);t.oncomplete=resolve});await new Promise(resolve=>{const t=d.transaction('outbox','readwrite');t.objectStore('outbox').clear();t.oncomplete=resolve});d.close()}""",rows)
def product_qty(page,id):return next(p['stock_qty'] for p in books(page)['products'] if p['id']==id)
def wait_qty(page,id,qty):
 end=time.monotonic()+60
 while product_qty(page,id)!=qty:
  assert time.monotonic()<end,'Stock projection did not refresh';page.wait_for_timeout(200)
def prepare_default(page):
 go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Transfer owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Transfer source');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click();data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id'];f['business']=data['shops'][0]['business_id']
 for name in ['source','product','sourceBase','fromWarehouse','toWarehouse','secondWarehouse']:f[name]=str(uuid.uuid4())
 f['lotIds']=[str(uuid.uuid4()),str(uuid.uuid4())];at='2026-12-01T01:00:00.000Z'
 rows={'products':[{'id':f['product'],'shop_id':f['shop'],'name':'Batch milk','unit':'pc','sku_code':'MILK','selling_price':5000,'buying_price':2000,'stock_qty':5,'is_fast_mover':True,'photo_url':'','active':True,'expiry_tracked':True,'server_updated_at':at}], 'warehouses':[{'id':f['fromWarehouse'],'shop_id':f['shop'],'name':'Source store','active':True,'created_at':at},{'id':f['secondWarehouse'],'shop_id':f['shop'],'name':'Second store','active':True,'created_at':at}],'batches':[],'stock_movements':[]}
 for i in range(2):
  qty=2 if i==0 else 3;cost=1000 if i==0 else 2000;batch=f['lotIds'][i];rows['batches'].append({'id':batch,'shop_id':f['shop'],'product_id':f['product'],'warehouse_id':f['fromWarehouse'],'ledger_tracked':True,'cost_estimated':False,'receive_id':'r'+batch,'batch_code':'LOT'+str(i),'unit_cost':cost,'quantity':qty,'expiry_date':'2099-12-01' if i==0 else '2099-12-10','manufactured_date':None,'created_at':at});rows['stock_movements'].append({'id':'r'+batch,'shop_id':f['shop'],'product_id':f['product'],'batch_id':batch,'type':'receive','qty_delta':qty,'unit_cost':cost,'ref_id':'r'+batch,'user_id':f['owner'],'created_at':at,'reason':'Fixture receipt'})
 inject(page,rows);page.evaluate("f=>{localStorage.setItem('duuka_device_token','isolated-transfer-token');localStorage.setItem('duuka_paired_shop_id',f.shop)}",f);data=books(page)
 source={name:data[name] for name in SYNC};model={'transfers':[],'creates':0,'posts':0,'drop':True,'rows':source}
 metadata={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Transfer source','active':True},{'id':f['source'],'name':'Transfer destination','active':True}],'products':[{**rows['products'][0],'brand':'','variant_label':'','barcode':''},{**rows['products'][0],'id':f['sourceBase'],'shop_id':f['source'],'selling_price':7000,'brand':'','variant_label':'','barcode':''}],'warehouses':rows['warehouses']+[{'id':f['toWarehouse'],'shop_id':f['source'],'name':'Destination store','active':True}],'moreProducts':False,'next':None}
 def sync_route(route):
  if route.request.method=='POST':return route.fulfill(status=200,json={'protocol':2,'acknowledged':[m['id'] for m in route.request.post_data_json['mutations']]})
  route.fulfill(json={'protocol':2,'shop_id':f['shop'],'new_cursor':str(time.time()),'rows':model['rows']})
 def transfers(route):
  if route.request.method=='GET':return route.fulfill(json={**metadata,'transfers':list(reversed(model['transfers']))})
  body=route.request.post_data_json;model['posts']+=1
  if body.get('actor')!={'id':f['owner'],'pin':f['ownerPin']}:return route.fulfill(status=401,json={'error':'invalid_pin'})
  row=next((r for r in model['transfers'] if r['id']==body['id']),None);action=body['action']
  if action=='create':
   if not row:
    d=body['draft'];assert d['lines']==[{'productId':f['product'],'toProductId':f['sourceBase'],'quantity':d['lines'][0]['quantity']}];assert d['fromWarehouseId']==f['fromWarehouse'] and d['toWarehouseId']==f['toWarehouse']
    row={'id':body['id'],'fromShopId':f['shop'],'toShopId':f['source'],'status':'pending','createdAt':at,'manifest':{'version':1,'draft':d,'slices':[],'warnings':[],'createdBy':f['owner'],'preview':[{'name':'Batch milk','targetName':'Batch milk','unit':'pc','quantity':d['lines'][0]['quantity']}]}};model['transfers'].append(row);model['creates']+=1
   if model['drop']:model['drop']=False;return route.abort('failed')
  elif action=='dispatch' and row['status']=='pending':
   q=row['manifest']['draft']['lines'][0]['quantity'];parts=[(0,2,1000),(1,2,2000)] if q==4 else [(1,1,2000)]
   row['manifest']['slices']=[{'productId':f['product'],'toProductId':f['sourceBase'],'batchId':f['lotIds'][i],'qty':qty,'cost':cost,'estimated':False,'expiry':'2099-12-01' if i==0 else '2099-12-10','production':None,'name':'Batch milk','unit':'pc'} for i,qty,cost in parts];row['status']='dispatched'
   for j,part in enumerate(row['manifest']['slices']):model['rows']['stock_movements'].append({'id':f"xfer:{row['id']}:out:{j}",'shop_id':f['shop'],'product_id':f['product'],'batch_id':part['batchId'],'unit_cost':part['cost'],'type':'transfer_out','qty_delta':-part['qty'],'ref_id':'xfer:'+row['id'],'reason':'Dispatched','created_at':at,'user_id':f['owner']})
  elif action=='receive' and row['status']=='dispatched':row['status']='completed'
  elif action=='cancel':
   if row['status']=='dispatched' and not body.get('returned'):return route.fulfill(status=409,json={'error':'confirm_all_goods_returned'})
   if not body.get('reason'):return route.fulfill(status=400,json={'error':'cancellation_reason_required'})
   if row['status']=='dispatched':
    for j,part in enumerate(row['manifest']['slices']):model['rows']['stock_movements'].append({'id':f"xfer:{row['id']}:return:{j}",'shop_id':f['shop'],'product_id':f['product'],'batch_id':part['batchId'],'unit_cost':part['cost'],'type':'transfer_return','qty_delta':part['qty'],'ref_id':'xfer:'+row['id'],'reason':body['reason'],'created_at':at,'user_id':f['owner']})
   row['status']='cancelled';row['manifest']['cancelReason']=body['reason']
  return route.fulfill(json=row)
 page.context.route('**/api/sync*',sync_route);page.context.route('**/api/platform/transfers*',transfers);return model

def setup_line(page,qty):
 page.get_by_label('From branch',exact=True).select_option(f['shop']);page.get_by_label('To branch',exact=True).select_option(f['source']);page.get_by_label('From location',exact=True).select_option(f['fromWarehouse']);page.get_by_label('To location',exact=True).select_option(f['toWarehouse']);page.get_by_label('Source product',exact=True).select_option(f['product']);page.get_by_label('Matching destination product',exact=True).select_option(f['sourceBase']);page.get_by_label('Quantity',exact=True).fill(str(qty));page.get_by_role('button',name='Add transfer line',exact=True).click();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin'])

def run():
 expect.set_options(timeout=60000 if live else 15000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel':'chrome'}));success=False;backup_path=Path(tempfile.gettempdir())/f"kan-step14-backup-{f['run']}.json"
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(60000 if live else 30000);errors=[];page.on('pageerror',lambda e:errors.append(page.url+' '+str(e)))
    if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);connect(page);model=None
    else:
     context.route('**/api/pair/create',lambda route:route.fulfill(status=503,json={'error':'isolated UI fixture'}));model=prepare_default(page)
    unlock(page);go(page,'/stock/transfer');expect(page.get_by_role('heading',name='New shipment',exact=True)).to_be_visible();setup_line(page,4)
    if live:
     dropped={'done':False}
     def lose_create(route):
      if route.request.method=='POST' and route.request.post_data_json.get('action')=='create' and not dropped['done']:
       response=route.fetch();assert response.status==200;dropped['done']=True;return route.abort('failed')
      route.continue_()
     context.route('**/api/platform/transfers*',lose_create)
    page.get_by_role('button',name='Save transfer draft',exact=True).click();expect(page.get_by_role('status').filter(has_text='response was lost')).to_be_visible();stored=page.evaluate("Object.entries(sessionStorage).filter(([k])=>k.startsWith('kan_transfer_draft_')).map(([k,v])=>JSON.parse(v))");assert len(stored)==1 and 'actor' not in stored[0] and 'pin' not in stored[0];first=stored[0]['id']
    go(page,'/stock/transfer');expect(page.get_by_role('button',name='Save transfer draft',exact=True)).to_be_enabled();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Save transfer draft',exact=True).click();expect(page.get_by_role('status').filter(has_text='pending.')).to_be_visible();assert page.get_by_test_id('transfer-row').count()==1
    if model:assert model['creates']==1
    context.set_offline(True);before=model['posts'] if model else None;page.get_by_role('button',name='Dispatch shipment',exact=True).click();expect(page.get_by_role('status').filter(has_text='Internet is required')).to_be_visible();assert product_qty(page,f['product'])==5
    if model:assert model['posts']==before
    context.set_offline(False);page.get_by_role('button',name='Dispatch shipment',exact=True).click();expect(page.get_by_test_id('transfer-row').filter(has_text=first)).to_contain_text('In transit');wait_qty(page,f['product'],1)
    page.get_by_role('button',name='Receive whole shipment',exact=True).click();expect(page.get_by_test_id('transfer-row').filter(has_text=first)).to_contain_text('completed');wait_qty(page,f['product'],1)
    setup_line(page,1);page.get_by_role('button',name='Save transfer draft',exact=True).click();expect(page.get_by_role('button',name='Dispatch shipment',exact=True)).to_be_visible();page.get_by_role('button',name='Dispatch shipment',exact=True).click();expect(page.get_by_role('button',name='Receive whole shipment',exact=True)).to_be_visible();wait_qty(page,f['product'],0)
    page.get_by_label('Cancellation reason',exact=True).fill('All goods returned by vehicle');page.get_by_role('button',name='Cancel / return shipment',exact=True).click();expect(page.get_by_role('status').filter(has_text='confirm_all_goods_returned')).to_be_visible();assert product_qty(page,f['product'])==0;page.get_by_label('I confirm all dispatched goods returned to the source',exact=True).check();page.get_by_role('button',name='Cancel / return shipment',exact=True).click();expect(page.get_by_role('status').filter(has_text='cancelled.')).to_be_visible();wait_qty(page,f['product'],1)
    page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step14-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step14-full-{width}.png'),full_page=True);page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step14-scrolled-{width}.png'));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    before_ids={r['id'] for r in books(page)['stock_movements']};go(page,'/more')
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup_path);backup=json.loads(backup_path.read_text());assert backup['pending']==[] and any(m['type']=='transfer_out' for m in backup['stock_movements'])
    restored_context=browser.new_context(viewport={'width':width,'height':844});restored=restored_context.new_page();restored.set_default_timeout(60000 if live else 30000)
    if live:restored_context.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}])
    restore(restored,backup_path);assert product_qty(restored,f['product'])==1 and {r['id'] for r in books(restored)['stock_movements']}==before_ids and not books(restored)['outbox']
    if live:
     reconnect(restored);unlock(restored);go(restored,'/stock/transfer');expect(restored.get_by_test_id('transfer-row')).to_have_count(2);assert {r['id'] for r in books(restored)['stock_movements']}==before_ids
     replica=browser.new_context();replica.add_cookies([{'name':'kan_session','value':f['sessions'][2],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);remote=replica.new_page();saved_shop=f['shop'];f['shop']=f['source'];connect(remote);f['shop']=saved_shop;assert product_qty(remote,f['sourceBase'])==4;lots=[b for b in books(remote)['batches'] if b['product_id']==f['sourceBase']];assert sum(b['quantity']*b['unit_cost'] for b in lots)==6000 and all(b['warehouse_id']==f['toWarehouse'] for b in lots);replica.close()
    else:
     restored.evaluate("f=>{localStorage.setItem('duuka_device_token','isolated-transfer-token');localStorage.setItem('duuka_paired_shop_id',f.shop)}",f);restored_context.route('**/api/platform/transfers*',lambda route:route.fulfill(json={**{'businessId':f['business'],'shops':[],'products':[],'warehouses':[],'moreProducts':False,'next':None},'transfers':model['transfers']}));restored_context.route('**/api/sync*',lambda route:route.fulfill(status=503,json={'error':'read-only restored fixture'}));unlock(restored);go(restored,'/stock/transfer');expect(restored.get_by_test_id('transfer-row')).to_have_count(2)
    assert not errors,errors;restored_context.close();context.close();print(json.dumps({'transferWidthPassed':width,'transport':'real HTTP' if live else 'mocked HTTP + IndexedDB'}),flush=True)
   success=True;print(json.dumps({'transfers':'passed','lost_create_response_reloaded_and_replayed':True,'offline_dispatch_denied':True,'dispatch_receive_cancel':True,'source_stock':1,'destination_stock':4 if live else 'mocked','fresh_backup_restore':True,'device_binding':'unchanged','cloud_roundtrip':live,'seven_shop_days':'pending'}),flush=True)
  finally:
   browser.close()
   if success and backup_path.exists():backup_path.unlink()
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
