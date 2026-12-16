"""Held orders: native books, quote/invoice, checkout recovery and offline till."""
from pathlib import Path
source=Path(__file__).with_name("check-purchasing.py").read_text(encoding="utf-8").split("def run():")[0].replace("KAN_PURCHASE_FIXTURE","KAN_HELD_FIXTURE")
exec(compile(source,"held_native_helpers","exec"))
from urllib.parse import urlparse,parse_qs
import datetime,hashlib,copy,base64

def install_held(page,model):
 model.update({'held':[],'held_commands':{},'held_history':[],'held_lost':False})
 def pricing():return json.dumps({'version':1,'source':'catalogue','listPrice':5000,'unitPrice':5000,'ruleId':'','reason':''})
 def quote(o,overrides=[]):
  lines=copy.deepcopy(o['manifest']['lines'])
  for l in lines:
   override=next((v for v in overrides if v['productId']==l['productId']),None);l['unitPrice']=override['unitPrice'] if override else 5000;l['pricing']=json.dumps({'version':1,'source':'override' if override else 'catalogue','listPrice':5000,'unitPrice':l['unitPrice'],'ruleId':'','reason':override['reason'] if override else ''})
  return {'lines':lines,'total':sum(l['qty']*l['unitPrice'] for l in lines),'reviewHash':hashlib.sha256(json.dumps([o['id'],o['revision'],lines]).encode()).hexdigest(),'warnings':[]}
 def sync(route):
  if route.request.method=='POST':
   c=route.request.post_data_json
   for m in c['mutations']:
    rows=model['rows'][m['table']];existing=next((r for r in rows if r['id']==m['row_id']),None);row={**m['payload'],'id':m['row_id']}
    if existing:existing.update(row)
    else:rows.append(row)
   return route.fulfill(json={'protocol':2,'acknowledged':[m['id'] for m in c['mutations']]})
  return route.fulfill(json={'protocol':2,'shop_id':f['shop'],'new_cursor':'2099-01-01T00:00:00.000Z','rows':model['rows']})
 def held(route):
  if route.request.method=='GET':
   q=parse_qs(urlparse(route.request.url).query);branch=q.get('shop',[f['shop']])[0];selected=q.get('held',[''])[0];o=next((o for o in model['held'] if o['id']==selected),None)
   return route.fulfill(json={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Held branch'},{'id':f['source'],'name':'Other branch'}],'products':model['rows']['products'] if branch==f['shop'] else [],'customers':model['rows']['customers'] if branch==f['shop'] else [],'orders':list(reversed([o for o in model['held'] if o['shop_id']==branch])),'moreProducts':False,'moreCustomers':False,'next':None,'selected':o,'quote':quote(o) if o and o['status'] in ['held','invoiced'] else None,'quoteError':'','history':[e for e in model['held_history'] if e['heldId']==selected],'historyNext':None})
  c=route.request.post_data_json
  if c['id'] in model['held_commands']:return route.fulfill(json={**model['held_commands'][c['id']],'replayed':True})
  action=c['action'];o=next((o for o in model['held'] if o['id']==c['heldId']),None);at=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
  if action=='preview':return route.fulfill(json={'heldId':o['id'],'quote':quote(o,c['overrides'])})
  if action=='create':
   o={'id':c['id'],'shop_id':c['shopId'],'reference':c['reference'],'revision':1,'status':'held','customer_id':c['customerId'],'customer_name':'Sync test customer' if c['customerId'] else '', 'invoice':None,'sale':None,'manifest':{'version':1,'lines':[{'productId':l['productId'],'qty':l['qty'],'name':'Batch milk','unit':'pc','skuCode':'MILK','unitPrice':5000,'pricing':pricing(),**({'prepNote':l['prepNote']} if l.get('prepNote') else {})} for l in c['lines']]}};model['held'].append(o)
  elif action=='edit':o['manifest']['lines']=[{**o['manifest']['lines'][0],**l} for l in c['lines']];o['revision']+=1
  elif action=='invoice':o['status']='invoiced';o['revision']+=1;o['invoice']={'id':'invoice:'+o['id'],'issuedAt':at,'businessName':'Held business','shopName':'Held branch','logo':model['rows']['shops'][0].get('document_logo',''),'note':model['rows']['shops'][0].get('document_note',''),'customerName':o['customer_name'],'customerPhone':'','lines':copy.deepcopy(o['manifest']['lines']),'total':sum(l['qty']*l['unitPrice'] for l in o['manifest']['lines'])}
  elif action=='cancel':o['status']='cancelled';o['revision']+=1;o['cancel_reason']=c['note']
  elif action=='checkout':
   q=quote(o,c['overrides']);sale='held:'+o['id'];assert c['reviewHash']==q['reviewHash'];assert sum(t['amount'] for t in c['tenders'])==q['total'];o['status']='completed';o['revision']+=1;o['sale']={'id':sale,'status':'completed','total':q['total']};model['rows']['sales'].append({'id':sale,'shop_id':f['shop'],'shift_id':c['shiftId'],'user_id':f['owner'],'customer_id':o['customer_id'],'created_at':at,'status':'completed','void_reason':'','note':'Held order '+o['reference'],'total':q['total'],'held_order_id':o['id']})
   for i,l in enumerate(q['lines']):
    model['rows']['sale_lines'].append({'id':sale+':line:'+str(i),'sale_id':sale,'product_id':l['productId'],'qty':l['qty'],'unit_price':l['unitPrice'],'line_total':l['qty']*l['unitPrice'],'buying_price_snapshot':2000,'batch_id':None,'pricing':l['pricing']});model['rows']['stock_movements'].append({'id':sale+':stock:'+str(i),'shop_id':f['shop'],'product_id':l['productId'],'batch_id':None,'type':'sale','qty_delta':-l['qty'],'unit_cost':2000,'ref_id':sale,'reason':'','user_id':f['owner'],'created_at':at})
   for i,t in enumerate(c['tenders']):model['rows']['tenders'].append({'id':sale+':tender:'+str(i),'sale_id':sale,'method':t['method'],'amount':t['amount'],'amount_tendered':t.get('amountTendered',t['amount']),'change':t.get('amountTendered',t['amount'])-t['amount']})
   credit=sum(t['amount'] for t in c['tenders'] if t['method']=='credit')
   if credit:model['rows']['deni_ledger'].append({'id':sale+':credit','shop_id':f['shop'],'customer_id':o['customer_id'],'type':'sale_credit','amount':credit,'sale_id':sale,'user_id':f['owner'],'created_at':at,'note':'Credit from held order'});model['rows']['customers'][0]['balance']=credit
   model['rows']['products'][0]['stock_qty']=sum(m['qty_delta'] for m in model['rows']['stock_movements'])
  result={'heldId':o['id'],'saleId':o['sale']['id'] if o['sale'] else None,'replayed':False};model['held_commands'][c['id']]=result;model['held_history'].append({'id':c['id'],'heldId':o['id'],'action':'held.'+action,'createdAt':at,'note':c['note']})
  if action=='checkout' and not model['held_lost']:model['held_lost']=True;return route.abort('failed')
  return route.fulfill(json=result)
 page.context.route('**/api/sync*',sync);page.context.route('**/api/platform/held-orders*',held)

def run():
 expect.set_options(timeout=70000 if live else 20000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel':'chrome'}));backup=Path(tempfile.gettempdir())/f"kan-step18-backup-{f['run']}.json";success=False
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(70000 if live else 30000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    context.add_init_script("if(window.parent!==window){window.print=()=>{window.top.__printedDocument=document.body.innerText;};}")
    if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);connect(page);model=None
    else:
     context.route('**/api/pair/create',lambda route:route.fulfill(status=503,json={'error':'Isolated held fixture'}));model=prepare(page);f['customer']=str(uuid.uuid4());f['shift']=str(uuid.uuid4());at=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z');customer={'id':f['customer'],'shop_id':f['shop'],'name':'Sync test customer','phone':'','balance':0};shift={'id':f['shift'],'shop_id':f['shop'],'user_id':f['owner'],'status':'open','opening_float':10000,'opened_at':at,'closed_at':None,'counted_cash':None,'expected_cash':None,'variance':None};inject(page,{'customers':[customer],'shifts':[shift]});model['rows']['customers']=[customer];model['rows']['shifts']=[shift];install_held(page,model)
    unlock(page)
    if live:
     go(page,'/shift/open');page.get_by_placeholder('0',exact=True).fill('10000');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell');drain(page)
    go(page,'/settings')
    page.get_by_label('Document footer note').fill('Thank you from the shop')
    logo=base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jx2kAAAAASUVORK5CYII=')
    page.get_by_label(re.compile('Shop logo')).set_input_files({'name':'logo.png','mimeType':'image/png','buffer':logo})
    expect(page.get_by_role('button',name='Remove custom logo')).to_be_visible()
    page.get_by_role('button',name='Save',exact=True).click()
    expect(page.get_by_text('Saved',exact=True)).to_be_visible()
    drain(page)
    assert books(page)['shops'][0]['document_note']=='Thank you from the shop'
    before=books(page);assert product_qty(page,f['product'])==5;binding=page.evaluate("localStorage.getItem('duuka_paired_shop_id')");go(page,'/app/reserved-orders');expect(page.get_by_role('heading',name='Held orders & invoices',exact=True)).to_be_visible();page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Order reference',exact=True).fill('HOLD-UI');page.get_by_label('Order customer',exact=True).select_option(f['customer']);page.get_by_label('Order product',exact=True).select_option(f['product']);page.get_by_label('Order quantity',exact=True).fill('2');page.get_by_role('button',name='Add SKU',exact=True).click();page.get_by_role('button',name='Save held order',exact=True).click();expect(page.get_by_role('heading',name='HOLD-UI · held',exact=True)).to_be_visible();assert product_qty(page,f['product'])==5 and not books(page)['sales'] and not books(page)['deni_ledger']
    page.get_by_role('button',name='Edit this quote',exact=True).click();page.get_by_role('button',name='Remove',exact=True).click();page.get_by_label('Order quantity',exact=True).fill('3');page.get_by_role('button',name='Add SKU',exact=True).click();page.get_by_label('Order note / change reason',exact=True).fill('Customer confirmed three');page.get_by_role('button',name='Save quote changes',exact=True).click();expect(page.get_by_text(re.compile('Saved quote · Revision 2'))).to_be_visible();page.get_by_role('button',name='Issue unpaid invoice',exact=True).click();expect(page.get_by_test_id('held-invoice')).to_contain_text('Quoted total UGX 15,000');assert not books(page)['sales'] and not books(page)['deni_ledger'];page.get_by_label('Owner price product',exact=True).select_option(f['product']);page.get_by_label('Owner unit price (UGX)',exact=True).fill('4000');page.get_by_label('Owner price reason',exact=True).fill('Agreed owner quote');page.get_by_role('button',name='Review owner price',exact=True).click();expect(page.get_by_text('Current total UGX 12,000',exact=True)).to_be_visible();
    invoice=page.get_by_test_id('held-invoice')
    with page.expect_download() as invoice_download:
     invoice.get_by_role('button',name='Download invoice',exact=True).click()
    invoice_html=Path(invoice_download.value.path()).read_text(encoding='utf-8')
    assert 'Unpaid order invoice' in invoice_html and 'UGX 15,000' in invoice_html and 'No goods issued' in invoice_html and 'Thank you from the shop' in invoice_html and 'data:image/png;base64,' in invoice_html
    page.evaluate("Object.defineProperty(navigator,'share',{configurable:true,value:async (payload)=>{window.verifiedShare=payload.text}})")
    invoice.get_by_role('button',name='Share invoice',exact=True).click()
    expect(invoice.get_by_role('status')).to_contain_text('passed to the selected app')
    assert 'UGX 15,000' in page.evaluate('window.verifiedShare')
    if live:expect(page.get_by_text(re.compile('Source store')).first).to_be_visible()
    page.get_by_label('Applied payment (UGX)',exact=True).fill('7000');page.get_by_label('Cash received (UGX)',exact=True).fill('10000');page.get_by_role('button',name='Add payment',exact=True).click();page.get_by_label('Payment method',exact=True).select_option('credit');page.get_by_label('I reviewed current prices and confirm all listed physical goods are being issued now.',exact=True).check();page.get_by_label('Applied payment (UGX)',exact=True).fill('20000');page.get_by_role('button',name='Add payment',exact=True).click();expect(page.get_by_text('credit · UGX 20,000',exact=True)).to_be_visible();expect(page.get_by_role('button',name='Complete linked sale',exact=True)).to_be_disabled();page.get_by_role('button',name='Remove payment',exact=True).last.click();page.get_by_label('Applied payment (UGX)',exact=True).fill('5000');page.get_by_role('button',name='Add payment',exact=True).click();page.get_by_label('I reviewed current prices and confirm all listed physical goods are being issued now.',exact=True).check();expect(page.get_by_role('button',name='Complete linked sale',exact=True)).to_be_enabled();page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step18-checkout-{width}.png'),full_page=True)
    if live:
     lost={'done':False}
     def drop(route):
      if route.request.method=='POST' and route.request.post_data_json.get('action')=='checkout' and not lost['done']:
       lost['done']=True
       try:
        response=route.fetch(timeout=42000)
       except Exception:
        return route.abort('failed')
       if response.status != 200:
        return route.fulfill(response=response)
       return route.abort('failed')
      route.continue_()
     context.route('**/api/platform/held-orders*',drop)
    page.get_by_role('button',name='Complete linked sale',exact=True).click();expect(page.get_by_role('status').filter(has_text='Request outcome needs review')).to_be_visible();saved=page.evaluate("Object.entries(sessionStorage).filter(([k])=>k.startsWith('kan_held_command_')).map(([k,v])=>JSON.parse(v))");assert len(saved)==1 and 'actor' not in saved[0] and 'pin' not in saved[0];go(page,'/app/reserved-orders');page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Retry saved order request',exact=True).click();expect(page.get_by_role('status').filter(has_text='Sale completed exactly once')).to_be_visible();expect(page.get_by_role('heading',name='HOLD-UI · completed',exact=True)).to_be_visible();assert len(books(page)['sales'])==1 and product_qty(page,f['product'])==2;assert books(page)['sales'][0]['held_order_id']==saved[0]['heldId'];assert sum(e['amount'] for e in books(page)['deni_ledger'])==5000;expect(page.get_by_test_id('held-invoice')).to_contain_text('Quoted total UGX 15,000')
    page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step18-opening-{width}.png'));page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step18-scrolled-{width}.png'));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.get_by_label('Order branch',exact=True).select_option(f['source']);expect(page.get_by_label('Order branch',exact=True)).to_have_value(f['source']);assert page.evaluate("localStorage.getItem('duuka_paired_shop_id')")==binding;page.get_by_label('Order branch',exact=True).select_option(f['shop']);page.get_by_role('button',name='Start a new quote',exact=True).click();page.get_by_label('Order reference',exact=True).fill('CANCEL-UI');page.get_by_label('Order product',exact=True).select_option(f['product']);page.get_by_label('Order quantity',exact=True).fill('1');page.get_by_role('button',name='Add SKU',exact=True).click();page.get_by_role('button',name='Save held order',exact=True).click();expect(page.get_by_role('heading',name='CANCEL-UI · held',exact=True)).to_be_visible();page.get_by_label('Order note / change reason',exact=True).fill('Customer cancelled');page.get_by_role('button',name='Cancel order with reason',exact=True).click();expect(page.get_by_role('heading',name='CANCEL-UI · cancelled',exact=True)).to_be_visible();assert len(books(page)['sales'])==1 and product_qty(page,f['product'])==2
    go(page,'/app/orders')
    page.get_by_role('button',name='Receipt',exact=True).first.click()
    with page.expect_download() as receipt_download:
     page.get_by_role('button',name='Download receipt',exact=True).click()
    receipt_html=Path(receipt_download.value.path()).read_text(encoding='utf-8')
    assert 'Sales receipt' in receipt_html and 'UGX 12,000' in receipt_html and 'Credit (deni)' in receipt_html and 'Thank you from the shop' in receipt_html and 'data:image/png;base64,' in receipt_html
    page.get_by_role('button',name='Print receipt',exact=True).click()
    page.wait_for_function("window.__printedDocument?.includes('UGX 12,000')")
    assert 'Transactions & orders' not in page.evaluate('window.__printedDocument')
    page.get_by_role('button',name='Close receipt',exact=True).click()
    if not live:
     go(page,'/app/verticals')
     page.get_by_role('button',name='Restaurants',exact=True).click()
     expect(page.get_by_role('link',name='Open table orders',exact=True)).to_have_attribute('href','/app/table-orders')
     go(page,'/app/table-orders')
     expect(page.get_by_role('heading',name='Restaurant table orders',exact=True)).to_be_visible()
     page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin'])
     page.get_by_label('Table number',exact=True).fill('7')
     page.get_by_label('Order product',exact=True).select_option(f['product'])
     page.get_by_label('Order quantity',exact=True).fill('1')
     page.get_by_label('Preparation note for the next item',exact=True).fill('No onions')
     page.get_by_role('button',name='Add SKU',exact=True).click()
     expect(page.get_by_text('Batch milk × 1 · No onions',exact=True)).to_be_visible()
     page.get_by_role('button',name='Save table order',exact=True).click()
     expect(page.get_by_role('heading',name='Table 7 · held',exact=True)).to_be_visible()
     expect(page.get_by_text('Batch milk · 1 pc × UGX 5,000 · No onions',exact=True)).to_be_visible()
     assert len(books(page)['sales'])==1 and product_qty(page,f['product'])==2
    go(page,'/sell');go(page,'/shift/close');go(page,'/more');go(page,'/sell');page.evaluate('async()=>{await navigator.serviceWorker.ready}');context.set_offline(True);page.get_by_role('button',name=re.compile('Batch milk')).first.click();page.get_by_role('button',name='Charge UGX 5,000',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click();expect(page.get_by_role('button',name='Charge UGX 5,000',exact=True)).to_have_count(0);assert product_qty(page,f['product'])==1;go(page,'/shift/close');page.locator('input').fill('22000');page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_text('Till closed',exact=True)).to_be_visible();assert books(page)['shifts'][0]['expected_cash']==22000 and books(page)['shifts'][0]['variance']==0;go(page,'/more')
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup);snapshot=json.loads(backup.read_text());assert any(s.get('held_order_id')==saved[0]['heldId'] for s in snapshot['sales']);restored_context=browser.new_context();restored=restored_context.new_page();restore(restored,backup);assert product_qty(restored,f['product'])==1 and len(books(restored)['sales'])==2;assert {e['id'] for e in books(restored)['outbox'] if e['synced_at'] is None}=={e['id'] for e in snapshot['pending']}
    if live:restored_context.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);reconnect(restored);drain(restored);assert product_qty(restored,f['product'])==1;go(restored,'/app/reserved-orders');restored.get_by_label('Order state',exact=True).select_option('all');expect(restored.get_by_role('button',name=re.compile('HOLD-UI'))).to_be_visible()
    assert not errors,errors;restored_context.close();context.close();print(json.dumps({'heldWidthPassed':width,'live':live,'lost_checkout_reload_replay':True,'immutable_invoice':15000,'actual_sale':12000,'debt':5000,'stock':1,'cash':22000,'variance':0,'backup_restore':True,'cloud_reconnect':live}),flush=True)
   success=True
  finally:
   browser.close()
   if success:backup.unlink(missing_ok=True)
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message.encode('ascii',errors='backslashreplace').decode('ascii'));raise SystemExit(1)
