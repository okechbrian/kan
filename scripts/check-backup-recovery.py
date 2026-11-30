"""Fresh-browser backup recovery; default mocked transport, --fixture opts into real HTTP."""
import argparse,copy,datetime,hashlib,json,os,re,tempfile,time,uuid,traceback
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--base',default='http://localhost:3100')
parser.add_argument('--fixture',help='Private step09 recovery fixture manifest; real HTTP, isolated books only')
args=parser.parse_args();base=args.base.rstrip('/');live=bool(args.fixture)
if live and os.environ.get('KAN_RECOVERY_FIXTURE')!='1':raise SystemExit('Explicit recovery fixture opt-in required')
f=json.loads(Path(args.fixture).read_text()) if live else {'run':str(uuid.uuid4()),'business':'recovery-business','shop':'recovery-shop','owner':'recovery-owner','product':'recovery-sugar','customer':'recovery-customer','ownerPin':'5678'}
now=datetime.datetime.now(datetime.timezone.utc).isoformat().replace('+00:00','Z')
tables=['shops','users','warehouses','products','customers','batches','shifts','sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','expenses']
server={name:[] for name in tables}
server['shops']=[{'id':f['shop'],'business_id':f['business'],'name':'Recovery test','shop_code':'RECOVERY-TEST','currency':'UGX','momo_number':'','active':True,'server_updated_at':now}]
server['users']=[{'id':f['owner'],'business_id':f['business'],'shop_id':None,'role':'owner','name':'Recovery owner','active':True,'pin_hash':hashlib.sha256(('duuka-v1:'+f['ownerPin']).encode()).hexdigest(),'server_updated_at':now}]
server['products']=[{'id':f['product'],'shop_id':f['shop'],'name':'Sync test sugar','unit':'pc','selling_price':5000,'buying_price':4000,'is_fast_mover':True,'sku_code':'','photo_url':'','active':True,'server_updated_at':now}]
server['customers']=[{'id':f['customer'],'shop_id':f['shop'],'name':'Sync test customer','phone':'','notes':'','balance':0,'server_updated_at':now}]
server['stock_movements']=[{'id':'recovery-opening','shop_id':f['shop'],'product_id':f['product'],'user_id':f['owner'],'type':'receive','qty_delta':2,'ref_id':'','reason':'Opening','created_at':now}]
def stamp():return datetime.datetime.now(datetime.timezone.utc).isoformat()
def mock_api(route):
 path=route.request.url.split('/api/')[-1];body={};status=200
 if path.startswith('platform/workspace'):
  body={'account':{'role':'owner','email':'recovery@example.invalid'},'business':{'id':f['business'],'name':'Recovery fixture'},'shops':[{'id':f['shop'],'name':'Recovery test'}]}
 elif path=='platform/pair':
  data=route.request.post_data_json
  if data['pin']!=f['ownerPin']:body={'error':'invalid_owner_pin'};status=403
  else:body={'protocol':2,'business':{'id':f['business'],'name':'Recovery fixture','created_at':now,'server_updated_at':now},'owner_id':f['owner'],'shop_id':f['shop'],'device':{'id':data['deviceId'],'shop_id':f['shop'],'token':'a'*64,'name':'Recovery till'},'rows':server,'new_cursor':stamp()}
 elif path.startswith('sync'):
  if route.request.method=='POST':
   data=route.request.post_data_json;ack=[]
   assert data['actor']['id']==f['owner'] and data['actor']['pin']==f['ownerPin']
   for mutation in data['mutations']:
    rows=server[mutation['table']];row=copy.deepcopy(mutation['payload']);index=next((i for i,x in enumerate(rows) if x['id']==mutation['row_id']),None)
    if index is None:rows.append(row)
    else:rows[index]=row
    ack.append(mutation['id'])
   body={'protocol':2,'acknowledged':ack}
  else:body={'protocol':2,'shop_id':f['shop'],'rows':server,'new_cursor':stamp()}
 else:body={'ok':True}
 route.fulfill(status=status,content_type='application/json',body=json.dumps(body))
def books(page):return page.evaluate("""async()=>{const d=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});const data={};for(const name of d.objectStoreNames){data[name]=await new Promise(resolve=>{const r=d.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result)})}d.close();return data}""")
def go(page,path):page.goto(base+path,wait_until='networkidle',timeout=60000)
def unlock(page):
 go(page,'/pin');expect(page.get_by_role('button',name='5',exact=True)).to_be_visible()
 if page.get_by_label('Till user',exact=True).count():page.get_by_label('Till user',exact=True).select_option(f['owner'])
 for digit in f['ownerPin']:page.get_by_role('button',name=digit,exact=True).click()
 page.wait_for_url(re.compile(r'.*/(sell|shift/open)$'))
def more(page):
 if page.url.endswith('/shift/open'):page.get_by_role('link',name='More tools',exact=True).click()
 else:page.get_by_role('link',name='More',exact=True).click()
def connect(page,restored=False,wrong_pin=False):
 go(page,'/app/business/pair?shop='+f['shop']);expect(page.get_by_label('Owner PIN',exact=True)).to_be_visible()
 if wrong_pin:
  for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill('000000')
  page.get_by_role('button',name='Reconnect local books',exact=True).click();expect(page.locator('p[role="alert"]')).to_be_visible()
 for label in ['Owner PIN','Repeat owner PIN']:page.get_by_label(label,exact=True).fill(f['ownerPin'])
 page.get_by_role('button',name='Reconnect local books' if restored else 'Connect till',exact=True).click();expect(page.get_by_role('heading',name='Till connected',exact=True)).to_be_visible(timeout=60000)
def restore(page,payload,cancel=False):
 with page.expect_file_chooser() as choice:page.get_by_role('button',name='Restore backup',exact=True).click()
 choice.value.set_files({'name':'recovery.json','mimeType':'application/json','buffer':json.dumps(payload).encode()})
 expect(page.get_by_role('alertdialog',name='Confirm backup restore')).to_be_visible()
 if cancel:page.get_by_role('button',name='Cancel restore',exact=True).click();return
 page.screenshot(path=str(Path(tempfile.gettempdir())/f"kan-step09-confirm-{page.viewport_size['width']}.png"),full_page=True)
 page.get_by_role('button',name='Restore these books',exact=True).click();page.wait_for_url('**/pin');expect(page.get_by_role('button',name='5',exact=True)).to_be_visible()
def reconcile(page):
 data=books(page);assert len(data['sales'])==2 and sum(s['status']=='completed' for s in data['sales'])==1
 assert next(p for p in data['products'] if p['id']==f['product'])['stock_qty']==0
 assert next(c for c in data['customers'] if c['id']==f['customer'])['balance']==-2000
 assert len(data['shifts'])==1 and data['shifts'][0]['status']=='closed' and data['shifts'][0]['expected_cash']==62000 and data['shifts'][0]['variance']==0
 return data
def drain(page):
 unlock(page);end=time.monotonic()+120
 while time.monotonic()<end:
  if all(row['synced_at'] is not None for row in books(page)['outbox']):return
  page.evaluate("document.dispatchEvent(new Event('visibilitychange'))");page.wait_for_timeout(1500)
 raise AssertionError('Restored pending work was not acknowledged')
with sync_playwright() as p:
 options={'headless':True}
 if os.environ.get('CHROME_PATH'):options['executable_path']=os.environ['CHROME_PATH']
 else:options['channel']='chrome'
 browser=p.chromium.launch(**options);contexts=[];backup_path=Path(tempfile.gettempdir())/f"kan-step09-backup-{f['run']}.json";success=False
 def fresh(width):
  context=browser.new_context(viewport={'width':width,'height':900});contexts.append(context)
  if live:context.add_cookies([{'name':'kan_session','value':f['sessions'][0],'url':base,'secure':base.startswith('https:'),'httpOnly':True,'sameSite':'Lax'}])
  else:context.route('**/api/**',mock_api)
  page=context.new_page();page.set_default_timeout(30000);return context,page
 try:
  widths=[360] if live else [360,1440]
  for width in widths:
   if not live:
    for name in ['sales','sale_lines','tenders','shifts','deni_ledger','cash_movements']:server[name]=[]
    server['stock_movements']=server['stock_movements'][:1]
   source,a=fresh(width)
   # No writes may reach cloud before the exported offline books are restored.
   source.route('**/api/sync*',lambda route:route.fulfill(status=503,content_type='application/json',body='{"error":"recovery_source_offline"}'))
   connect(a);unlock(a);a.get_by_placeholder('0',exact=True).fill('50000');a.get_by_role('button',name='Open till',exact=True).click();a.wait_for_url('**/sell')
   a.evaluate('async()=>{await navigator.serviceWorker.ready}')
   for path in ['/sell','/customers/'+f['customer'],'/more','/more/sales','/shift/close','/pin']:go(a,path)
   unlock(a);source.set_offline(True)
   a.get_by_role('button',name=re.compile('Sync test sugar')).first.click();a.get_by_role('button',name='Increase Sync test sugar',exact=True).click();a.get_by_role('button',name='Charge UGX 10,000',exact=True).click();a.get_by_role('button',name='Record cash sale',exact=True).click();expect(a.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
   go(a,'/sell');a.get_by_role('button',name=re.compile('Sync test sugar')).first.click();a.get_by_role('button',name='Charge UGX 5,000',exact=True).click();a.get_by_role('button',name='Credit',exact=True).click();a.get_by_role('button',name='Pick customer for credit',exact=True).click();a.get_by_role('button',name=re.compile('Sync test customer')).click();a.get_by_role('button',name='Put on deni',exact=True).click();expect(a.get_by_role('button',name='Receipt',exact=True)).to_be_visible()
   credit=next(s['id'] for s in books(a)['sales'] if s['total']==5000)
   go(a,'/customers/'+f['customer']);a.get_by_role('button',name='Collect deni',exact=True).click();a.locator('input[inputmode="numeric"]').fill('2000');a.get_by_role('button',name='Collect UGX 2,000',exact=True).click();expect(a.get_by_text('Collected',exact=True)).to_be_visible()
   go(a,'/more/sales');ordered=sorted(books(a)['sales'],key=lambda row:row['created_at'],reverse=True);index=next(i for i,row in enumerate(ordered) if row['id']==credit);card=a.locator('div.space-y-2.p-4 > div.rounded-xl').nth(index);card.get_by_role('button',name='Void',exact=True).click();a.get_by_placeholder('Reason required').fill('Recovery test return');a.get_by_role('button',name='Void sale',exact=True).click();expect(a.get_by_text('Sale voided',exact=True)).to_be_visible()
   go(a,'/shift/close');a.locator('input[inputmode="numeric"]').fill('62000');a.get_by_role('button',name='Close till',exact=True).click();expect(a.get_by_role('heading',name='Till closed',exact=True)).to_be_visible()
   reconcile(a);unlock(a);more(a)
   with a.expect_download() as downloaded:a.get_by_role('button',name='Download backup',exact=True).click()
   downloaded.value.save_as(backup_path);backup=json.loads(backup_path.read_text());assert backup['version']==3 and 'devices' not in backup
   pending=copy.deepcopy(backup['pending']);assert pending and {x['id'] for x in pending}=={x['id'] for x in books(a)['outbox'] if x['synced_at'] is None}
   print(json.dumps({"recoveryStage":"offline backup exported","width":width}),flush=True)
   source.close() # Lose the entire disposable browser storage; restore into a different context.
   before,cloud=fresh(width);connect(cloud)
   assert not books(cloud)['sales'],'Unsent sales must not appear in cloud-only recovery'
   assert next(row for row in books(cloud)['products'] if row['id']==f['product'])['stock_qty']==2
   before.close()
   target,b=fresh(width);go(b,'/setup');assert not any(books(b).values())
   with b.expect_file_chooser() as choice:b.get_by_role('button',name='Restore backup',exact=True).click()
   choice.value.set_files({'name':'bad.json','mimeType':'application/json','buffer':b'{"version":999}'})
   expect(b.locator('p[role="alert"]')).to_be_visible();assert not any(books(b).values())
   restore(b,backup,cancel=True);assert not any(books(b).values());restore(b,backup)
   assert books(b)['outbox']==pending and not books(b)['devices'];assert b.evaluate("localStorage.getItem('duuka_device_token')")==None
   # Restored books are usable without cloud credentials or a network.
   go(b,'/pin');target.set_offline(True);unlock(b);reconcile(b);target.set_offline(False)
   connect(b,restored=True,wrong_pin=True);assert books(b)['outbox']==pending
   drain(b);first=reconcile(b);assert all(x['synced_at'] is not None for x in first['outbox'])
   print(json.dumps({"recoveryStage":"fresh restore reconnected and acknowledged","width":width}),flush=True)
   # A fresh cloud-only context must now recover the same committed row IDs.
   replica,c=fresh(width);connect(c);remote=reconcile(c)
   for table in ['sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','shifts']:assert {x['id'] for x in remote[table]}=={x['id'] for x in first[table]},table
   replica.close()
   # Restore the original pre-upload file again: replay cannot duplicate any row.
   unlock(b);more(b);restore(b,backup);connect(b,restored=True);drain(b);second=reconcile(b)
   for table in ['sales','sale_lines','tenders','stock_movements','deni_ledger','cash_movements','shifts']:assert {x['id'] for x in second[table]}=={x['id'] for x in first[table]},table
   assert b.evaluate('document.documentElement.scrollWidth<=innerWidth');target.close()
  success=True;print(json.dumps({'backup_recovery':'passed','transport':'real HTTP' if live else 'mocked HTTP','widths':widths,'fresh_storage_restore':True,'invalid_and_cancel_preserve_books':True,'offline_restored_books':True,'pending_ids_preserved':True,'same_branch_reconnect':True,'wrong_pin_denied':True,'duplicate_replay':True,'cloud_only_recovery':True,'stock':0,'balance':-2000,'expected_cash':62000,'variance':0,'seven_shop_days':'pending'}))
 except Exception as error:
  message=traceback.format_exc()
  if live:
   message=message.replace(f['ownerPin'],'[test PIN]')
   for value in f['sessions']:message=message.replace(value,'[test session]')
  print(message);raise SystemExit(1)
 finally:
  browser.close()
  if success:backup_path.unlink(missing_ok=True)
