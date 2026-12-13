"""Owner cloud branch selection preserves the local till and handles access/network states."""
import argparse,json,os,re
from pathlib import Path
from playwright.sync_api import sync_playwright,expect

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base',default='http://localhost:3115')
parser.add_argument("--smes", action="store_true", help="Verify SME credit sale and branch reporting isolation")
args=parser.parse_args()
widths = [360] if args.smes else [360, 390, 1440]
with sync_playwright() as p:
 options={'headless':True}
 if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
 else:options['channel']='chrome'
 browser=p.chromium.launch(**options)
 try:
  for width in widths:
   context=browser.new_context(viewport={'width':width,'height':844})
   context.route('**/api/pair/create',lambda r:r.fulfill(status=503,content_type='application/json',body='{}'))
   context.route('**/api/sync*',lambda r:r.fulfill(status=503,content_type='application/json',body='{}'))
   page=context.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
   page.goto(args.base+'/setup',wait_until='networkidle');page.get_by_role('button',name='Create new shop',exact=True).click()
   page.get_by_placeholder('Your name',exact=True).fill('Overview Owner');page.get_by_placeholder('Shop name (e.g. Entebbe Main)').fill('Fixed local till');page.get_by_placeholder('Owner PIN (4-6 digits)').fill('1234')
   page.get_by_role('button',name='Create shop',exact=True).click();page.get_by_role('button',name='Continue to till').click()
   for digit in '1234':page.get_by_role('button',name=digit,exact=True).click()
   page.wait_for_url('**/shift/open');page.get_by_placeholder('0',exact=True).fill('50000');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell')
   def books():return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const out={};for(const name of ['shops','users','products','sales','shifts','outbox','customers','deni_ledger','tenders'])out[name]=await new Promise((resolve,reject)=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});d.close();return out;}""")
   if args.smes:
    page.goto(args.base + "/app/verticals", wait_until="networkidle")
    page.get_by_role("button", name="SMEs", exact=True).click()
    expect(page.get_by_text("Stock item A", exact=True)).to_be_visible()
    assert page.evaluate("localStorage.getItem('kan_vertical')") == "smes"

    page.goto(args.base + "/app/products", wait_until="networkidle")
    for label, value in [("Product name", "SME stock item"), ("Buy (UGX)", "2500"), ("Sell (UGX)", "5000"), ("Opening qty", "8")]:
     page.get_by_label(label, exact=True).fill(value)
    page.get_by_role("button", name="Save product", exact=True).click()
    expect(page.get_by_text("Product added.", exact=True)).to_be_visible()

    page.evaluate("async () => { await navigator.serviceWorker.ready; }")
    page.goto(args.base + "/sell", wait_until="networkidle")
    context.set_offline(True)
    page.get_by_role("button", name=re.compile("SME stock item")).first.click()
    page.get_by_role("button", name="Charge UGX 5,000", exact=True).click()
    page.get_by_role("button", name="Credit", exact=True).click()
    expect(page.get_by_role("button", name="Put on deni", exact=True)).to_be_disabled()
    page.get_by_role("button", name="Pick customer for credit", exact=True).click()
    page.get_by_role("button", name="+ New customer", exact=True).click()
    page.get_by_placeholder("Name *", exact=True).fill("SME account customer")
    page.get_by_role("button", name="Create & select", exact=True).click()
    page.get_by_role("button", name="Put on deni", exact=True).click()
    expect(page.get_by_text("Sold", exact=True)).to_be_visible()
    local = books()
    shop_id = local["shops"][0]["id"]
    assert local["products"][0]["stock_qty"] == 7 and local["customers"][0]["balance"] == 5000
    assert local["sales"][0]["shop_id"] == shop_id == local["customers"][0]["shop_id"]
    assert len(local["deni_ledger"]) == 1 and local["deni_ledger"][0]["amount"] == 5000
    assert len(local["tenders"]) == 1 and local["tenders"][0]["method"] == "credit"
    assert any(row["table"] == "sales" and row["row_id"] == local["sales"][0]["id"] and row["synced_at"] is None
               for row in local["outbox"])
    context.set_offline(False)
   before=books();page.evaluate("""localStorage.setItem('duuka_device_token','overview-test-device');localStorage.setItem('duuka_paired_shop_id',localStorage.getItem('duuka_shop_id'))""")
   identity=page.evaluate('JSON.stringify({...localStorage})')
   branches=[{'id':'a','name':'Entebbe Main','sales_total':15000,'sale_count':2,'cash':10000,'mtn_momo':3000,'airtel_money':2000,'credit':0,'open_shifts':1},{'id':'b','name':'Kiwafu','sales_total':7000,'sale_count':1,'cash':0,'mtn_momo':0,'airtel_money':0,'credit':7000,'open_shifts':1},{'id':'c','name':'Empty branch','sales_total':0,'sale_count':0,'cash':0,'mtn_momo':0,'airtel_money':0,'credit':0,'open_shifts':0}]
   state={'status':200,'empty':False};requests=[]
   def api(route):
    selected=route.request.url.split('?shop=')[-1] if '?shop=' in route.request.url else None;requests.append(selected)
    if state['status']!=200:route.fulfill(status=state['status'],content_type='application/json',body='{"error":"fixture unavailable"}');return
    available=[] if state['empty'] else branches;rows=[b for b in available if selected is None or b['id']==selected]
    totals={key:sum(b[key] for b in rows) for key in ['sales_total','sale_count','cash','mtn_momo','airtel_money','credit','open_shifts']}
    route.fulfill(status=200,content_type='application/json',body=json.dumps({'business':{'id':'business','name':'Owner Test Business'},'business_day':'2026-11-30','as_of':'2026-11-30T09:00:00Z','selected_shop_id':selected,'shops':[{'id':b['id'],'name':b['name']} for b in available],'branches':rows,'totals':totals}))
   context.route('**/api/platform/overview*',api)
   page.goto(args.base+'/app/shops',wait_until='networkidle');expect(page.get_by_role('heading',name='All branches combined',exact=True)).to_be_visible()
   total=page.get_by_role('region',name='Selected branch totals');expect(total.get_by_text('UGX 22,000',exact=True)).to_be_visible()
   expect(page.get_by_text('Cloud records only.',exact=False)).to_be_visible();expect(page.get_by_label('Empty branch branch')).to_be_visible()
   if width in [390,1440]:page.screenshot(path=str(Path(os.environ.get('TEMP','/tmp'))/f'kan-branch-overview-{width}.png'),full_page=True)
   page.get_by_label('View branch',exact=True).select_option('b');expect(page.get_by_role('region',name='Selected branch totals').locator('dl > div').filter(has=page.get_by_text('Sales',exact=True)).locator('dd')).to_have_text('UGX 7,000');expect(page.get_by_label('Entebbe Main branch')).to_have_count(0)
   page.get_by_label('View branch',exact=True).select_option('');expect(page.get_by_role('region',name='Selected branch totals').get_by_text('UGX 22,000',exact=True)).to_be_visible()
   if args.smes:
    # Check the branch filter against the credit column as well as total sales.
    page.get_by_label("View branch", exact=True).select_option("b")
    credit = page.get_by_role("region", name="Selected branch totals").locator("dl > div").filter(
     has=page.get_by_text("New credit sales", exact=True)).locator("dd")
    expect(credit).to_have_text("UGX 7,000")
    assert before == books(), "Remote branch selection altered the local credit sale"
    page.get_by_label("View branch", exact=True).select_option("")
    expect(page.get_by_role("heading", name="All branches combined", exact=True)).to_be_visible()
   state['status']=503;page.get_by_role('button',name='Refresh totals',exact=True).click();expect(page.get_by_role('alert').filter(has_text='Check your connection')).to_be_visible();expect(page.get_by_role('region',name='Selected branch totals')).to_have_count(0)
   state['status']=200;page.get_by_role('button',name='Try again',exact=True).click();expect(page.get_by_label('View branch',exact=True)).to_be_visible()
   assert before==books(),'Overview changed local books';assert identity==page.evaluate('JSON.stringify({...localStorage})'),'Overview changed till identity';assert requests[:3]==[None,'b',None]
   state['empty']=True;page.get_by_role('button',name='Refresh totals',exact=True).click();expect(page.get_by_role('heading',name='No active branches',exact=True)).to_be_visible()
   state['status']=401;page.evaluate("window.dispatchEvent(new Event('focus'))");expect(page.get_by_role('heading',name='Sign in to view your branches',exact=True)).to_be_visible();expect(page.get_by_role('region',name='Selected branch totals')).to_have_count(0)
   for status,heading in [(403,'Owner account required')]:
    state['status']=status;page.goto(args.base+'/app/shops',wait_until='networkidle');expect(page.get_by_role('heading',name=heading,exact=True)).to_be_visible()
   state['status']=200;state['empty']=False;page.goto(args.base+'/shops',wait_until='networkidle');page.wait_for_url('**/app/shops');expect(page.get_by_label('View branch',exact=True)).to_be_visible()
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert not errors,errors
   for role in ['attendant','manager']:
    page.evaluate("""async role=>{const d=await new Promise(resolve=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result)});await new Promise((resolve,reject)=>{const tx=d.transaction('users','readwrite'),store=tx.objectStore('users'),r=store.get(localStorage.getItem('duuka_user_id'));r.onsuccess=()=>store.put({...r.result,role,shop_id:localStorage.getItem('duuka_shop_id')});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});d.close();localStorage.setItem('duuka_role',role)}""",role)
    count=len(requests);page.goto(args.base+'/app/shops',wait_until='networkidle');expect(page.get_by_role('heading',name='Owner access required',exact=True)).to_be_visible();expect(page.get_by_label('View branch',exact=True)).to_have_count(0);assert len(requests)==count
   context.close()
   print(f'Branch overview checked at {width}px',flush=True)
  print(json.dumps({'owner_branch_overview':'passed','widths':widths,'smes_credit_sale':'passed' if args.smes else None,'selection_totals':'passed','local_books_and_binding':'unchanged','network_and_access_states':'passed','external_writes':False}))
 finally:browser.close()
