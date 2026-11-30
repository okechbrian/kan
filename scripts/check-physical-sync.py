"""Opt-in real Android/PC acceptance. Private fixture manifest comes from step08-fixture.cjs."""
import argparse,json,os,re,subprocess,tempfile,time,traceback,urllib.request,uuid,shutil,platform,datetime
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--fixture',required=True)
parser.add_argument('--phone-cdp',default='http://127.0.0.1:39228')
parser.add_argument('--stage',choices=['setup','commerce','access','cleanup'],required=True)
args=parser.parse_args()
if os.environ.get('KAN_PHYSICAL_FIXTURE')!='1':raise SystemExit('Explicit physical fixture opt-in required')
f=json.loads(Path(args.fixture).read_text());base=f['base'];temp=Path(tempfile.gettempdir()).resolve()
if not re.fullmatch(r'[a-f0-9-]{36}',f['run']) or base!='https://kan-sme.vercel.app':raise SystemExit('Unexpected physical fixture scope')
profile=temp/f"kan-step08-pc-{f['run']}";evidence_file=temp/f"kan-step08-evidence-{f['run']}.json"
e=json.loads(evidence_file.read_text()) if evidence_file.exists() else {'run':f['run'],'business':f['business'],'shop':f['shop'],'stages':{}}
stage=args.stage
done_key='localCleanup' if stage=='cleanup' else stage
if e['stages'].get(done_key) and (stage!='access' or e.get('isolation')):
 print(json.dumps({'stage':stage,'alreadyCompleted':True,'noDataChanged':True}));raise SystemExit(0)
def save():evidence_file.write_text(json.dumps(e,indent=2));print(json.dumps({'stage':stage,'saved':True}),flush=True)
def adb(*words):return subprocess.run(['adb','-d','shell',*words],capture_output=True,text=True,check=True,timeout=20).stdout.strip()
def books(page):return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of ['businesses','shops','users','products','customers','shifts','sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','outbox']){out[name]=d.objectStoreNames.contains(name)?await new Promise((resolve,reject)=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)}):[]}d.close();return out;}""")
def go(page,path):
 for attempt in range(2):
  try:page.goto(base+path,wait_until='domcontentloaded',timeout=60000);return
  except Exception as error:
   if attempt or 'ERR_ABORTED' not in str(error):raise
   page.wait_for_timeout(1000)
def unlock(page,user,pin):
 go(page,'/pin');page.get_by_label('Till user',exact=True).select_option(user)
 for digit in pin:page.get_by_role('button',name=digit,exact=True).click()
 page.wait_for_url(re.compile(r'.*/(sell|shift/open)$'),timeout=30000)
def quiet(page,timeout=90):
 end=time.monotonic()+timeout
 while time.monotonic()<end:
  data=books(page)
  if not any(x['synced_at'] is None for x in data['outbox']):return data
  button=page.get_by_role('button',name='Sync',exact=True)
  if button.count() and button.is_enabled():button.click()
  page.wait_for_timeout(1200)
 raise AssertionError('Pending work did not receive committed acknowledgements')
def sync(page,user,pin):
 unlock(page,user,pin);quiet(page);cursor=page.evaluate("localStorage.getItem('duuka_sync_cursor')");button=page.get_by_role('button',name='Sync',exact=True)
 if button.count() and button.is_enabled():button.click()
 else:page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
 page.wait_for_function("previous=>localStorage.getItem('duuka_sync_cursor')!==previous",arg=cursor,timeout=60000)
 return books(page)
def sale(page,user,qty,credit=False):
 data=books(page)
 matches=[s for s in data['sales'] if s['user_id']==user and s['total']==qty*5000 and any(t['sale_id']==s['id'] and t['method']==('credit' if credit else 'cash') for t in data['tenders'])]
 if matches:return matches[0]['id']
 page.get_by_role('button',name=re.compile('Sync test sugar')).first.click()
 for _ in range(qty-1):page.get_by_role('button',name='Increase Sync test sugar',exact=True).click()
 page.get_by_role('button',name=f'Charge UGX {qty*5000:,}',exact=True).click()
 if credit:
  page.get_by_role('button',name='Credit',exact=True).click();page.get_by_role('button',name='Pick customer for credit',exact=True).click();page.get_by_role('button',name=re.compile('Sync test customer')).click();page.get_by_role('button',name='Put on deni',exact=True).click()
 else:page.get_by_role('button',name='Record cash sale',exact=True).click()
 expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
 return next(s['id'] for s in books(page)['sales'] if s['user_id']==user and s['total']==qty*5000)
def stock(data):return next(x['stock_qty'] for x in data['products'] if x['id']==f['product'])
def balance(data):return next(x['balance'] for x in data['customers'] if x['id']==f['customer'])
def scope(data):
 assert {s['id'] for s in data['shops']}=={f['shop']},'Unexpected branch; preserve its books'
 assert {s['business_id'] for s in data['shops']}=={f['business']},'Unexpected business'
def compare(a,b):
 for table in ['sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','shifts']:
  assert sorted(a[table],key=lambda row:row['id'])==sorted(b[table],key=lambda row:row['id']),f'Devices differ in {table}'
def owner_overview():
 request=urllib.request.Request(base+'/api/platform/overview?shop='+f['shop'],headers={'Cookie':'kan_session='+f['sessions'][2]})
 with urllib.request.urlopen(request,timeout=20) as response:return json.load(response)

if args.phone_cdp=='http://127.0.0.1:39228':
 subprocess.run(['adb','-d','forward','tcp:39228','localabstract:chrome_devtools_remote'],capture_output=True,check=True,timeout=20)
with sync_playwright() as p:
 phone=p.chromium.connect_over_cdp(args.phone_cdp);a_context=phone.contexts[0]
 a=next((page for page in a_context.pages if page.url.startswith(base+'/')),None)
 if a is None:raise SystemExit('Open the empty Kan test tab on the authorized phone first')
 a.bring_to_front()
 desktop=p.chromium.launch_persistent_context(str(profile),channel='chrome',headless=True)
 b=desktop.pages[0];b.set_default_timeout(30000);a.set_default_timeout(30000)
 try:
  if stage=='setup':
   for index,(context,page,user,pin,float_amount) in enumerate([(a_context,a,f['staffA'],f['pinA'],50000),(desktop,b,f['staffB'],f['pinB'],0)]):
    if not page.url.startswith(base):go(page,'/app/sign-in')
    data=books(page)
    if data['shops']:scope(data)
    else:
     assert not any(data.values()),'Nonempty profile; do not overwrite books'
     assert not any(c['name']=='kan_session' for c in context.cookies(base)),'Existing owner session; do not replace it'
     page.evaluate("""async()=>{for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const key of await caches.keys())await caches.delete(key)}""")
     context.add_cookies([{'name':'kan_session','value':f['sessions'][index],'url':base,'httpOnly':True,'secure':True,'sameSite':'Lax'}])
     go(page,'/app/business/pair?shop='+f['shop']);page.get_by_label('Owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Repeat owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Connect till',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)
    unlock(page,user,pin)
    if page.url.endswith('/shift/open'):
     page.get_by_placeholder('0',exact=True).fill(str(float_amount));page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell')
    quiet(page);page.evaluate('async()=>{await navigator.serviceWorker.ready}')
    for route in ['/sell','/customers','/customers/'+f['customer'],'/more','/more/sales','/shift/close','/pin']:go(page,route)
    data=sync(page,user,pin);scope(data);assert stock(data)==2 and balance(data)==0
   da=sync(a,f['staffA'],f['pinA']);db=sync(b,f['staffB'],f['pinB']);compare(da,db)
   assert len(da['shifts'])==2 and len({s['id'] for s in da['shifts']})==2
   e['android']={'browser':phone.version,'model':adb('getprop','ro.product.model'),'os':adb('getprop','ro.build.version.release'),'metrics':a.evaluate('({width:innerWidth,height:innerHeight,dpr:devicePixelRatio})')}
   e['pc']={'browser':desktop.browser.version if desktop.browser else 'persistent Chrome','os':platform.platform(),'physicalHost':True,'headless':True}
   e['initial']={'stock':stock(da),'balance':balance(da),'shiftIds':[s['id'] for s in da['shifts']]};e['stages']['setup']=True;save()
  elif stage=='commerce':
   assert e['stages'].get('setup'),'Setup is required'
   lost={'blocked':False,'observed':False,'ids':[]}
   def transport(route):
    if route.request.method!='POST':route.continue_();return
    if lost['blocked']:route.abort('failed');return
    response=route.fetch();body=response.json()
    if response.status==200 and body.get('acknowledged') and any(m['table']=='sales' for m in route.request.post_data_json.get('mutations',[])) and not e.get('lostAck'):
     lost.update(blocked=True,observed=True,ids=body['acknowledged']);route.abort('failed')
    else:route.fulfill(response=response)
   a.route('**/api/sync*',transport)
   if not e['stages'].get('cash'):
    wifi=adb('settings','get','global','wifi_on');mobile=adb('settings','get','global','mobile_data');assert wifi in ['0','1'] and mobile in ['0','1']
    try:
     adb('svc','wifi','disable');adb('svc','data','disable');a.wait_for_function('!navigator.onLine',timeout=20000)
     with urllib.request.urlopen(base+'/api/health',timeout=10) as response:assert response.status==200,'PC must have independent internet'
     unlock(a,f['staffA'],f['pinA']);a.wait_for_url('**/sell');cash_a=sale(a,f['staffA'],2)
     assert stock(books(a))==0;assert any(x['synced_at'] is None for x in books(a)['outbox'])
     a.reload(wait_until='domcontentloaded');unlock(a,f['staffA'],f['pinA']);a.wait_for_url('**/sell');assert any(s['id']==cash_a for s in books(a)['sales'])
     unlock(b,f['staffB'],f['pinB']);b.wait_for_url('**/sell');cash_b=sale(b,f['staffB'],1);quiet(b)
     cloud=owner_overview();assert cloud['totals']['sales_total']==5000,'Offline A sale must not be in cloud yet'
     e['offline']={'physicalPhoneNetworkDisabled':True,'receiptPersistedAfterReload':True,'phoneCashSale':cash_a,'pcCashSale':cash_b,'cloudWhilePhoneOffline':5000}
    finally:
     adb('svc','wifi','enable' if wifi=='1' else 'disable');adb('svc','data','enable' if mobile=='1' else 'disable')
    a.wait_for_function('navigator.onLine',timeout=30000)
    end=time.monotonic()+60
    while not lost['observed'] and time.monotonic()<end:
     button=a.get_by_role('button',name='Sync',exact=True)
     if button.count() and button.is_enabled():button.click()
     a.wait_for_timeout(1000)
    assert lost['observed'],'A committed response must be lost for replay evidence'
    pending={x['id'] for x in books(a)['outbox'] if x['synced_at'] is None};assert set(lost['ids']).issubset(pending),'Lost acknowledgement must retain durable IDs'
    e['lostAck']={'serverCommitted':True,'queuedIdsRetained':True,'mutationIds':lost['ids'],'fault':'Dropped committed HTTP response on physical Android via test interceptor'};save()
    lost['blocked']=False
    da=sync(a,f['staffA'],f['pinA']);db=sync(b,f['staffB'],f['pinB']);compare(da,db);assert len(da['sales'])==2 and stock(da)==-1
    e['stages']['cash']=True;save()
   a.unroute('**/api/sync*',transport)
   da=sync(a,f['staffA'],f['pinA']);db=sync(b,f['staffB'],f['pinB']);assert len(da['sales']) in [2,3]
   if not e['stages'].get('credit'):
    unlock(a,f['staffA'],f['pinA']);a.wait_for_url('**/sell');e['creditSale']=sale(a,f['staffA'],1,True);quiet(a);db=sync(b,f['staffB'],f['pinB']);assert stock(db)==-2 and balance(db)==5000;e['stages']['credit']=True;save()
   if not e['stages'].get('collection'):
    unlock(a,f['staffA'],f['pinA']);go(a,'/customers/'+f['customer']);a.get_by_role('button',name='Collect deni',exact=True).click();a.locator('input[inputmode="numeric"]').fill('2000');a.get_by_role('button',name='Collect UGX 2,000',exact=True).click();sync(a,f['staffA'],f['pinA']);db=sync(b,f['staffB'],f['pinB']);assert balance(db)==3000;e['stages']['collection']=True;save()
   if not e['stages'].get('void'):
    unlock(a,f['owner'],f['ownerPin']);go(a,'/more/sales');ordered=sorted(books(a)['sales'],key=lambda row:row['created_at'],reverse=True);index=next(i for i,row in enumerate(ordered) if row['id']==e['creditSale']);card=a.locator('div.space-y-2.p-4 > div.rounded-xl').nth(index);card.get_by_role('button',name='Void',exact=True).click();a.get_by_placeholder('Reason required').fill('Physical sync acceptance credit return');a.get_by_role('button',name='Void sale',exact=True).click()
    da=sync(a,f['owner'],f['ownerPin']);db=sync(b,f['staffB'],f['pinB']);assert next(s for s in da['sales'] if s['id']==e['creditSale'])['status']=='voided';assert stock(db)==-1 and balance(db)==-2000;e['stages']['void']=True;save()
   for label,page,user,pin,counted in [('A',a,f['staffA'],f['pinA'],62000),('B',b,f['staffB'],f['pinB'],5000)]:
    data=books(page);own=next(s for s in data['shifts'] if s['user_id']==user)
    if own['status']!='closed':
     unlock(page,user,pin);go(page,'/shift/close');page.locator('input[inputmode="numeric"]').fill(str(counted));page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();sync(page,user,pin)
   # Closed users unlock to /shift/open; read/pull explicitly without opening a new shift.
   for page,user,pin in [(a,f['staffA'],f['pinA']),(b,f['staffB'],f['pinB'])]:
    sync(page,user,pin)
   da,db=books(a),books(b);compare(da,db)
   assert len(da['sales'])==3 and sum(s['status']=='completed' for s in da['sales'])==2
   assert stock(da)==-1 and balance(da)==-2000
   assert sorted(s['expected_cash'] for s in da['shifts'])==[5000,62000] and all(s['variance']==0 and s['status']=='closed' for s in da['shifts'])
   e['final']={'sales':[{k:s[k] for k in ['id','status','total','shift_id']} for s in da['sales']],'stock':stock(da),'balance':balance(da),'shifts':da['shifts'],'cloudTotals':owner_overview()['totals']};e['stages']['commerce']=True;save()
  elif stage=='access':
   assert e['stages'].get('commerce'),'Reconcile commerce before access tests'
   def owner_staff():
    # The fresh query bypasses the pre-update offline HTML while keeping books.
    go(a,'/pin?acceptance=staff-access');a.get_by_label('Till user',exact=True).select_option(f['owner'])
    for digit in f['ownerPin']:a.get_by_role('button',name=digit,exact=True).click()
    a.wait_for_url(re.compile(r'.*/(sell|shift/open)$'))
    if a.url.endswith('/shift/open'):a.get_by_role('link',name='More tools',exact=True).click()
    else:a.get_by_role('link',name='More',exact=True).click()
    a.get_by_role('button',name='Users & PINs',exact=True).click();a.wait_for_url('**/settings/users',timeout=60000);expect(a.get_by_role('heading',name='Users & PINs',exact=True)).to_be_visible(timeout=30000);expect(a.get_by_role('heading',name='Physical B',exact=True)).to_be_visible(timeout=30000)
   def target_card():return a.locator('section').filter(has=a.get_by_role('heading',name='Physical B',exact=True))
   def bad_sync(page,pin,mutations=None):
    return page.evaluate("""async args=>{const r=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('duuka_device_token')},body:JSON.stringify({actor:{id:args.id,pin:args.pin},mutations:args.mutations||[]})});const data=await r.json();return {status:r.status,acknowledged:Object.hasOwn(data,'acknowledged')}}""",{'id':f['staffB'],'pin':pin,'mutations':mutations})
   access=e.setdefault('access',{})
   if not access.get('reset'):
    desktop.set_offline(True);unlock(b,f['staffB'],f['pinB']);assert b.evaluate("localStorage.getItem('duuka_user_id')")==f['staffB']
    owner_staff();target_card().get_by_role('button',name='Edit / reset PIN',exact=True).click();a.get_by_label('New PIN',exact=True).fill(f['resetPinB']);a.get_by_role('button',name='Save PIN user',exact=True).click();expect(a.get_by_role('heading',name='Edit PIN user',exact=True)).to_have_count(0,timeout=30000)
    unlock(b,f['staffB'],f['pinB']);assert b.evaluate("localStorage.getItem('duuka_user_id')")==f['staffB'];access['cachedOldPinWhileDisconnected']=True;access['reset']=True;save()
   if not access.get('oldPinDeniedAfterRefresh'):
    desktop.set_offline(False);b.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    b.wait_for_function("()=>localStorage.getItem('duuka_user_id')===null",timeout=60000)
    go(b,'/pin');b.get_by_label('Till user',exact=True).select_option(f['staffB'])
    for digit in f['pinB']:b.get_by_role('button',name=digit,exact=True).click()
    expect(b.get_by_text(re.compile('Wrong PIN'))).to_be_visible()
    for digit in f['resetPinB']:b.get_by_role('button',name=digit,exact=True).click()
    b.wait_for_url('**/shift/open');assert bad_sync(b,f['pinB'])=={'status':401,'acknowledged':False}
    access['oldPinDeniedAfterRefresh']=True;save()
   if not access.get('disabled'):
    desktop.set_offline(True);unlock(b,f['staffB'],f['resetPinB'])
    if b.url.endswith('/shift/open'):
     b.get_by_placeholder('0',exact=True).fill('0');b.get_by_role('button',name='Open till',exact=True).click();b.wait_for_url('**/sell')
    pending=next(row for row in books(b)['shifts'] if row['user_id']==f['staffB'] and row['status']=='open');access['pendingShift']=pending['id'];access['pendingIds']=[row['id'] for row in books(b)['outbox'] if row['synced_at'] is None]
    owner_staff();a.get_by_role('button',name='Disable Physical B',exact=True).click();expect(target_card().get_by_text(re.compile('Disabled'))).to_be_visible(timeout=30000);access['disabled']=True;save()
   denied=[]
   b.on('response',lambda response:denied.append(response.status) if '/api/sync' in response.url and response.request.method=='POST' else None)
   desktop.set_offline(False);b.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
   b.wait_for_function("""async id=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const u=await new Promise(resolve=>{const r=d.transaction('users').objectStore('users').get(id);r.onsuccess=()=>resolve(r.result)});d.close();return u?.active===false;}""",arg=f['staffB'],timeout=60000)
   rows=[row for row in books(b)['outbox'] if row['synced_at'] is None];assert set(access['pendingIds']).issubset({row['id'] for row in rows})
   mutations=[{key:json.loads(row['payload']) if key=='payload' else row[key] for key in ['id','table','row_id','op','payload']} for row in rows]
   assert bad_sync(b,f['resetPinB'],mutations)=={'status':401,'acknowledged':False}
   missing=a.evaluate("""async id=>{const r=await fetch('/api/sync',{headers:{Authorization:'Bearer '+localStorage.getItem('duuka_device_token')}});const data=await r.json();return !data.rows.shifts.some(c=>c.id===id);} """,access['pendingShift']);assert missing
   go(b,'/pin');expect(b.get_by_label('Till user',exact=True).locator('option',has_text='Physical B')).to_have_count(0)
   access['disabledProofDenied']=True;access['pendingWorkRetained']=True;save()
   owner_staff();target_card().get_by_role('button',name='Enable with new PIN',exact=True).click();a.get_by_label('New PIN',exact=True).fill(f['enablePinB']);a.get_by_role('button',name='Save PIN user',exact=True).click();expect(a.get_by_role('heading',name='Edit PIN user',exact=True)).to_have_count(0,timeout=30000)
   b.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
   b.wait_for_function("""async id=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});const u=await new Promise(resolve=>{const r=d.transaction('users').objectStore('users').get(id);r.onsuccess=()=>resolve(r.result)});d.close();return u?.active===true;}""",arg=f['staffB'],timeout=60000)
   sync(b,f['staffB'],f['enablePinB']);assert all(row['synced_at'] is not None for row in books(b)['outbox'])
   go(b,'/shift/close');b.locator('input[inputmode="numeric"]').fill('0');b.get_by_role('button',name='Close till',exact=True).click();expect(b.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();sync(b,f['staffB'],f['enablePinB'])
   sync(a,f['owner'],f['ownerPin']);retained=next(row for row in books(a)['shifts'] if row['id']==access['pendingShift']);assert retained['status']=='closed' and retained['expected_cash']==0 and retained['variance']==0;assert stock(books(a))==-1 and balance(books(a))==-2000
   access['retainedWorkAcknowledgedAfterEnable']=True;access['desktopOfflineMethod']='Chrome network disconnection on the physical PC';e['stages']['access']=True;save()
   probe_id=str(uuid.uuid4())
   denied=a.evaluate("""async args=>{const r=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+localStorage.getItem('duuka_device_token')},body:JSON.stringify({actor:{id:args.owner,pin:args.pin},mutations:[{id:args.id,table:'customers',row_id:args.id,op:'insert',payload:{id:args.id,shop_id:args.foreign,name:'Isolation probe',phone:'',notes:'',balance:0}}]})});const body=await r.json();return {status:r.status,ack:Object.hasOwn(body,'acknowledged')}}""",{'owner':f['owner'],'pin':f['ownerPin'],'id':probe_id,'foreign':f['control']['shop']})
   assert denied=={'status':403,'ack':False}
   scoped=a.evaluate("""async args=>{const r=await fetch('/api/sync?shop='+args.foreign,{headers:{Authorization:'Bearer '+localStorage.getItem('duuka_device_token')}});const body=await r.json();return body.shop_id===args.expected&&body.rows.shops.every(s=>s.id===args.expected)&&body.rows.products.every(p=>p.shop_id===args.expected)}""",{'foreign':f['control']['shop'],'expected':f['shop']});assert scoped
   assert a.evaluate("localStorage.getItem('duuka_paired_shop_id')")==f['shop'] and b.evaluate("localStorage.getItem('duuka_paired_shop_id')")==f['shop']
   go(a,'/stock');expect(a.get_by_text('-1 pc',exact=True)).to_be_visible();expect(a.get_by_role('heading',name='Low stock (1)',exact=True)).to_be_visible();a.screenshot(path=str(temp/f"kan-step08-phone-stock-{f['run']}.png"),full_page=True)
   e['isolation']={'foreignWriteDenied':True,'foreignReadScopedToOwnBranch':True,'bothTillBindingsUnchanged':True};e['negativeStockWarningVisible']=True;save()
  elif stage=='cleanup':
   assert e['stages'].get('commerce') and e['stages'].get('access') and e.get('isolation'),'Complete the physical evidence before removing books'
   data=sync(a,f['owner'],f['ownerPin']);scope(data)
   # Close a no-sale owner shift left by interrupted navigation experiments.
   # Never change or silently remove a money-bearing/open merchant shift.
   for shift in [row for row in data['shifts'] if row['status']=='open']:
    assert shift['user_id']==f['owner'] and shift['opening_float']==0
    assert not any(row.get('shift_id')==shift['id'] for table in ['sales','cash_movements'] for row in data[table])
    a.get_by_role('link',name='More',exact=True).click();a.get_by_role('button',name='Close till',exact=True).click();a.locator('input[inputmode="numeric"]').fill('0');a.get_by_role('button',name='Close till',exact=True).click();expect(a.get_by_role('heading',name='Till closed',exact=True)).to_be_visible();sync(a,f['owner'],f['ownerPin'])
   da=sync(a,f['owner'],f['ownerPin']);db=sync(b,f['staffB'],f['enablePinB']);compare(da,db)
   assert all(row['status']=='closed' and row['variance']==0 for row in da['shifts'])
   assert sum(row['expected_cash'] for row in da['shifts'])==67000 and stock(da)==-1 and balance(da)==-2000
   e['reconciledAfterAccess']={'shifts':da['shifts'],'stock':stock(da),'balance':balance(da)};save()
   for context,page in [(a_context,a),(desktop,b)]:
    for other in context.pages:
     if other!=page and other.url.startswith(base+'/'):go(other,'/api/health')
    go(page,'/api/health') # Inert same-origin document closes the app's DB connections.
    data=books(page);scope(data);assert all(row['synced_at'] is not None for row in data['outbox']),'Never delete pending work to satisfy acceptance'
    for name in ['products','customers','sales','shifts','stock_movements','deni_ledger','cash_movements']:
     assert all(row['shop_id']==f['shop'] for row in data[name]),'Other books must be preserved'
    assert all(row['business_id']==f['business'] for row in data['users'])
    cookie=next((value for value in context.cookies(base) if value['name']=='kan_session'),None)
    assert cookie is None or cookie['value'] in f['sessions'],'Unexpected owner account; leave it untouched'
    page.evaluate("""async()=>{for(const key of Object.keys(localStorage))if(key.startsWith('duuka_')||key.startsWith('kan_pair'))localStorage.removeItem(key);await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase('duuka');r.onsuccess=resolve;r.onerror=()=>reject(r.error);r.onblocked=()=>reject(new Error('App database still open; preserve books and retry'))});}""")
    if cookie:context.clear_cookies(name='kan_session',domain=cookie['domain'])
    assert not any(books(page).values()),'Fixture books were not removed'
   go(a,'/');e['stages']['localCleanup']=True;e['completedAtUtc']=datetime.datetime.now(datetime.timezone.utc).isoformat();save()
 except Exception as error:
  message=traceback.format_exc()
  for key in ['ownerPin','pinA','pinB','resetPinB','enablePinB']:
   message=message.replace(f[key],'[redacted test PIN]')
  for value in f['sessions']:message=message.replace(value,'[redacted test session]')
  print(message,flush=True);print(json.dumps({'stage':stage,'failed':True,'fixtureRetained':True}),flush=True);raise SystemExit(1)
 finally:desktop.close()
if stage=='cleanup' and e['stages'].get('localCleanup'):
 resolved=profile.resolve()
 assert resolved.parent==temp and resolved.name==f"kan-step08-pc-{f['run']}", 'Refuse cleanup outside the generated TEMP profile'
 if resolved.exists():shutil.rmtree(resolved)
 print(json.dumps({'generatedPcProfileRemoved':True,'phoneOtherOriginsUntouched':True}),flush=True)
