"""Warehouse balances, receipt locations, sale allocation, valuation and recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 13 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_WAREHOUSE_FIXTURE')!='1':raise SystemExit('Explicit batch fixture opt-in required')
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

import datetime
now=datetime.datetime.now(datetime.timezone.utc);today=(now+datetime.timedelta(hours=3)).date()
def receipt(page,location,qty,cost):
 go(page,'/stock/receive');page.get_by_role('button',name=re.compile('^Batch milk')).click();page.get_by_label('Qty in',exact=True).fill(str(qty));page.get_by_label('Unit cost (UGX)',exact=True).fill(str(cost))
 if location:
  page.get_by_label('Receive into',exact=True).select_option(f['locations'][location]);page.get_by_label('Batch code (optional)',exact=True).fill(location);page.get_by_label('Expiry date (optional)',exact=True).fill((today+datetime.timedelta(days=1 if location=='Back store' else 2)).isoformat())
 page.get_by_role('button',name='Add line',exact=True).click();page.get_by_role('button',name='Add to stock',exact=True).click();page.wait_for_url('**/stock')
def report(page,value):
 go(page,'/app/warehouse');expect(page.get_by_role('heading',name='Warehouses',exact=True)).to_be_visible();expect(page.get_by_test_id('location-value')).to_have_text(f'Stock value: UGX {value:,}');expect(page.get_by_text('Private foreign warehouse',exact=True)).to_have_count(0)
def reconcile(page):
 data=books(page);product=next(p for p in data['products'] if p['id']==f['product']);assert product['stock_qty']==6
 lots={b['batch_code']:b for b in data['batches'] if b['product_id']==f['product']};assert lots['Back store']['quantity']==2 and lots['Front store']['quantity']==0
 assert len(data['sales'])==1 and data['sales'][0]['status']=='voided';assert len(data['warehouses'])==2
 shift=next(s for s in data['shifts'] if s['shop_id']==f['shop']);assert shift['status']=='closed' and shift['expected_cash']==50000 and shift['counted_cash']==50000 and shift['variance']==0
 return data

def restore(page,file):
 go(page,'/setup')
 with page.expect_file_chooser() as choice:page.get_by_role('button',name='Restore backup',exact=True).click()
 choice.value.set_files(str(file));expect(page.get_by_role('alertdialog',name='Confirm backup restore')).to_be_visible();page.get_by_role('button',name='Restore these books',exact=True).click();page.wait_for_url('**/pin')

def reconnect(page):
 go(page,'/app/business/pair?shop='+f['shop'])
 for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill(f['ownerPin'])
 page.get_by_role('button',name='Reconnect local books',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)

def run():
 expect.set_options(timeout=60000 if live else 10000)
 with sync_playwright() as p:
  options={'headless':True}
  if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
  else:options['channel']='chrome'
  browser=p.chromium.launch(**options);backup_path=Path(tempfile.gettempdir())/f"kan-step13-backup-{f['run']}.json";success=False
  try:
   for width in ([360] if live else [360,390,1440]):
    source=browser.new_context(viewport={'width':width,'height':844});page=source.new_page();page.set_default_timeout(60000 if live else 30000);errors=[];page.on('pageerror',lambda error:errors.append(page.url+' '+str(error)))
    if live:source.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);connect(page)
    else:
     source.route('**/api/pair/create',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"isolated batch test"}'))
     go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Batch owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Batch test');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click();data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id']
    source.route('**/api/sync*',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"isolated offline batch work"}'))
    unlock(page);page.get_by_placeholder('0',exact=True).fill('50000');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell')
    if not live:
     go(page,'/app/products');page.get_by_label('Product name',exact=True).fill('Batch milk');page.get_by_label('Buy (UGX)',exact=True).fill('3000');page.get_by_label('Sell (UGX)',exact=True).fill('5000');page.get_by_label('SKU / QR code (optional)',exact=True).fill('BATCH-MILK');page.get_by_role('button',name='Save product',exact=True).click();wait_product(page,'Batch milk','stock_qty',0);f['product']=next(p['id'] for p in books(page)['products'] if p['name']=='Batch milk');f['customer']=str(uuid.uuid4())
     page.evaluate("""async a=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});await new Promise(resolve=>{const t=d.transaction('customers','readwrite');t.objectStore('customers').add({id:a.customer,shop_id:a.shop,name:'Sync test customer',phone:'',notes:'',balance:0,server_updated_at:new Date().toISOString()});t.oncomplete=resolve});d.close()}""",{'customer':f['customer'],'shop':f['shop']})
    go(page,'/app/warehouse')
    for name in ['Back store','Front store']:
     page.get_by_label('Location name',exact=True).fill(name);page.get_by_role('button',name='Add location',exact=True).click();expect(page.get_by_text('Location added. Receive goods here to record stock.',exact=True)).to_be_visible();end=time.monotonic()+30
     while not any(w['name']==name for w in books(page)['warehouses']):
      assert time.monotonic()<end;page.wait_for_timeout(100)
    f['locations']={w['name']:w['id'] for w in books(page)['warehouses']}
    page.evaluate('async()=>{await navigator.serviceWorker.ready}')
    for path in ['/stock','/stock/receive','/stock/batches','/app/warehouse','/sell','/more/sales','/shift/close','/more','/pin']:go(page,path)
    unlock(page);source.set_offline(True)
    receipt(page,None,4,1000);receipt(page,'Back store',2,2000);receipt(page,'Front store',3,3000)
    report(page,25000)
    data=books(page);snapshot={key:page.evaluate('key=>localStorage.getItem(key)',key) for key in ['duuka_shop_id','duuka_device_token','duuka_paired_shop_id']};ids={m['id'] for m in data['stock_movements']}
    for location,qty,value in [('Back store',2,4000),('Front store',3,9000),('Till / unassigned',4,12000)]:
     select='location:'+f['locations'][location] if location in f['locations'] else 'counter';page.get_by_label('Storage location',exact=True).select_option(select);expect(page.get_by_test_id('location-value')).to_have_text(f'Stock value: UGX {value:,}');expect(page.get_by_test_id('location-row')).to_have_count(1);expect(page.get_by_test_id('location-row')).to_contain_text(f'{qty} pc');assert {m['id'] for m in books(page)['stock_movements']}==ids
    for key,value in snapshot.items():assert page.evaluate('key=>localStorage.getItem(key)',key)==value
    page.get_by_label('Storage location',exact=True).select_option('all');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step13-warehouse-{width}.png'),full_page=True);page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step13-opening-{width}.png'));page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step13-scrolled-{width}.png'));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    go(page,'/sell');page.get_by_role('button',name=re.compile('^Batch milk')).first.click()
    for _ in range(3):page.get_by_role('button',name='Increase Batch milk',exact=True).click()
    page.get_by_role('button',name='Charge UGX 20,000',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click();expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible();expect(page.get_by_text(re.compile('from Back store'))).to_be_visible();expect(page.get_by_text(re.compile('from Front store'))).to_be_visible();report(page,15000)
    go(page,'/more/sales');page.get_by_role('button',name='Void',exact=True).click();page.get_by_placeholder('Reason required').fill('Restore original locations');page.get_by_role('button',name='Void sale',exact=True).click();expect(page.get_by_text('Sale voided',exact=True)).to_be_visible();report(page,25000)
    go(page,'/stock/batches');page.get_by_role('button',name='Count Front store',exact=True).click();page.get_by_label('Counted quantity',exact=True).fill('0');page.get_by_label('Reason',exact=True).fill('Physical warehouse count');page.get_by_role('button',name='Record batch count',exact=True).click();expect(page.get_by_text('Batch count recorded. Stock ledger updated.',exact=True)).to_be_visible();report(page,16000)
    go(page,'/shift/close');page.locator('input[inputmode="numeric"]').fill('50000');page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();before=reconcile(page);unlock(page);more(page)
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup_path);backup=json.loads(backup_path.read_text());pending={entry['id'] for entry in backup['pending']};assert pending
    target=browser.new_context(viewport={'width':width,'height':844});restored=target.new_page();restored.set_default_timeout(60000 if live else 30000);restored.on('pageerror',lambda error:errors.append(restored.url+' '+str(error)))
    if live:target.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}])
    restore(restored,backup_path);reconcile(restored);assert {entry['id'] for entry in books(restored)['outbox']}==pending
    if live:
     reconnect(restored);drain(restored);reconcile(restored);assert all(entry['synced_at'] for entry in books(restored)['outbox']);print(json.dumps({'warehouseStage':'restored books acknowledged'}),flush=True)
     replica=browser.new_context(viewport={'width':390,'height':844});replica.add_cookies([{'name':'kan_session','value':f['sessions'][2],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);remote=replica.new_page();connect(remote);reconcile(remote);unlock(remote);report(remote,16000);replica.close()
     replay=browser.new_context();replay.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);again=replay.new_page();restore(again,backup_path);reconnect(again);drain(again);after=reconcile(again)
     for table in ['warehouses','batches','sales','sale_lines','stock_movements']:assert {row['id'] for row in before[table]}=={row['id'] for row in after[table]},table
     replay.close()
    unlock(restored);report(restored,16000)
    if not live:
     f['manager']=str(uuid.uuid4());f['attendant']=str(uuid.uuid4())
     restored.evaluate("""async f=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const owner=await new Promise(resolve=>{const r=d.transaction('users').objectStore('users').get(f.owner);r.onsuccess=()=>resolve(r.result)});for(const role of ['manager','attendant']){const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('duuka-v1:'+f[role+'Pin'])))).map(x=>x.toString(16).padStart(2,'0')).join('');await new Promise(resolve=>{const t=d.transaction('users','readwrite');t.objectStore('users').add({...owner,id:f[role],shop_id:f.shop,role,name:role,pin_hash:hash});t.oncomplete=resolve});}d.close()}""",f)
    unlock(restored,'manager');report(restored,16000);unlock(restored,'attendant');go(restored,'/app/warehouse');expect(restored.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible();expect(restored.get_by_test_id('location-value')).to_have_count(0)
    assert not errors,errors;target.close();source.close();print(json.dumps({'warehouseWidthPassed':width,'transport':'real HTTP' if live else 'offline IndexedDB'}),flush=True)
   success=True;print(json.dumps({'warehouses':'passed','shopwide_FEFO':True,'selection_preserves_binding_and_stock':True,'stock':6,'location_value':16000,'original_void':True,'expected_cash':50000,'variance':0,'restore_replay':True,'cloud_roundtrip':live,'seven_shop_days':'pending'}))
  finally:
   browser.close()
   if success and backup_path.exists():backup_path.unlink()
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
