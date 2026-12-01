"""Purchasing partial receipt, original return, supplier credit/refund and recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 16 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_PURCHASE_FIXTURE')!='1':raise SystemExit('Explicit purchasing fixture opt-in required')
f=json.loads(Path(args.fixture).read_text()) if live else {'run':str(uuid.uuid4()),'ownerPin':'5678','managerPin':'678901','attendantPin':'789012'}
def go(page,path):page.goto(base+path,wait_until='networkidle',timeout=int(os.environ.get('KAN_BROWSER_NAV_TIMEOUT','60000')))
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
def prepare(page):
 go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Purchase owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Purchase branch');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click();data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id'];f['business']=data['shops'][0]['business_id']
 for key in ['product','supplier','source','fromWarehouse','secondWarehouse']:f[key]=str(uuid.uuid4())
 at='2026-12-01T01:00:00.000Z';inject(page,{'products':[{'id':f['product'],'shop_id':f['shop'],'name':'Batch milk','unit':'pc','sku_code':'MILK','selling_price':5000,'buying_price':2000,'stock_qty':5,'is_fast_mover':True,'photo_url':'','active':True,'server_updated_at':at}],'stock_movements':[{'id':'initial-stock','shop_id':f['shop'],'product_id':f['product'],'type':'receive','qty_delta':5,'unit_cost':2000,'batch_id':None,'reason':'Initial stock','ref_id':'initial-stock','user_id':f['owner'],'created_at':at}],'warehouses':[{'id':f['fromWarehouse'],'shop_id':f['shop'],'name':'Source store','active':True,'created_at':at},{'id':f['secondWarehouse'],'shop_id':f['shop'],'name':'Second store','active':True,'created_at':at}]})
 page.evaluate("f=>{localStorage.setItem('duuka_device_token','isolated-purchase-device');localStorage.setItem('duuka_paired_shop_id',f.shop)}",f);native=books(page)
 model={'rows':{k:native[k] for k in SYNC},'orders':[],'events':[],'commands':{},'debt':0,'entries':[],'lost':False,'posts':0}
 def sync(route):
  if route.request.method!='GET':return route.fulfill(status=503,json={'error':'Isolated fixture'})
  return route.fulfill(json={'protocol':2,'shop_id':f['shop'],'new_cursor':'2099-01-01T00:00:00.000Z','rows':model['rows']})
 def suppliers(route):
  from urllib.parse import urlparse,parse_qs
  if route.request.method=='GET':
   q=parse_qs(urlparse(route.request.url).query);s={'id':f['supplier'],'shop_id':f['shop'],'name':'Purchase wholesaler','phone':'','balance':model['debt'],'ledger_revision':0};return route.fulfill(json={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Purchase branch'}],'suppliers':[s],'selected':s if q.get('supplier') else None,'entries':list(reversed(model['entries'])),'moreSuppliers':False,'legacyCount':0,'next':None,'totals':{'payable':max(0,model['debt']),'credit':max(0,-model['debt'])}})
  c=route.request.post_data_json;delta=c['amount']*(-1 if c['action']=='payment' else 1)
  if c['action']=='payment' and c['amount']>model['debt'] or c['action']=='refund' and c['amount']> -model['debt']:return route.fulfill(status=409,json={'error':'refund_exceeds_supplier_credit'})
  model['debt']+=delta;model['entries'].append({'id':c['id'],'kind':c['action'],'amount':delta,'reference':c['reference'],'note':c['note'],'occurred_on':c['occurredOn'],'created_at':at,'reversed':False,'reversal_of':None});return route.fulfill(json={'supplierId':f['supplier'],'entryId':c['id'],'replayed':False})
 def purchases(route):
  from urllib.parse import urlparse,parse_qs
  if route.request.method=='GET':
   q=parse_qs(urlparse(route.request.url).query);shop=q.get('shop',[f['shop']])[0];selected=q.get('purchase',[''])[0];orders=[o for o in model['orders'] if o['shop_id']==shop];return route.fulfill(json={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Purchase branch'},{'id':f['source'],'name':'Other branch'}],'suppliers':[{'id':f['supplier'],'name':'Purchase wholesaler'}] if shop==f['shop'] else [],'products':[{'id':f['product'],'name':'Batch milk','unit':'pc','buying_price':2000}] if shop==f['shop'] else [],'warehouses':[{'id':w['id'],'name':w['name']} for w in model['rows']['warehouses']],'orders':list(reversed(orders)),'selected':next((o for o in orders if o['id']==selected),None),'events':[e for e in model['events'] if e['purchase_id']==selected],'bills':[],'moreProducts':False,'moreSuppliers':False,'legacyCount':0,'next':None})
  c=route.request.post_data_json;model['posts']+=1
  if c['id'] in model['commands']:return route.fulfill(json={**model['commands'][c['id']],'replayed':True})
  action=c['action'];order=next((o for o in model['orders'] if o['id']==c['purchaseId']),None)
  if action=='create':
   order={'id':c['id'],'shop_id':c['shopId'],'supplier_id':f['supplier'],'reference':c['reference'],'total':sum(l['quantity']*l['unitCost'] for l in c['lines']),'status':'pending','manifest':{'version':1,'createdBy':f['owner'],'lines':[{**l,'id':'line-'+str(i),'name':'Batch milk','unit':'pc'} for i,l in enumerate(c['lines'])]}};model['orders'].append(order)
  elif action=='cancel':order['status']='cancelled'
  else:
   slices=[]
   if action=='receive':
    for i,line in enumerate(c['receipts']):
     original=next(l for l in order['manifest']['lines'] if l['id']==line['lineId']);received=sum(s['quantity'] for e in model['events'] if e['purchase_id']==order['id'] and e['kind']=='receive' for s in e['manifest']['slices'] if s['lineId']==line['lineId'])
     if line['quantity']>original['quantity']-received:return route.fulfill(status=409,json={'error':'receipt_exceeds_order'})
     slice={**line,'productId':original['productId'],'name':original['name'],'unit':original['unit'],'batchId':f"buy:{c['id']}:lot:{i}"};slices.append(slice);model['rows']['batches'].append({'id':slice['batchId'],'shop_id':f['shop'],'product_id':f['product'],'warehouse_id':line['warehouseId'],'ledger_tracked':True,'cost_estimated':False,'batch_code':line['code'] or c['reference'],'unit_cost':line['unitCost'],'receive_id':'buy:'+c['id'],'quantity':line['quantity'],'expiry_date':line['expiry'],'manufactured_date':line['production'],'created_at':at});model['rows']['products'][0]['buying_price']=line['unitCost'];model['rows']['products'][0]['expiry_tracked']=True
   else:
    original=next(e for e in model['events'] if e['id']==c['receiptId'])
    for line in c['returns']:
     old=next(s for s in original['manifest']['slices'] if s['batchId']==line['batchId']);returned=sum(s['quantity'] for e in model['events'] if e['receipt_id']==original['id'] for s in e['manifest']['slices'] if s['batchId']==line['batchId'])
     if not c['confirmed'] or line['quantity']>old['quantity']-returned:return route.fulfill(status=409,json={'error':'return_exceeds_original_receipt'})
     slices.append({**old,'quantity':line['quantity']});next(b for b in model['rows']['batches'] if b['id']==line['batchId'])['quantity']-=line['quantity']
   delta=sum(s['quantity']*s['unitCost'] for s in slices)*(1 if action=='receive' else -1);model['debt']+=delta;model['entries'].append({'id':c['id'],'kind':'receipt' if action=='receive' else 'purchase_return','amount':delta,'reference':c['reference'],'note':c['note'],'occurred_on':c['occurredOn'],'created_at':at,'reversed':False,'reversal_of':None})
   for i,slice in enumerate(slices):model['rows']['stock_movements'].append({'id':f"buy:{c['id']}:movement:{i}",'shop_id':f['shop'],'product_id':slice['productId'],'batch_id':slice['batchId'],'unit_cost':slice['unitCost'],'type':'receive' if action=='receive' else 'purchase_return','qty_delta':slice['quantity']*(1 if action=='receive' else -1),'reason':c['note'],'ref_id':'buy:'+c['id'],'user_id':f['owner'],'created_at':at})
   model['rows']['products'][0]['stock_qty']=sum(m['qty_delta'] for m in model['rows']['stock_movements']);model['events'].append({'id':c['id'],'purchase_id':order['id'],'kind':action,'reference':c['reference'],'note':c['note'],'occurred_on':c['occurredOn'],'receipt_id':c['receiptId'] or None,'ledger_entry_id':c['id'],'manifest':{'version':1,'slices':slices}});received=sum(s['quantity'] for e in model['events'] if e['purchase_id']==order['id'] and e['kind']=='receive' for s in e['manifest']['slices']);order['status']='received' if received==sum(l['quantity'] for l in order['manifest']['lines']) else 'partial'
  result={'purchaseId':order['id'],'eventId':c['id'] if action in ['receive','return'] else None,'replayed':False};model['commands'][c['id']]=result
  if action=='receive' and not model['lost']:model['lost']=True;return route.abort('failed')
  return route.fulfill(json=result)
 page.context.route('**/api/sync*',sync);page.context.route('**/api/platform/purchases*',purchases);page.context.route('**/api/platform/suppliers*',suppliers);return model

def supplier_account(page):
 go(page,'/app/purchases');page.get_by_role('button',name=re.compile('Purchase wholesaler')).click();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin'])

def payment(page,kind,amount,ref):
 page.get_by_label('Entry type',exact=True).select_option(kind);page.get_by_label('Amount (UGX)',exact=True).fill(str(amount));page.get_by_label('Bill / payment reference',exact=True).fill(ref);page.get_by_role('button',name='Record supplier entry',exact=True).click()

def receipt_fields(page,qty,cost,ref,warehouse):
 page.get_by_label('Delivery / return reference',exact=True).fill(ref);page.get_by_label('Receipt quantity Batch milk',exact=True).fill(str(qty));page.get_by_label('Receipt unit cost Batch milk',exact=True).fill(str(cost));page.get_by_label('Receive Batch milk into',exact=True).select_option(warehouse);page.get_by_label('Lot code Batch milk',exact=True).fill(ref);page.get_by_label('Expiry date Batch milk',exact=True).fill('2099-12-31')

def run():
 expect.set_options(timeout=70000 if live else 20000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel':'chrome'}));backup=Path(tempfile.gettempdir())/f"kan-step16-backup-{f['run']}.json";success=False
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(70000 if live else 30000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);connect(page);model=None
    else:context.route('**/api/pair/create',lambda route:route.fulfill(status=503,json={'error':'Isolated purchasing fixture'}));model=prepare(page)
    unlock(page);before=books(page);identity=page.evaluate('({...localStorage})');go(page,'/app/purchases/orders');expect(page.get_by_role('heading',name='Purchasing & goods receipt',exact=True)).to_be_visible();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Order supplier',exact=True).select_option(f['supplier']);page.get_by_label('Purchase order reference',exact=True).fill('PO-UI');page.get_by_label('Order product',exact=True).select_option(f['product']);page.get_by_label('Ordered quantity',exact=True).fill('10');page.get_by_label('Quoted unit cost (UGX)',exact=True).fill('2000');page.get_by_role('button',name='Add order line',exact=True).click();page.get_by_role('button',name='Save purchase order',exact=True).click();expect(page.get_by_test_id('purchase-state')).to_have_text('pending');assert product_qty(page,f['product'])==5
    receipt_fields(page,11,2000,'RECEIPT-1',f['fromWarehouse']);page.get_by_role('button',name='Confirm goods received',exact=True).click();expect(page.get_by_role('status').filter(has_text='receipt exceeds order')).to_be_visible();assert product_qty(page,f['product'])==5
    if live:
     lost={'done':False}
     def drop(route):
      if route.request.method=='POST' and route.request.post_data_json.get('action')=='receive' and not lost['done']:
       response=route.fetch();assert response.status==200;lost['done']=True;return route.abort('failed')
      route.continue_()
     context.route('**/api/platform/purchases*',drop)
    receipt_fields(page,6,2000,'RECEIPT-1',f['fromWarehouse']);page.get_by_role('button',name='Confirm goods received',exact=True).click();expect(page.get_by_role('status').filter(has_text='response was lost')).to_be_visible();saved=page.evaluate("Object.entries(sessionStorage).filter(([k])=>k.startsWith('kan_purchase_command_')).map(([k,v])=>JSON.parse(v))");assert len(saved)==1 and 'actor' not in saved[0] and 'pin' not in saved[0];go(page,'/app/purchases/orders');page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Retry saved purchase request',exact=True).click();expect(page.get_by_test_id('purchase-state')).to_have_text('partial');wait_qty(page,f['product'],11);expect(page.get_by_test_id('purchase-event')).to_have_count(1)
    receipt_fields(page,4,3000,'RECEIPT-2',f['secondWarehouse']);page.get_by_role('button',name='Confirm goods received',exact=True).click();expect(page.get_by_test_id('purchase-state')).to_have_text('received');wait_qty(page,f['product'],15);expect(page.get_by_test_id('purchase-event')).to_have_count(2);print(json.dumps({'purchaseStage':'receipts reconciled','width':width,'live':live}),flush=True)
    supplier_account(page);expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 24,000');payment(page,'payment',24000,'PAY-PURCHASE');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 0')
    go(page,'/app/purchases/orders');page.get_by_role('button',name=re.compile('PO-UI')).click();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Original delivery',exact=True).select_option(label='RECEIPT-1');page.get_by_label('Return quantity Batch milk',exact=True).fill('7');page.get_by_label('Delivery / return reference',exact=True).fill('RETURN-UI');page.get_by_label('Goods note / cancellation reason',exact=True).fill('Goods physically returned');page.get_by_label('I confirm these goods were physically returned to the supplier',exact=True).check();page.get_by_role('button',name='Confirm supplier return',exact=True).click();expect(page.get_by_role('status').filter(has_text='return exceeds original receipt')).to_be_visible();page.get_by_label('Return quantity Batch milk',exact=True).fill('2');page.get_by_role('button',name='Confirm supplier return',exact=True).click();expect(page.get_by_test_id('purchase-event')).to_have_count(3);wait_qty(page,f['product'],13);assert next(p for p in books(page)['products'] if p['id']==f['product'])['buying_price']==3000
    context.set_offline(True);posts=model['posts'] if model else None;page.get_by_label('Return quantity Batch milk',exact=True).fill('1');page.get_by_label('Delivery / return reference',exact=True).fill('OFFLINE');page.get_by_label('Goods note / cancellation reason',exact=True).fill('Do not post');page.get_by_label('I confirm these goods were physically returned to the supplier',exact=True).check();page.get_by_role('button',name='Confirm supplier return',exact=True).click();expect(page.get_by_role('status').filter(has_text='Internet is required')).to_be_visible();assert product_qty(page,f['product'])==13
    if model:assert posts==model['posts']
    context.set_offline(False);page.get_by_label('Purchase branch',exact=True).select_option(f['source']);expect(page.get_by_text('No purchase orders yet. Add products above.',exact=True)).to_be_visible();page.get_by_label('Purchase branch',exact=True).select_option(f['shop']);page.get_by_role('button',name=re.compile('PO-UI')).click();expect(page.get_by_test_id('purchase-event')).to_have_count(3)
    page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step16-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step16-full-{width}.png'),full_page=True);page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step16-scrolled-{width}.png'));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    print(json.dumps({'purchaseStage':'original return reconciled','width':width,'live':live}),flush=True);supplier_account(page);expect(page.get_by_test_id('supplier-balance')).to_have_text('Supplier owes you UGX 4,000');payment(page,'refund',4000,'REFUND-PURCHASE');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 0');after=books(page)
    for table in ['shops','users','customers','sales','sale_lines','tenders','cash_movements','deni_ledger','shifts','expenses','outbox']:assert after[table]==before[table],table
    storage=page.evaluate('({...localStorage})');assert {k:v for k,v in storage.items() if k!='duuka_sync_cursor'}=={k:v for k,v in identity.items() if k!='duuka_sync_cursor'};ids={m['id'] for m in after['stock_movements']};go(page,'/more')
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup);data=json.loads(backup.read_text());assert data['pending']==[] and any(m['type']=='purchase_return' for m in data['stock_movements']);restored_context=browser.new_context();restored=restored_context.new_page();restore(restored,backup);assert product_qty(restored,f['product'])==13 and {m['id'] for m in books(restored)['stock_movements']}==ids and not books(restored)['outbox']
    if live:
     restored_context.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);reconnect(restored);unlock(restored);go(restored,'/app/purchases/orders');restored.get_by_role('button',name=re.compile('PO-UI')).click();expect(restored.get_by_test_id('purchase-event')).to_have_count(3);assert product_qty(restored,f['product'])==13 and {m['id'] for m in books(restored)['stock_movements']}==ids
    assert not errors,errors;restored_context.close();context.close();print(json.dumps({'purchasingWidthPassed':width,'transport':'real HTTP' if live else 'mocked HTTP + IndexedDB'}),flush=True)
   success=True;print(json.dumps({'purchasing':'passed','partial_receipts':[6,4],'original_return':2,'stock':13,'supplier_credit_before_refund':4000,'external_refund':4000,'supplier_balance':0,'cash_expenses_deni':'unchanged','lost_receipt_reload_replay':True,'offline_post_denied':True,'backup_restore':True,'cloud_reconnect':live,'seven_shop_days':'pending','resend':'pending'}),flush=True)
  finally:
   browser.close()
   if success and backup.exists():backup.unlink()
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
