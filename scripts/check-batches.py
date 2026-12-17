"""Batch receipts, FEFO costs, shortages, original voids and recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 12 manifest for isolated real HTTP');parser.add_argument('--pharmacy',action='store_true',help='Check the pharmacy dispensing workflow offline');parser.add_argument('--agro',action='store_true',help='Check whole-unit produce lots and offline checkout');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if (args.pharmacy and args.agro) or (live and (args.pharmacy or args.agro)):
 parser.error('Choose one vertical fixture on an isolated local till')
product_name='Batch tomatoes' if args.agro else 'Batch milk'
product_unit='kg' if args.agro else 'pc'
if live and os.environ.get('KAN_BATCH_FIXTURE')!='1':raise SystemExit('Explicit batch fixture opt-in required')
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
 raise AssertionError('Batch work did not receive committed acknowledgements')

import datetime
now=datetime.datetime.now(datetime.timezone.utc);today=(now+datetime.timedelta(hours=3)).date()
def date(days):return (today+datetime.timedelta(days=days)).isoformat()
def reconcile(page):
 data=books(page);product=next(p for p in data['products'] if p['id']==f['product']);assert product['stock_qty']==2
 if args.agro:assert product['unit']==product_unit
 lots={b['batch_code']:b for b in data['batches'] if b['product_id']==f['product']};assert {key:row['quantity'] for key,row in lots.items()}=={'LATE':1,'EARLY':0,'EXPIRED':0,'UNDATED':1}
 sales=[sale for sale in data['sales'] if sale['shop_id']==f['shop']];assert len(sales)==2 and sum(s['status']=='voided' for s in sales)==1
 cash=next(sale for sale in sales if sale['total']==15000);credit=next(sale for sale in sales if sale['total']==20000);assert cash['status']=='completed' and credit['status']=='voided'
 assert sum(line['qty']*line['buying_price_snapshot'] for line in data['sale_lines'] if line['sale_id']==cash['id'])==7000
 assert sum(line['qty']*line['buying_price_snapshot'] for line in data['sale_lines'] if line['sale_id']==credit['id'])==10500
 assert next(c for c in data['customers'] if c['id']==f['customer'])['balance']==0
 shift=next(shift for shift in data['shifts'] if shift['shop_id']==f['shop']);assert shift['status']=='closed' and shift['expected_cash']==65000 and shift['counted_cash']==65000 and shift['variance']==0
 return data

def receive(page,code,quantity,cost,expiry):
 go(page,'/stock/receive');page.get_by_role('button',name=re.compile('^'+re.escape(product_name))).click();page.get_by_label('Qty in',exact=True).fill(str(quantity));page.get_by_label('Unit cost (UGX)',exact=True).fill(str(cost));check=page.get_by_label('Track batches and expiry',exact=True)
 if not check.is_checked():check.check()
 page.get_by_label('Batch code (optional)',exact=True).fill(code);page.get_by_label('Production date (optional)',exact=True).fill(date(-30))
 if expiry:page.get_by_label('Expiry date (optional)',exact=True).fill(expiry)
 page.get_by_role('button',name='Add line',exact=True).click();page.get_by_role('button',name='Add to stock',exact=True).click();page.wait_for_url('**/stock')
 assert any(b['batch_code']==code for b in books(page)['batches'])

def sell(page,qty,credit=False):
 go(page,'/sell');page.get_by_role('button',name=re.compile('^'+re.escape(product_name))).first.click()
 for _ in range(qty-1):page.get_by_role('button',name='Increase '+product_name,exact=True).click()
 page.get_by_role('button',name=f'Charge UGX {qty*5000:,}',exact=True).click()
 if credit:
  page.get_by_role('button',name='Credit',exact=True).click();page.get_by_role('button',name='Pick customer for credit',exact=True).click();page.get_by_role('button',name=re.compile('Sync test customer')).click();page.get_by_role('button',name='Put on deni',exact=True).click()
 else:page.get_by_role('button',name='Record cash sale',exact=True).click()
 expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible()

def pharmacy(page):
 go(page,'/sell')
 page.get_by_role('button',name='Open pharmacy dispensing',exact=True).click()
 page.reload(wait_until='networkidle')
 expect(page.get_by_role('heading',name='Pharmacy dispensing',exact=True)).to_be_visible()
 page.get_by_role('button',name=re.compile('^'+re.escape(product_name))).first.click()
 for _ in range(4):page.get_by_role('button',name='Increase '+product_name,exact=True).click()
 before=books(page)
 page.get_by_role('button',name='Charge UGX 25,000',exact=True).click()
 expect(page.get_by_role('alert').filter(has_text='only 4 of 5')).to_be_visible()
 expect(page.get_by_role('heading',name='Payment',exact=True)).to_have_count(0)
 after=books(page)
 for table in ['sales','tenders','stock_movements','outbox']:assert before[table]==after[table],table

 for _ in range(2):page.get_by_role('button',name='Decrease '+product_name,exact=True).click()
 page.get_by_role('button',name='Charge UGX 15,000',exact=True).click()
 picks=page.get_by_role('region',name='Batches to issue').get_by_role('listitem')
 expect(picks).to_have_count(2)
 expect(picks.nth(0)).to_contain_text('EARLY · expires '+date(1))
 expect(picks.nth(1)).to_contain_text('LATE · expires '+date(10))
 page.get_by_role('button',name='Record cash sale',exact=True).click()
 expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
 data=books(page)
 lots={row['batch_code']:row for row in data['batches']}
 assert {name:row['quantity'] for name,row in lots.items()}=={'EARLY':0,'LATE':1,'EXPIRED':3,'UNDATED':1}
 assert {(row['batch_id'],row['qty'],row['buying_price_snapshot']) for row in data['sale_lines']}=={(lots['EARLY']['id'],2,2000),(lots['LATE']['id'],1,3000)}
 assert sum(row['amount'] for row in data['tenders'])==15000

 page.get_by_role('button',name='Return to shared till',exact=True).click()
 sell(page,4)
 data=books(page)
 shared_sale=next(row for row in data['sales'] if row['total']==20000)
 assert sum(row['qty'] for row in data['sale_lines'] if row['sale_id']==shared_sale['id'] and not row.get('batch_id'))==2
 assert next(row for row in data['batches'] if row['batch_code']=='EXPIRED')['quantity']==3
 assert next(row for row in data['products'] if row['id']==f['product'])['stock_qty']==1
 go(page,'/shift/close');page.locator('input[inputmode="numeric"]').fill('85000');page.get_by_role('button',name='Close till',exact=True).click()
 expect(page.get_by_role('heading',name='Till closed',exact=True)).to_be_visible()
 shift=next(row for row in books(page)['shifts'] if row['shop_id']==f['shop'])
 assert shift['expected_cash']==85000 and shift['variance']==0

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
  browser=p.chromium.launch(**options);backup_path=Path(tempfile.gettempdir())/f"kan-step12-backup-{f['run']}.json";success=False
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
     go(page,'/app/products');page.get_by_label('Product name',exact=True).fill(product_name);page.get_by_label('Unit',exact=True).select_option(product_unit);page.get_by_label('Buy (UGX)',exact=True).fill('3000');page.get_by_label('Sell (UGX)',exact=True).fill('5000');page.get_by_label('SKU / QR code (optional)',exact=True).fill('BATCH-TOMATOES' if args.agro else 'BATCH-MILK');page.get_by_role('button',name='Save product',exact=True).click();wait_product(page,product_name,'stock_qty',0);f['product']=next(p['id'] for p in books(page)['products'] if p['name']==product_name);f['customer']=str(uuid.uuid4())
     page.evaluate("""async a=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});await new Promise(resolve=>{const t=d.transaction('customers','readwrite');t.objectStore('customers').add({id:a.customer,shop_id:a.shop,name:'Sync test customer',phone:'',notes:'',balance:0,server_updated_at:new Date().toISOString()});t.oncomplete=resolve});d.close()}""",{'customer':f['customer'],'shop':f['shop']})
    if args.agro:
     go(page,'/app/verticals');page.get_by_role('button',name='Agro-based products',exact=True).click()
     for label, path in [('Open produce catalogue','/app/products'),('Open purchasing','/app/purchases/orders'),('Open produce batches','/stock/batches')]:
      expect(page.get_by_role('link',name=label,exact=True)).to_have_attribute('href',path)
    if args.pharmacy:
     go(page,'/app/verticals');page.get_by_role('button',name='Pharmacy',exact=True).click()
     expect(page.get_by_role('link',name='Open pharmacy dispensing',exact=True)).to_have_attribute('href','/sell#dispensing')
     page.get_by_role('link',name='Open pharmacy dispensing',exact=True).click()
     expect(page.get_by_role('heading',name='Pharmacy dispensing',exact=True)).to_be_visible()
    page.evaluate('async()=>{await navigator.serviceWorker.ready}')
    for path in ['/stock','/stock/receive','/stock/batches','/sell','/more/sales','/shift/close','/more','/pin']:go(page,path)
    unlock(page);source.set_offline(True)
    receive(page,'LATE',2,3000,date(10));receive(page,'EARLY',2,2000,date(1));receive(page,'EXPIRED',3,1000,date(-1));receive(page,'UNDATED',1,2500,None);assert next(p for p in books(page)['products'] if p['id']==f['product'])['stock_qty']==8
    if args.pharmacy:
     pharmacy(page);assert not errors,errors;source.close();print(json.dumps({'pharmacy':'passed','width':width,'cashUGX':85000,'varianceUGX':0}),flush=True);continue
    sell(page,3)
    if args.agro:
     expect(page.get_by_text(re.compile(r'Batch tomatoes: 2 kg .* EARLY'))).to_be_visible()
     expect(page.get_by_text(re.compile(r'Batch tomatoes: 1 kg .* LATE'))).to_be_visible()
    sell(page,4,True);data=books(page);assert next(p for p in data['products'] if p['id']==f['product'])['stock_qty']==1;credit=next(s['id'] for s in data['sales'] if s['total']==20000)
    go(page,'/more/sales');ordered=sorted(books(page)['sales'],key=lambda row:row['created_at'],reverse=True);index=next(i for i,row in enumerate(ordered) if row['id']==credit);card=page.locator('div.space-y-2.p-4 > div.rounded-xl').nth(index);card.get_by_role('button',name='Void',exact=True).click();page.get_by_placeholder('Reason required').fill('Original batch credit reversal');page.get_by_role('button',name='Void sale',exact=True).click();expect(page.get_by_text('Sale voided',exact=True)).to_be_visible()
    go(page,'/stock/batches');page.get_by_role('button',name='Count EXPIRED',exact=True).click();page.get_by_label('Counted quantity',exact=True).fill('0');page.get_by_label('Reason',exact=True).fill('Expired units removed after physical count');page.get_by_role('button',name='Record batch count',exact=True).click();expect(page.get_by_text('Batch count recorded. Stock ledger updated.',exact=True)).to_be_visible();page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step12-batches-{width}.png'),full_page=True);assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    go(page,'/shift/close');page.locator('input[inputmode="numeric"]').fill('65000');page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();before=reconcile(page);print(json.dumps({'batchStage':'local books reconciled','width':width,'live':live}),flush=True);unlock(page);more(page)
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup_path);backup=json.loads(backup_path.read_text());assert backup['pending'] and all('unit_cost' in batch and batch['ledger_tracked'] for batch in backup['batches']);pending={entry['id'] for entry in backup['pending']}
    target=browser.new_context(viewport={'width':width,'height':844});restored=target.new_page();restored.set_default_timeout(60000 if live else 30000)
    if live:target.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}])
    restore(restored,backup_path);reconcile(restored);assert {entry['id'] for entry in books(restored)['outbox']}==pending
    if live:
     reconnect(restored);drain(restored);reconcile(restored);print(json.dumps({'batchStage':'restored books acknowledged'}),flush=True);assert all(entry['synced_at'] for entry in books(restored)['outbox'])
     replica=browser.new_context(viewport={'width':390,'height':844});replica.add_cookies([{'name':'kan_session','value':f['sessions'][2],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);remote=replica.new_page();connect(remote);reconcile(remote);replica.close()
     replay=browser.new_context();replay.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'httpOnly':True,'secure':base.startswith('https:'),'sameSite':'Lax'}]);again=replay.new_page();restore(again,backup_path);reconnect(again);drain(again);after=reconcile(again);print(json.dumps({'batchStage':'original backup replay reconciled'}),flush=True)
     for table in ['batches','sales','sale_lines','stock_movements','deni_ledger']:assert {row['id'] for row in before[table]}=={row['id'] for row in after[table]},table
     replay.close()
    assert not errors,errors;target.close();source.close();print(json.dumps({'batchWidthPassed':width,'transport':'real HTTP' if live else 'offline IndexedDB'}),flush=True)
   success=True
   if not args.pharmacy:print(json.dumps({'batches':'passed','FEFO_costs':True,'cash_COGS':7000,'credit_COGS':10500,'original_void':True,'stock':2,'deni':0,'expected_cash':65000,'variance':0,'backup_restore_replay':True,'cloud_roundtrip':live,'agro_whole_kg':args.agro,'seven_shop_days':'pending'}))
  finally:
   browser.close()
   if success and backup_path.exists():backup_path.unlink()
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
