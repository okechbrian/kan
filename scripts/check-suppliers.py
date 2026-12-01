"""Supplier ledger bills, external payments, exact correction, replay and cloud recovery."""
import argparse,base64,json,os,re,struct,tempfile,time,traceback,uuid,zlib
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--base',default='http://localhost:3100');parser.add_argument('--fixture',help='Private Step 15 manifest for isolated real HTTP');args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_SUPPLIER_FIXTURE')!='1':raise SystemExit('Explicit supplier fixture opt-in required')
f=json.loads(Path(args.fixture).read_text()) if live else {'run':str(uuid.uuid4()),'ownerPin':'5678','managerPin':'678901','attendantPin':'789012'}
def go(page,path):page.goto(base+path,wait_until='networkidle',timeout=60000)
def books(page):return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of d.objectStoreNames)out[name]=await new Promise(resolve=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)});d.close();return out;}""")
def unlock(page,kind='owner'):
 go(page,'/pin');expect(page.get_by_role('button',name='5',exact=True)).to_be_visible()
 if page.get_by_label('Till user',exact=True).count():page.get_by_label('Till user',exact=True).select_option(f[kind])
 for digit in f[kind+'Pin']:page.get_by_role('button',name=digit,exact=True).click()
 page.wait_for_url(re.compile(r'.*/(sell|shift/open)$'))

def connect(page):
 go(page,'/app/business/pair?shop='+f['shop']);expect(page.get_by_label('Owner PIN',exact=True)).to_be_visible()
 for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill(f['ownerPin'])
 page.get_by_role('button',name='Connect till',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)

def prepare(page):
 go(page,'/setup');page.get_by_role('button',name='Create new shop',exact=True).click();page.get_by_placeholder('Your name',exact=True).fill('Supplier owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Supplier home');page.get_by_placeholder('Owner PIN (4-6 digits)').fill(f['ownerPin']);page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till',exact=True).click()
 data=books(page);f['owner']=data['users'][0]['id'];f['shop']=data['shops'][0]['id'];f['business']=data['shops'][0]['business_id'];f['source']='other-branch'
 page.evaluate("f=>{localStorage.setItem('duuka_device_token','isolated-supplier-device');localStorage.setItem('duuka_paired_shop_id',f.shop)}",f)
 model={'suppliers':[{'id':'other-supplier','shop_id':f['source'],'name':'Other branch supplier','phone':'','balance':0,'ledger_revision':0}],'entries':[],'commands':{},'posts':0,'lost':False,'status':200,'failRead':False,'failedAfterAck':False}
 def api(route):
  from urllib.parse import urlparse,parse_qs
  if route.request.method=='GET':
   if model['failRead']:model['failRead']=False;return route.fulfill(status=503,json={'error':'platform_temporarily_unavailable'})
   if model['status']!=200:return route.fulfill(status=model['status'],json={'error':'owner_session_required'})
   q=parse_qs(urlparse(route.request.url).query);shop=q.get('shop',[f['shop']])[0];selected=q.get('supplier',[''])[0];search=q.get('q',[''])[0].lower();rows=[s for s in model['suppliers'] if s['shop_id']==shop];picked=next((s for s in rows if s['id']==selected),None)
   return route.fulfill(json={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Supplier home'},{'id':f['source'],'name':'Other branch'}],'suppliers':[s for s in rows if search in s['name'].lower()],'selected':picked,'entries':list(reversed([{**e,'reversed':any(r.get('reversal_of')==e['id'] for r in model['entries'])} for e in model['entries'] if e['supplier_id']==selected])),'next':None,'moreSuppliers':False,'legacyCount':1,'totals':{'payable':sum(s['balance'] for s in rows)}})
  body=route.request.post_data_json;model['posts']+=1;action=body['action'];id=body['id'];supplier=next((s for s in model['suppliers'] if s['id']==body['supplierId']),None)
  if id in model['commands']:
   if not model['failedAfterAck']:model['failRead']=True;model['failedAfterAck']=True
   return route.fulfill(json={**model['commands'][id],'replayed':True})
  if action=='create':
   supplier={'id':id,'shop_id':body['shopId'],'name':body['name'],'phone':body['phone'],'balance':0,'ledger_revision':0};model['suppliers'].append(supplier)
  elif action=='edit':supplier.update(name=body['name'],phone=body['phone'],ledger_revision=supplier['ledger_revision']+1)
  else:
   original=next((e for e in model['entries'] if e['id']==body['entryId']),None) if action=='reverse' else None;delta=-original['amount'] if original else body['amount']*(-1 if action=='payment' else 1)
   if supplier['balance']+delta<0:return route.fulfill(status=409,json={'error':'payment_exceeds_supplier_balance'})
   supplier['balance']+=delta;supplier['ledger_revision']+=1;model['entries'].append({'id':id,'supplier_id':supplier['id'],'kind':'reversal' if original else action,'amount':delta,'reference':body['entryId'] if original else body['reference'],'note':body['note'],'occurred_on':body['occurredOn'],'created_at':'2026-12-01T10:00:00.000Z','user_id':f['owner'],'reversal_of':original['id'] if original else None})
  result={'supplierId':supplier['id'],'entryId':None if action in ['create','edit'] else id,'replayed':False};model['commands'][id]=result
  if action=='bill' and not model['lost']:model['lost']=True;return route.abort('failed')
  return route.fulfill(json=result)
 page.context.route('**/api/platform/suppliers*',api);return model

def recovered_read(page,name):
 page.wait_for_function("()=>document.querySelector('[data-testid=\"supplier-balance\"]')||[...document.querySelectorAll('[role=\"status\"]')].some(e=>e.textContent.includes('The cloud refresh failed'))",timeout=70000 if live else 30000)
 if not page.get_by_test_id('supplier-balance').count():
  expect(page.get_by_role('status').filter(has_text='recorded')).to_be_visible();expect(page.get_by_role('button',name='Retry saved supplier request',exact=True)).to_have_count(0);page.get_by_role('button',name='Refresh supplier books',exact=True).click();page.get_by_role('button',name=re.compile(name)).click();print(json.dumps({'confirmed_write_failed_refresh_recovered':True}),flush=True)

def entry(page,kind,amount,reference):
 page.get_by_role('combobox',name=re.compile('^Entry type')).select_option(kind);page.get_by_label('Amount (UGX)',exact=True).fill(str(amount));page.get_by_label('Bill / payment reference',exact=True).fill(reference);page.get_by_role('button',name='Record supplier entry',exact=True).click()

def run():
 expect.set_options(timeout=60000 if live else 20000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel':'chrome'}))
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(60000 if live else 30000);errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
    if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);connect(page);model=None
    else:
     context.route('**/api/pair/create',lambda route:route.fulfill(status=503,json={'error':'isolated supplier fixture'}));context.route('**/api/sync*',lambda route:route.fulfill(status=503,json={'error':'isolated supplier fixture'}));model=prepare(page)
    unlock(page);before=books(page);identity=page.evaluate("({...localStorage})");go(page,'/app/purchases');expect(page.get_by_role('heading',name='Supplier ledger',exact=True)).to_be_visible();expect(page.get_by_role('button',name='Add supplier',exact=True)).to_be_enabled();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Supplier name',exact=True).fill('Workflow wholesaler');page.get_by_label('Supplier phone (optional)',exact=True).fill('0700000000');page.get_by_role('button',name='Add supplier',exact=True).click();recovered_read(page,'Workflow wholesaler');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 0')
    page.get_by_text('Edit supplier contact',exact=True).click();page.get_by_label('Updated supplier name',exact=True).fill('Workflow wholesaler renamed');page.get_by_label('Updated supplier phone',exact=True).fill('0711111111');page.get_by_role('button',name='Save supplier contact',exact=True).click();expect(page.get_by_role('region',name='Selected supplier account').get_by_role('heading',name='Workflow wholesaler renamed',exact=True)).to_be_visible()
    if live:
     lost={'done':False}
     def drop(route):
      if route.request.method=='POST' and route.request.post_data_json.get('action')=='bill' and not lost['done']:
       response=route.fetch();assert response.status==200;lost['done']=True;return route.abort('failed')
      route.continue_()
     context.route('**/api/platform/suppliers*',drop)
    entry(page,'bill',50000,'INV-UI');expect(page.get_by_role('status').filter(has_text='response was lost')).to_be_visible();expect(page.get_by_role('region',name='Recover supplier request')).to_be_visible();go(page,'/app/purchases');expect(page.get_by_role('button',name='Retry saved supplier request',exact=True)).to_be_visible();saved=page.evaluate("Object.entries(sessionStorage).filter(([k])=>k.startsWith('kan_supplier_command_')).map(([k,v])=>JSON.parse(v))");assert len(saved)==1 and 'actor' not in saved[0] and 'pin' not in saved[0];page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Retry saved supplier request',exact=True).click();recovered_read(page,'Workflow wholesaler renamed');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 50,000');expect(page.get_by_test_id('supplier-entry')).to_have_count(1)
    entry(page,'bill',15000,'INV-SECOND');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 65,000');entry(page,'payment',20000,'PAY-UI');expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 45,000');entry(page,'payment',45001,'PAY-TOO-MUCH');expect(page.get_by_role('status').filter(has_text='supplier balance negative')).to_be_visible();expect(page.get_by_test_id('supplier-entry')).to_have_count(3)
    page.get_by_label('Entry note / reversal reason',exact=True).fill('Correct the original posting');page.get_by_role('button',name='Reverse INV-UI',exact=True).click();expect(page.get_by_role('status').filter(has_text='supplier balance negative')).to_be_visible();expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 45,000');page.get_by_role('button',name='Reverse PAY-UI',exact=True).click();expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 65,000');page.get_by_label('Entry note / reversal reason',exact=True).fill('Incorrect bill, original goods unchanged');page.get_by_role('button',name='Reverse INV-UI',exact=True).click();expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 15,000');expect(page.get_by_test_id('supplier-entry')).to_have_count(5)
    context.set_offline(True);posts=model['posts'] if model else None;entry(page,'bill',1000,'OFFLINE-NOT-POSTED');expect(page.get_by_role('status').filter(has_text='Internet is required')).to_be_visible();expect(page.get_by_test_id('supplier-entry')).to_have_count(5)
    if model:assert model['posts']==posts
    context.set_offline(False);page.get_by_role('combobox',name=re.compile('^Supplier branch')).select_option(f['source']);expect(page.get_by_test_id('supplier-total')).to_have_text('Branch payable UGX 0');expect(page.get_by_role('button',name=re.compile('Other branch supplier'))).to_be_visible();page.get_by_role('combobox',name=re.compile('^Supplier branch')).select_option(f['shop']);expect(page.get_by_test_id('supplier-total')).to_have_text('Branch payable UGX 15,000');page.get_by_role('button',name=re.compile('Workflow wholesaler renamed')).click();expect(page.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 15,000')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step15-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step15-full-{width}.png'),full_page=True);page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step15-scrolled-{width}.png'))
    after=books(page);assert {k:after[k] for k in before if k not in ['devices']}=={k:before[k] for k in before if k not in ['devices']};storage=page.evaluate('({...localStorage})');assert {k:v for k,v in storage.items() if k!='duuka_sync_cursor'}=={k:v for k,v in identity.items() if k!='duuka_sync_cursor'}, 'Unexpected storage key changes: '+', '.join(k for k in set(storage)|set(identity) if k!='duuka_sync_cursor' and storage.get(k)!=identity.get(k))
    if live:
     ids=page.get_by_test_id('supplier-entry').all_text_contents();replica=browser.new_context();replica.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);remote=replica.new_page();connect(remote);unlock(remote);go(remote,'/app/purchases');remote.get_by_role('button',name=re.compile('Workflow wholesaler renamed')).click();expect(remote.get_by_test_id('supplier-balance')).to_have_text('Outstanding UGX 15,000');expect(remote.get_by_test_id('supplier-entry')).to_have_count(5);assert remote.get_by_test_id('supplier-entry').all_text_contents()==ids;replica.close()
    else:
     model['status']=401;page.get_by_role('button',name='Refresh supplier books',exact=True).click();expect(page.get_by_text('Sign in to the correct owner account, connect this till and unlock as owner, then refresh supplier books. No entry is posted while this page is unavailable.',exact=True)).to_be_visible();expect(page.get_by_test_id('supplier-balance')).to_have_count(0)
    assert not errors,errors;context.close();print(json.dumps({'supplierWidthPassed':width,'transport':'real HTTP' if live else 'mocked HTTP + real till isolation'}),flush=True)
   print(json.dumps({'suppliers':'passed','lost_bill_response_reload_replay':True,'bills':65000,'external_payment':20000,'exact_payment_and_bill_reversals':True,'balance':15000,'offline_post_denied':True,'till_books_and_binding':'unchanged','cloud_recovery':live,'seven_shop_days':'pending','resend':'pending'}),flush=True)
  finally:browser.close()
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
