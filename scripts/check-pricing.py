"""Sale pricing browser acceptance: cached promotions, owner reason, replay and recovery."""
from pathlib import Path
source=Path(__file__).with_name("check-purchasing.py").read_text(encoding="utf-8").split("def run():")[0].replace("KAN_PURCHASE_FIXTURE","KAN_PRICING_FIXTURE")
exec(compile(source,"pricing_native_helpers","exec"))
from urllib.parse import urlparse,parse_qs
import datetime,hashlib

def install_pricing(page,model):
 model['pricing_history']=[];model['pricing_commands']={};model['pricing_lost']=False
 def pricing(route):
  if route.request.method=='GET':
   q=parse_qs(urlparse(route.request.url).query);shop=q.get('shop',[f['shop']])[0];selected=q.get('product',[''])[0];product=next(p for p in model['rows']['products'] if p['id']==f['product']);return route.fulfill(json={'businessId':f['business'],'shops':[{'id':f['shop'],'name':'Pricing branch'},{'id':f['source'],'name':'Other branch'}],'products':[product] if shop==f['shop'] else [],'moreProducts':False,'selected':product if selected==f['product'] and shop==f['shop'] else None,'history':model['pricing_history'] if selected==f['product'] else [],'next':None})
  c=route.request.post_data_json
  if c['id'] in model['pricing_commands']:return route.fulfill(json={'promotion':model['pricing_commands'][c['id']],'replayed':True})
  rule={k:c[k] for k in ['id','shopId','productId','name','unitPrice','start','end']};rule.update({'businessId':f['business'],'listPrice':5000,'ownerId':f['owner'],'publishedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')});model['pricing_commands'][c['id']]=rule;model['pricing_history'].append(rule);next(p for p in model['rows']['products'] if p['id']==c['productId'])['promotion']=json.dumps(rule)
  if not model['pricing_lost']:model['pricing_lost']=True;return route.abort('failed')
  return route.fulfill(json={'promotion':rule,'replayed':False})
 page.context.route('**/api/platform/pricing*',pricing)

def run():
 expect.set_options(timeout=70000 if live else 20000)
 with sync_playwright() as p:
  browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {'channel':'chrome'}));backup=Path(tempfile.gettempdir())/f"kan-step17-backup-{f['run']}.json";success=False
  try:
   for width in ([360] if live else [360,390,1440]):
    context=browser.new_context(viewport={'width':width,'height':844});page=context.new_page();page.set_default_timeout(70000 if live else 30000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);connect(page);model=None
    else:
     context.route('**/api/pair/create',lambda route:route.fulfill(status=503,json={'error':'Isolated pricing fixture'}));model=prepare(page);install_pricing(page,model)
    if model:
     f['attendant']=str(uuid.uuid4());user={**model['rows']['users'][0],'id':f['attendant'],'name':'Pricing attendant','role':'attendant','shop_id':f['shop'],'pin_hash':hashlib.sha256(('duuka-v1:'+f['attendantPin']).encode()).hexdigest()};model['rows']['users'].append(user);inject(page,{'users':[user]})
    unlock(page);identity=page.evaluate('({...localStorage})');before=books(page);assert product_qty(page,f['product'])==5;go(page,'/app/products/pricing');page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_label('Pricing product',exact=True).select_option(f['product']);page.get_by_label('Promotion name',exact=True).fill('Milk offer');page.get_by_label('Promotional unit price (UGX)',exact=True).fill('3000');page.get_by_label('I checked the price and the fixed start/end dates.',exact=True).check()
    if live:
     lost={'done':False}
     def drop(route):
      if route.request.method=='POST' and not lost['done']:
       response=route.fetch();assert response.status==200;lost['done']=True;return route.abort('failed')
      route.continue_()
     context.route('**/api/platform/pricing*',drop)
    page.get_by_role('button',name='Publish promotional price',exact=True).click();expect(page.get_by_role('status').filter(has_text='response was lost')).to_be_visible();saved=page.evaluate("Object.entries(sessionStorage).filter(([k])=>k.startsWith('kan_pricing_command_')).map(([k,v])=>JSON.parse(v))");assert len(saved)==1 and 'actor' not in saved[0] and 'pin' not in saved[0];go(page,'/app/products/pricing');page.get_by_label('Current owner PIN',exact=True).fill(f['ownerPin']);page.get_by_role('button',name='Retry saved promotion request',exact=True).click();expect(page.get_by_role('status').filter(has_text='Promotion saved')).to_be_visible();expect(page.get_by_test_id('pricing-history')).to_have_count(1);assert product_qty(page,f['product'])==5 and len(books(page)['sales'])==0;native=books(page);assert json.loads(next(row for row in native['products'] if row['id']==f['product'])['promotion'])['unitPrice']==3000;print(json.dumps({'pricingStage':'published and cached','live':live,'width':width}),flush=True)
    if model:assert len(model['pricing_commands'])==1
    page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step17-opening-{width}.png'));page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step17-full-{width}.png'),full_page=True);page.evaluate('window.scrollTo(0,document.body.scrollHeight)');page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step17-scrolled-{width}.png'));assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.get_by_label('Pricing branch',exact=True).select_option(f['source']);expect(page.get_by_label('Pricing branch',exact=True)).to_have_value(f['source']);assert page.evaluate("localStorage.getItem('duuka_paired_shop_id')")==f['shop'];page.get_by_label('Pricing branch',exact=True).select_option(f['shop'])
    for path in ['/sell','/shift/open','/shift/close','/app/orders','/more']:go(page,path)
    unlock(page,'attendant');go(page,'/shift/open');page.get_by_placeholder('0',exact=True).fill('10000');page.get_by_role('button',name='Open till',exact=True).click();page.wait_for_url('**/sell');page.evaluate('async()=>{await navigator.serviceWorker.ready}');page.reload(wait_until='networkidle');context.set_offline(True);assert page.get_by_text('Change price for Batch milk',exact=True).count()==0
    page.get_by_role('button',name=re.compile('Batch milk')).first.click();page.get_by_role('button',name='Increase Batch milk',exact=True).click();page.get_by_role('button',name='Charge UGX 6,000',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click();expect(page.get_by_role('button',name='Charge UGX 6,000',exact=True)).to_have_count(0);assert product_qty(page,f['product'])==3;unlock(page,'owner')
    page.get_by_role('button',name=re.compile('Batch milk')).first.click();page.get_by_text('Change price for Batch milk',exact=True).click();page.get_by_label('Unit price for Batch milk',exact=True).fill('4000');page.get_by_role('button',name='Apply owner price for Batch milk',exact=True).click();expect(page.get_by_text('Enter a readable pricing name or reason',exact=True)).to_be_visible();page.get_by_label('Reason for Batch milk',exact=True).fill('Agreed owner price');page.get_by_role('button',name='Apply owner price for Batch milk',exact=True).click();page.screenshot(path=str(Path(tempfile.gettempdir())/f'kan-step17-cart-{width}.png'),full_page=True);page.get_by_role('button',name='Charge UGX 4,000',exact=True).click();page.get_by_role('button',name='Record cash sale',exact=True).click();expect(page.get_by_role('button',name='Charge UGX 4,000',exact=True)).to_have_count(0);assert product_qty(page,f['product'])==2
    go(page,'/shift/close');expect(page.get_by_text('UGX 20,000',exact=True)).to_be_visible();page.locator('input').fill('20000');page.get_by_role('button',name='Close till',exact=True).click();expect(page.get_by_text('Till closed',exact=True)).to_be_visible();after=books(page);assert after['shifts'][0]['expected_cash']==20000 and after['shifts'][0]['variance']==0;assert sorted(s['total'] for s in after['sales'])==[4000,6000];assert sorted(json.loads(l['pricing'])['source'] for l in after['sale_lines'])==['override','promotion'];assert not after['cash_movements'] and not after['expenses'] and not after['deni_ledger'];print(json.dumps({'pricingStage':'offline sales and close reconciled','live':live,'width':width}),flush=True);go(page,'/app/orders');page.get_by_text('Pricing audit',exact=True).first.click();expect(page.get_by_text(re.compile('list UGX 5,000')).first).to_be_visible()
    go(page,'/more')
    with page.expect_download() as download:page.get_by_role('button',name='Download backup',exact=True).click()
    download.value.save_as(backup);data=json.loads(backup.read_text());ids={e['id'] for e in data['pending']};restored_context=browser.new_context();restored=restored_context.new_page();restore(restored,backup);assert product_qty(restored,f['product'])==2 and {e['id'] for e in books(restored)['outbox'] if e['synced_at'] is None}==ids;assert {l['pricing'] for l in books(restored)['sale_lines']}=={l['pricing'] for l in data['sale_lines']}
    if live:
     restored_context.add_cookies([{'name':'kan_session','value':f['sessions'][1],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}]);reconnect(restored);drain(restored);assert product_qty(restored,f['product'])==2;go(restored,'/app/products/pricing');restored.get_by_label('Pricing product',exact=True).select_option(f['product']);expect(restored.get_by_test_id('pricing-history')).to_have_count(1)
    assert not errors,errors;restored_context.close();context.close();print(json.dumps({'pricingWidthPassed':width,'transport':'real HTTP' if live else 'mocked pricing + native till','stock':2,'cash':20000,'variance':0,'backup_restore':True,'cloud_reconnect':live}),flush=True)
   success=True;print(json.dumps({'sale_pricing':'passed','lost_promotion_reload_replay':True,'offline_promotion':3000,'owner_override':4000,'reason_required':True,'stock':2,'expected_cash':20000,'variance':0,'backup_restore':True,'cloud_reconnect':live,'seven_shop_days':'pending','resend':'pending'}),flush=True)
  finally:
   browser.close()
   if success:backup.unlink(missing_ok=True)
try:run()
except Exception:
 message=traceback.format_exc()
 for secret in [f.get('ownerPin'),f.get('managerPin'),f.get('attendantPin'),*f.get('sessions',[])]:
  if secret:message=message.replace(secret,'[redacted]')
 print(message);raise SystemExit(1)
