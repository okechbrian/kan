"""PIN staff roles, offline sale, reset/disable and paired API failure preservation."""
import argparse,json,os,re
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base',default='http://localhost:3115')
args=parser.parse_args()
with sync_playwright() as p:
 options={'headless':True}
 if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
 else:options['channel']='chrome'
 browser=p.chromium.launch(**options)
 try:
  for width in [360,1440]:
   context=browser.new_context(viewport={'width':width,'height':900})
   context.route('**/api/pair/create',lambda r:r.fulfill(status=503,content_type='application/json',body='{"error":"test cloud unavailable"}'))
   context.route('**/api/sync*',lambda r:r.fulfill(status=503,content_type='application/json',body='{"error":"test sync unavailable"}'))
   page=context.new_page();errors=[]
   page.on('pageerror',lambda e:errors.append(str(e)))
   def go(path):page.goto(args.base+path,wait_until='networkidle')
   def books():return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of ['shops','users','products','sales','shifts','outbox','staff_sign_ins'])out[name]=await new Promise((resolve,reject)=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});d.close();return out;}""")
   def digits(pin):
    for digit in pin:page.get_by_role('button',name=digit,exact=True).click()
   def unlock(user_id,pin):
    go('/pin');page.get_by_label('Till user',exact=True).select_option(user_id);digits(pin)
   def open_till():
    page.wait_for_url('**/shift/open');page.get_by_placeholder('0',exact=True).fill('0');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell')
   def sale(qty):
    page.get_by_role('button',name=re.compile('Staff Sugar')).first.click()
    for _ in range(qty-1):page.get_by_role('button',name='Increase Staff Sugar',exact=True).click()
    page.get_by_role('button',name=f'Charge UGX {qty*5000:,}',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click()
    expect(page.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
   go('/setup');page.get_by_role('button',name='Create new shop',exact=True).click()
   page.get_by_placeholder('Your name',exact=True).fill('Staff Owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Staff Test Shop');page.get_by_placeholder('Owner PIN (4-6 digits)').fill('1234')
   page.get_by_role('button',name='Create shop',exact=True).click();expect(page.get_by_text('Shop created',exact=True)).to_be_visible();page.get_by_role('button',name='Continue to till').click();digits('1234');page.wait_for_url('**/shift/open');page.get_by_role('link',name='More tools',exact=True).click();page.get_by_role('button',name='Users & PINs',exact=True).click();expect(page.get_by_role('heading',name='Users & PINs',exact=True)).to_be_visible();page.get_by_role('link',name='Back to till',exact=True).click();page.get_by_role('link',name='Sell',exact=True).click();open_till()
   go('/app/products');page.get_by_label('Product name',exact=True).fill('Staff Sugar');page.get_by_label('Buy (UGX)',exact=True).fill('4000');page.get_by_label('Sell (UGX)',exact=True).fill('5000');page.get_by_label('Opening qty',exact=True).fill('20');page.get_by_role('button',name='Save product',exact=True).click();expect(page.get_by_text('Product added.',exact=True)).to_be_visible()
   go('/sell');sale(1)
   go('/settings/users')
   for name,role,pin in [('Amina','attendant','567890'),('Kojo','manager','678901')]:
    page.get_by_role('button',name='Add PIN user',exact=True).click();page.get_by_label('Name',exact=True).fill(name);page.get_by_role('combobox').select_option(role);page.get_by_label('PIN',exact=True).fill(pin);page.get_by_role('button',name='Save PIN user',exact=True).click();expect(page.get_by_role('heading',name=name,exact=True)).to_be_visible()
   data=books();owner_id=next(u['id'] for u in data['users'] if u['role']=='owner');attendant_id=next(u['id'] for u in data['users'] if u['name']=='Amina');manager_id=next(u['id'] for u in data['users'] if u['name']=='Kojo')
   assert all(u['business_id']==data['shops'][0]['business_id'] for u in data['users'])
   assert page.get_by_label('Email',exact=True).count()==0
   page.evaluate('async()=>{await navigator.serviceWorker.ready}')
   for path in ['/stock','/stock/receive','/more','/app/reports','/app/staff','/app/billing','/pin']:go(path)
   context.set_offline(True);page.get_by_label('Till user',exact=True).select_option(attendant_id);digits('567890');open_till();sale(2)
   go('/more');expect(page.get_by_role('heading',name='Profit estimate',exact=True)).to_have_count(0);expect(page.get_by_text('UGX 15,000',exact=True)).to_have_count(0)
   page.get_by_role('button',name='Lock till',exact=True).click();page.wait_for_url('**/pin')
   activity=[row for row in books()['staff_sign_ins'] if row['user_id']==attendant_id]
   assert sorted(row['kind'] for row in activity)==['login','logout'],activity
   login,logout=sorted(activity,key=lambda row:row['kind'])
   assert login['id'].removesuffix(':login')==logout['id'].removesuffix(':logout'), activity
   go('/app/reports');expect(page.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible()
   unlock(manager_id,'678901');open_till();go('/stock');expect(page.get_by_role('link',name='Receive',exact=True)).to_be_visible();go('/stock/receive');expect(page.get_by_text('Receive goods',exact=True)).to_be_visible();go('/app/reports');expect(page.get_by_role('heading',name='Analytics & 12 reports',exact=True)).to_be_visible()
   go('/app/staff');expect(page.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible();go('/app/billing');expect(page.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible()
   context.set_offline(False);unlock(owner_id,'1234');page.wait_for_url('**/sell');go('/settings/users')
   card=page.locator('section').filter(has=page.get_by_role('heading',name='Amina',exact=True));card.get_by_role('button',name='Edit / reset PIN',exact=True).click();page.get_by_label('New PIN',exact=True).fill('876543');page.get_by_role('button',name='Save PIN user',exact=True).click();expect(page.get_by_role('heading',name='Edit PIN user',exact=True)).to_have_count(0)
   unlock(attendant_id,'567890');expect(page.get_by_text(re.compile('Wrong PIN'))).to_be_visible();digits('876543');page.wait_for_url('**/sell')
   unlock(owner_id,'1234');page.wait_for_url('**/sell');go('/settings/users');page.get_by_role('button',name='Disable Amina',exact=True).click();expect(page.locator('section').filter(has=page.get_by_role('heading',name='Amina',exact=True)).get_by_text('attendant \u00b7 Disabled',exact=True)).to_be_visible()
   go('/pin');expect(page.get_by_label('Till user').locator('option',has_text='Amina')).to_have_count(0);page.get_by_label('Till user').select_option(owner_id);digits('1234');page.wait_for_url('**/sell')
   backend=books();before=len(backend['outbox']);state={'fail':True}
   def api(route):
    body=route.request.post_data_json;assert body['actor']=={'id':owner_id,'pin':'1234'}
    if body['action']=='update':
     if state['fail']:state['fail']=False;route.fulfill(status=503,content_type='application/json',body='{"error":"Test connection unavailable"}');return
     user=next(u for u in backend['users'] if u['id']==body['id']);assert body['expectedVersion']==user['server_updated_at'];user['active']=False
    route.fulfill(status=200,content_type='application/json',body=json.dumps({'ok':True,'users':backend['users'],'shop_id':backend['shops'][0]['id'],'business_id':backend['shops'][0]['business_id']}))
   context.route('**/api/till/staff',api);page.evaluate("localStorage.setItem('duuka_device_token','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')")
   unlock(owner_id,'1234');page.wait_for_url('**/sell');page.get_by_role('link',name='More',exact=True).click();page.get_by_role('button',name='Users & PINs',exact=True).click();page.get_by_role('button',name='Disable Kojo',exact=True).click();expect(page.get_by_text('Test connection unavailable',exact=True)).to_be_visible();assert next(u for u in books()['users'] if u['id']==manager_id)['active']
   page.get_by_role('button',name='Disable Kojo',exact=True).click();expect(page.locator('section').filter(has=page.get_by_role('heading',name='Kojo',exact=True)).get_by_text('manager \u00b7 Disabled',exact=True)).to_be_visible()
   final=books();assert len(final['outbox'])==before;assert next(p for p in final['products'] if p['name']=='Staff Sugar')['stock_qty']==17
   assert not errors,errors;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
   assert all('"pin":' not in json.dumps(json.loads(e['payload'])) for e in final['outbox']);context.close()
  print(json.dumps({'staff_ui':'passed','widths':[360,1440],'offline_attendant_sale':'passed','manager_stock_access':'passed','owner_only_admin':'passed','reset_disable':'passed','failed_paired_change_preserved':'passed','external_writes':False}))
 finally:browser.close()
