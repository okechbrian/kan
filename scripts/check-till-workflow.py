"""Isolated browser smoke test. Requires Python Playwright and local Chrome."""
import argparse
import json
import os
import re
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser(description="Check offline cash sale, expense, close, and owner dashboard isolation")
parser.add_argument("--base", default="http://localhost:3100")
parser.add_argument("--width", type=int, choices=[360, 1366, 1440], default=360)
vertical = parser.add_mutually_exclusive_group()
vertical.add_argument("--groceries", action="store_true", help="Include the grocery fast mover and deni workflow")
vertical.add_argument("--kiosks", action="store_true", help="Verify the kiosk cash and change workflow")
vertical.add_argument("--food-shops", action="store_true", help="Verify the food-shop split cash and credit workflow")
vertical.add_argument("--bars", action="store_true", help="Verify bar stock and cash versus manually confirmed MoMo takings")
vertical.add_argument("--superstores", action="store_true", help="Verify scanner keyboard input and manual fallback offline")
args = parser.parse_args()
register = args.width == 1366
product_name = "Water 500ml" if args.kiosks else "Rice 1kg" if args.food_shops else "Beer 500ml" if args.bars else "Audit Sugar"
unit_price = 1500 if args.kiosks else 3000 if args.bars else 5000
opening_stock = 6 if args.kiosks else 20
secondary_name = "Audit Soap"
primary_barcode = "001234567890"
secondary_sku = "SOAP-TEST-01"
sale_total = 2 * unit_price + (4000 if args.superstores else 0)
customer_name = "Food shop customer" if args.food_shops else "Grocery credit customer"
vertical_selected = args.groceries or args.kiosks or args.food_shops or args.bars or args.superstores

with sync_playwright() as p:
    options = {"headless": True}
    if os.environ.get("CHROME_PATH"):
        options["executable_path"] = os.environ["CHROME_PATH"]
    else:
        options["channel"] = "chrome"
    browser = p.chromium.launch(**options)
    context = browser.new_context(has_touch=register, viewport={"width": args.width, "height": 768 if register else 900 if args.width == 1440 else 800})
    # Exercise local setup without creating a real cloud tenant.
    context.route("**/api/pair/create", lambda route: route.fulfill(status=503, content_type="application/json", body='{"error":"Cloud not configured"}'))
    if args.superstores or args.food_shops:
        context.add_init_script("""
          window.jobs = [];
          window.pulses = [];
          Object.defineProperty(navigator, 'usb', {value: {requestDevice: async () => {
            if (window.cancelPrinter) throw new DOMException('Cancelled','NotFoundError');
            return {
              configuration:{interfaces:[{interfaceNumber:0,alternate:{interfaceClass:7,
                endpoints:[{type:'bulk',direction:'out',endpointNumber:1}]}}]},
              open:async()=>{}, claimInterface:async()=>{}, releaseInterface:async()=>{}, close:async()=>{},
              transferOut:async (_,data)=>{
                if (data[0] === 27 && data[1] === 112) window.pulses.push(Array.from(data));
                window.jobs.push(new TextDecoder().decode(data));
                return {status:'ok',bytesWritten:window.shortWrite ? 1 : data.length};
              }
            };
          }}});
        """)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    def tap_amount(keys):
        pad = page.get_by_role("group", name="Cash keypad")
        for key in keys:
            button = pad.get_by_role("button", name=key, exact=True)
            expect(button).to_be_visible()
            box = button.bounding_box()
            assert box["width"] >= 44 and box["height"] >= 44
            button.tap()

    def press(button):
        if register:
            button.tap()
        else:
            button.click()

    def go(route):
        page.goto(args.base + route, wait_until="networkidle")

    def books():
        return page.evaluate("""async () => {
          const database = await new Promise((resolve,reject) => {const request=indexedDB.open('duuka');request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
          const result={};
          for (const name of ['shops','users','products','sales','sale_lines','shifts','tenders','cash_movements','outbox','customers','deni_ledger']) {
            result[name]=await new Promise((resolve,reject)=>{const request=database.transaction(name).objectStore(name).getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
          }
          database.close(); return result;
        }""")

    go("/setup")
    # Inspect the rendered state before taking actions.
    expect(page.get_by_role("button", name="Create new shop", exact=True)).to_be_visible()
    page.get_by_role("button", name="Create new shop", exact=True).click()
    page.get_by_placeholder("Your name", exact=True).fill("Audit Owner")
    page.get_by_placeholder("Shop name (e.g. Entebbe Main)").fill("Audit Local Shop")
    page.get_by_placeholder("Owner PIN (4-6 digits)").fill("5678")
    page.get_by_role("button", name="Create shop", exact=True).click()
    expect(page.get_by_text("Shop created", exact=True)).to_be_visible()
    page.get_by_role("button", name="Continue to till").click()
    for digit in "5678":
        press(page.get_by_role("button", name=digit, exact=True))
    page.wait_for_url("**/shift/open")
    if register:
        tap_amount("50000")
        expect(page.get_by_placeholder("0", exact=True)).to_have_value("50000")
    else:
        page.get_by_placeholder("0", exact=True).fill("50000")
    press(page.get_by_role("button", name="Open till", exact=True))
    page.wait_for_url("**/sell")

    if args.kiosks or args.food_shops or args.bars:
        go("/app/verticals")
        page.get_by_role("button", name="Kiosks" if args.kiosks else "Bars" if args.bars else "Food shops", exact=True).click()
        expect(page.get_by_text(product_name, exact=True)).to_be_visible()
        assert page.evaluate("localStorage.getItem('kan_vertical')") == ("kiosks" if args.kiosks else "bars" if args.bars else "food_shops")

    if args.superstores:
        page.evaluate("async () => { await navigator.serviceWorker.ready; }")
        go("/more/hardware")
        page.reload(wait_until="networkidle")
        context.set_offline(True)
        page.reload(wait_until="networkidle")
        probe = page.get_by_role("textbox", name="Test scanner", exact=True)
        probe.press_sequentially(primary_barcode)
        probe.press("Enter")
        expect(page.get_by_role("status").filter(has_text=primary_barcode)).to_be_visible()
        expect(probe).to_be_focused()
        probe.press_sequentially(secondary_sku)
        probe.press("Enter")
        expect(page.get_by_role("status").filter(has_text=secondary_sku)).to_be_visible()
        expect(probe).to_have_value("")
        page.get_by_role("button", name="Print test slip", exact=True).click()
        expect(page.get_by_text(re.compile("Sent to the printer"))).to_be_visible()
        assert "TEST ONLY - NO SALE" in page.evaluate("window.jobs[0]")
        before_drawer = books()
        drawer_pin = page.get_by_label("Owner PIN", exact=True)
        no_sale = page.get_by_role("button", name="Open drawer without sale", exact=True)
        drawer_pin.fill("4321")
        no_sale.click()
        expect(page.get_by_text(re.compile("Drawer opening was not authorized"))).to_be_visible()
        expect(drawer_pin).to_have_value("")
        assert page.evaluate("window.jobs.length") == 1
        drawer_pin.fill("5678")
        no_sale.click()
        expect(page.get_by_text("Signal sent. Check the drawer.", exact=True)).to_be_visible()
        assert page.evaluate("window.jobs.length") == 2
        assert page.evaluate("window.pulses") == [[27, 112, 0, 50, 250]]
        assert books() == before_drawer
        assert not books()["sales"]
        context.set_offline(False)
        go("/app/verticals")
        page.get_by_role("button", name="Superstores", exact=True).click()
        till = page.get_by_role("link", name="Open superstore till", exact=True)
        expect(till).to_have_attribute("href", "/sell")
        assert page.evaluate("localStorage.getItem('kan_vertical')") == "superstores"

    if register:
        go("/more/hardware")
        page.get_by_role("link", name="Open register", exact=True).tap()
        page.wait_for_url("**/sell")
    go("/app/products")
    page.get_by_label("Product name", exact=True).fill(product_name)
    page.get_by_label("Buy (UGX)", exact=True).fill("900" if args.kiosks else "2000" if args.bars else "4000")
    page.get_by_label("Sell (UGX)", exact=True).fill(str(unit_price))
    page.get_by_label("Opening qty", exact=True).fill(str(opening_stock))
    if args.superstores:
        page.get_by_label("Barcode (optional)", exact=True).fill(primary_barcode)
    if vertical_selected:
        page.get_by_label("Show in fast movers", exact=True).check()
    page.get_by_role("button", name="Save product", exact=True).click()
    expect(page.get_by_text("Product added.", exact=True)).to_be_visible()

    if args.superstores:
        go("/app/products")
        page.get_by_label("Product name", exact=True).fill(secondary_name)
        page.get_by_label("Buy (UGX)", exact=True).fill("1200")
        page.get_by_label("Sell (UGX)", exact=True).fill("2000")
        page.get_by_label("Opening qty", exact=True).fill("30")
        page.get_by_label("SKU / QR code (optional)", exact=True).fill(secondary_sku)
        page.get_by_role("button", name="Save product", exact=True).click()
        expect(page.get_by_text("Product added.", exact=True)).to_be_visible()

    page.evaluate("async () => { await navigator.serviceWorker.ready; }")
    page.reload(wait_until="networkidle")
    if args.groceries or args.food_shops:
        go("/customers")
        expect(page.get_by_text("Loading...", exact=True)).to_be_hidden(timeout=20000)
        page.get_by_role("button", name="+ Add", exact=True).click()
        page.get_by_placeholder("Name *", exact=True).fill(customer_name)
        page.get_by_role("button", name="Save customer", exact=True).click()
        expect(page.get_by_role("heading", name=customer_name, exact=True)).to_be_visible()
        customer_path = "/customers/" + books()["customers"][0]["id"]
        go(customer_path)
    for route in ["/sell", "/app/expenses", "/shift/close", "/app/orders", "/app/reports", "/app/products", "/customers", "/pin"]:
        go(route)
    for digit in "5678":
        press(page.get_by_role("button", name=digit, exact=True))
    page.wait_for_url("**/sell")
    context.set_offline(True)
    if vertical_selected:
        fast_movers = page.locator("section").filter(has=page.get_by_role("heading", name="Fast movers", exact=True))
        expect(fast_movers.get_by_role("button", name=re.compile(re.escape(product_name)))).to_be_visible()
    product = page.get_by_role("button", name=re.compile(re.escape(product_name))).first
    cart = page.get_by_role("complementary", name="Current sale")
    if args.width >= 1024:
        expect(cart).to_be_visible()
        assert cart.bounding_box()["x"] > product.bounding_box()["x"] + product.bounding_box()["width"]
    else:
        expect(cart).to_be_hidden()
    if args.superstores:
        scanner = page.get_by_role("textbox", name="Find item or scan barcode", exact=True)
        scanner.press_sequentially("99999999")
        scanner.press("Enter")
        expect(page.get_by_text("No active product matches this code", exact=True)).to_be_visible()
        expect(cart.get_by_role("button", name=re.compile("Charge UGX"))).to_have_count(0)
        expect(scanner).to_have_value("")
        expect(scanner).to_be_focused()
        for code in [primary_barcode, primary_barcode, secondary_sku]:
            scanner.press_sequentially(code)
            scanner.press("Enter")
            expect(scanner).to_have_value("")
            expect(scanner).to_be_focused()
            scanner.press("Enter")  # Extra suffix must not duplicate a line.
        page.get_by_role("button", name=re.compile(secondary_name)).first.click()
    else:
        press(product)
        press(page.get_by_role("button", name=f"Increase {product_name}", exact=True))
    expect(cart).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    press(page.get_by_role("button", name=f"Charge UGX {sale_total:,}", exact=True))
    if register:
        tap_amount(["1", "9", "Delete", "5"])
        expect(page.get_by_role("button", name="Record cash sale")).to_be_disabled()
        tap_amount("000")
        expect(page.get_by_label("Amount tendered", exact=True)).to_have_value("15000")
        expect(page.get_by_text("UGX 5,000", exact=True).last).to_be_visible()
        expect(page.get_by_role("button", name="Record cash sale")).to_be_in_viewport(ratio=1)
        assert not books()["sales"]
    if args.kiosks:
        page.get_by_role("textbox").last.fill("5000")
        expect(page.get_by_text("Change", exact=True)).to_be_visible()
        expect(page.get_by_text("UGX 2,000", exact=True)).to_be_visible()
    press(page.get_by_role("button", name="Record cash sale", exact=True))
    press(page.get_by_role("button", name="Receipt", exact=True))
    expect(page.get_by_role("button", name="Close receipt", exact=True)).to_be_visible()
    if args.superstores:
        saved = books()
        direct = page.get_by_role("button", name="Print via USB", exact=True)
        page.evaluate("window.cancelPrinter = true")
        direct.click()
        expect(page.get_by_text("Printer selection cancelled.", exact=True)).to_be_visible()
        assert page.evaluate("window.jobs.length") == 0
        page.evaluate("window.cancelPrinter = false; window.shortWrite = true")
        direct.click()
        expect(page.get_by_text(re.compile("Print may be incomplete"))).to_be_visible()
        assert page.evaluate("window.jobs.length") == 1
        page.evaluate("window.shortWrite = false")
        direct.click()
        expect(page.get_by_text(re.compile("Sent to the printer"))).to_be_visible()
        jobs = page.evaluate("window.jobs")
        assert len(jobs) == 2 and jobs[0] == jobs[1]
        for value in ["Audit Sugar", "Audit Soap", "Total: UGX 14,000", "Cash: UGX 14,000"]:
            assert value in jobs[1]
        assert books() == saved
    press(page.get_by_role("button", name="Close receipt", exact=True))
    drawer = page.get_by_role("button", name="Open cash drawer", exact=True)
    if args.superstores:
        assert page.evaluate("window.jobs.length") == 2
        assert page.evaluate("window.pulses") == []
        drawer.click()
        expect(page.get_by_text("Signal sent. Check the drawer.", exact=True)).to_be_visible()
        expect(drawer).to_have_count(0)
        assert page.evaluate("window.jobs.length") == 3
        assert books() == saved
    state = books()
    assert len(state["sales"]) == 1 and state["sales"][0]["total"] == sale_total
    if register:
        tender = state["tenders"][0]
        assert (tender["amount"], tender["amount_tendered"], tender["change"]) == (10000, 15000, 5000)
        go("/pos")
        page.wait_for_url("**/sell")
        assert books()["sales"] == state["sales"]
    primary = next(row for row in state["products"] if row["name"] == product_name)
    assert primary["stock_qty"] == opening_stock - 2
    if args.superstores:
        secondary = next(row for row in state["products"] if row["name"] == secondary_name)
        assert secondary["stock_qty"] == 28
        assert primary["barcode"] == primary_barcode
        assert {row["product_id"]: (row["qty"], row["line_total"]) for row in state["sale_lines"]} == {
            primary["id"]: (2, 10000), secondary["id"]: (2, 4000)
        }
        cash = state["tenders"][0]
        assert (cash["method"], cash["amount"], cash["change"]) == ("cash", 14000, 0)
        assert len(state["tenders"]) == 1 and not state["deni_ledger"]
        go("/sell")
        expect(page.get_by_role("button", name=re.compile(re.escape(product_name))).first).to_be_visible()
        expect(drawer).to_have_count(0)
        assert books()["sales"] == state["sales"] and books()["sale_lines"] == state["sale_lines"]
    assert any(row["table"] == "sales" and row["synced_at"] is None for row in state["outbox"])
    sale_id = state["sales"][0]["id"]
    sale_events = [row for row in state["outbox"] if row["row_id"] == sale_id or json.loads(row["payload"]).get("sale_id") == sale_id or json.loads(row["payload"]).get("ref_id") == sale_id]
    assert len(sale_events) >= 4
    assert len({row.get("batch_id") for row in sale_events}) == 1 and sale_events[0].get("batch_id")

    if args.kiosks:
        sale = state["sales"][0]
        tender = state["tenders"][0]
        assert not sale.get("customer_id") and not state["customers"] and not state["deni_ledger"]
        assert len(state["tenders"]) == 1 and tender["method"] == "cash"
        assert (tender["amount"], tender["amount_tendered"], tender["change"]) == (3000, 5000, 2000)
        go("/sell")
        expect(page.get_by_role("button", name=re.compile(re.escape(product_name))).first).to_be_visible()
        restored = books()
        assert restored["sales"] == state["sales"] and restored["tenders"] == state["tenders"]
        assert restored["products"][0]["stock_qty"] == 4
        assert any(row["table"] == "sales" and row["row_id"] == sale_id and row["synced_at"] is None
                   for row in restored["outbox"])

    expected_cash = 50000 + sale_total - 3000
    if args.groceries:
        page.get_by_role("button", name=re.compile(re.escape(product_name))).first.click()
        page.get_by_role("button", name="Charge UGX 5,000", exact=True).click()
        page.get_by_role("button", name="Credit", exact=True).click()
        expect(page.get_by_role("button", name="Put on deni", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Pick customer for credit", exact=True).click()
        page.get_by_role("button", name=re.compile("Grocery credit customer")).click()
        page.get_by_role("button", name="Put on deni", exact=True).click()
        expect(page.get_by_text("Sold", exact=True)).to_be_visible()
        state = books()
        expect(drawer).to_have_count(0)
        assert state["customers"][0]["balance"] == 5000
        assert state["products"][0]["stock_qty"] == 17
        assert sorted((row["method"], row["amount"]) for row in state["tenders"]) == [("cash", 10000), ("credit", 5000)]

        go(customer_path)
        page.get_by_role("button", name="Collect deni", exact=True).click()
        page.get_by_role("textbox").fill("2000")
        page.get_by_role("button", name="Collect UGX 2,000", exact=True).click()
        expect(page.get_by_text("Collected", exact=True)).to_be_visible()
        state = books()
        assert state["customers"][0]["balance"] == 3000
        assert sorted((row["type"], row["amount"]) for row in state["deni_ledger"]) == [("collection", -2000), ("sale_credit", 5000)]
        expected_cash += 2000

    if args.food_shops:
        page.get_by_role("button", name=re.compile(re.escape(product_name))).first.click()
        page.get_by_role("button", name="Charge UGX 5,000", exact=True).click()
        page.get_by_role("button", name="Split", exact=True).click()
        page.get_by_role("textbox").last.fill("2000")
        page.get_by_role("button", name="+ Add Cash UGX 2,000", exact=True).click()
        expect(page.get_by_role("button", name="Record sale", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Credit", exact=True).last.click()
        expect(page.get_by_role("button", name="+ Add Credit UGX 3,000", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Pick customer for credit", exact=True).click()
        page.get_by_role("button", name=re.compile(re.escape(customer_name))).click()
        page.get_by_role("button", name="+ Add Credit UGX 3,000", exact=True).click()
        page.get_by_role("button", name="Record sale", exact=True).click()
        expect(page.get_by_text("Sold", exact=True)).to_be_visible()
        state = books()
        customer = state["customers"][0]
        page.evaluate("window.shortWrite = true")
        drawer.click()
        expect(page.get_by_text(re.compile("Signal delivery uncertain"))).to_be_visible()
        expect(drawer).to_have_count(0)
        assert page.evaluate("window.jobs.length") == 1
        assert books() == state
        split_sale = next(row for row in state["sales"] if row.get("customer_id") == customer["id"])
        split = [row for row in state["tenders"] if row["sale_id"] == split_sale["id"]]
        assert sorted((row["method"], row["amount"]) for row in split) == [("cash", 2000), ("credit", 3000)]
        assert split_sale["total"] == sum(row["amount"] for row in split) == 5000
        assert customer["balance"] == 3000 and state["products"][0]["stock_qty"] == 17

        go(customer_path)
        page.get_by_role("button", name="Collect deni", exact=True).click()
        page.get_by_role("textbox").fill("1000")
        page.get_by_role("button", name="Collect UGX 1,000", exact=True).click()
        expect(page.get_by_text("Collected", exact=True)).to_be_visible()
        state = books()
        assert state["customers"][0]["balance"] == 2000
        assert sorted((row["type"], row["amount"]) for row in state["deni_ledger"]) == [("collection", -1000), ("sale_credit", 3000)]
        assert any(row["table"] == "sales" and row["row_id"] == split_sale["id"] and row["synced_at"] is None
                   for row in state["outbox"])
        expected_cash += 3000

    if args.bars:
        page.get_by_role("button", name=re.compile(re.escape(product_name))).first.click()
        page.get_by_role("button", name="Charge UGX 3,000", exact=True).click()
        page.get_by_role("button", name="MTN", exact=True).click()
        page.get_by_role("button", name="I received MoMo", exact=True).click()
        expect(page.get_by_text("Sold", exact=True)).to_be_visible()
        state = books()
        assert state["products"][0]["stock_qty"] == 17
        expect(drawer).to_have_count(0)
        assert sorted(row["total"] for row in state["sales"]) == [3000, 6000]
        assert sorted((row["method"], row["amount"]) for row in state["tenders"]) == [("cash", 6000), ("mtn_momo", 3000)]
        assert not state["customers"] and not state["deni_ledger"]
        momo_sale_id = next(row["sale_id"] for row in state["tenders"] if row["method"] == "mtn_momo")
        assert any(row["table"] == "sales" and row["row_id"] == momo_sale_id and row["synced_at"] is None
                   for row in state["outbox"])

    go("/app/expenses")
    page.get_by_label("Amount (UGX)", exact=True).fill("3000")
    page.get_by_label("Note", exact=True).fill("Audit transport")
    page.get_by_role("button", name="Save expense", exact=True).click()
    expect(page.get_by_text("Expense recorded.", exact=True)).to_be_visible()
    go("/shift/close")
    expected_row = page.get_by_text("Expected cash", exact=True).locator("..")
    expect(expected_row.get_by_text(f"UGX {expected_cash:,}", exact=True)).to_be_visible()
    if register:
        tap_amount(str(expected_cash))
    else:
        page.locator("input").fill(str(expected_cash))
    press(page.get_by_role("button", name="Close till", exact=True))
    expect(page.get_by_text("Till closed", exact=True)).to_be_visible()
    state = books()
    assert state["shifts"][0]["status"] == "closed"
    assert state["shifts"][0]["expected_cash"] == expected_cash and state["shifts"][0]["variance"] == 0

    # Fixtures for authorization tests stay in this disposable browser profile.
    page.evaluate("""async () => {
      const database=await new Promise(resolve=>{const request=indexedDB.open('duuka');request.onsuccess=()=>resolve(request.result);});
      const read=name=>new Promise(resolve=>{const request=database.transaction(name).objectStore(name).getAll();request.onsuccess=()=>resolve(request.result);});
      const owner=(await read('users'))[0],shop=(await read('shops'))[0],product=(await read('products'))[0];
      await new Promise((resolve,reject)=>{const tx=database.transaction(['users','products'],'readwrite');tx.objectStore('users').add({...owner,id:'audit-attendant',role:'attendant',shop_id:shop.id});tx.objectStore('products').add({...product,id:'audit-foreign-product',shop_id:'foreign-shop',name:'Foreign Secret Product'});tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
      database.close();localStorage.setItem('audit-owner-id',owner.id);localStorage.setItem('duuka_user_id','audit-attendant');localStorage.setItem('duuka_role','owner');
    }""")
    for route in ["/app/products", "/app/orders", "/app/reports", "/app/expenses"]:
        go(route)
        expect(page.get_by_text("Owner access required", exact=True)).to_be_visible()
        assert page.get_by_role("button", name="Save product", exact=True).count() == 0
    page.evaluate("localStorage.setItem('duuka_user_id',localStorage.getItem('audit-owner-id'))")
    go("/app/products")
    expect(page.get_by_role("heading", name=product_name, exact=True)).to_be_visible()
    expect(page.get_by_text("Foreign Secret Product", exact=True)).to_have_count(0)
    assert not errors, errors
    print(json.dumps({"offline_cash_sale": "passed", "stock": {row["name"]: row["stock_qty"] for row in state["products"]} if args.superstores else state["products"][0]["stock_qty"], "groceries": "passed" if args.groceries else None, "kiosks": "passed" if args.kiosks else None, "food_shops": "passed" if args.food_shops else None, "bars": "passed" if args.bars else None, "superstores": "passed" if args.superstores else None, "cash_expense": "passed", "expected_cash": expected_cash, "close_variance": 0, "attendant_dashboard_denial": "passed", "selected_shop_isolation": "passed", "page_errors": errors}))
    browser.close()
