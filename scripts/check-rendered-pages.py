"""Render built pages with Playwright and report HTTP, JS and overflow failures."""
import argparse
import os
from urllib.parse import parse_qs, urlparse
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("base", nargs="?", default="http://localhost:3100")
args = parser.parse_args()
routes = ["/", "/manage-sales", "/manage-inventory", "/payment", "/onlineshop", "/business-analytics", "/features", "/supported", "/pricing", "/devices", "/download", "/help", "/privacy", "/privacy-policy", "/terms", "/general-terms", "/merchant-terms", "/account-deletion", "/app/dashboard", "/app/workspace", "/app/products", "/app/products/bulk-csv", "/app/products/pricing", "/app/products/copy-branch", "/app/orders", "/app/reserved-orders", "/app/customers", "/app/expenses", "/app/purchases", "/app/purchases/orders", "/app/warehouse", "/app/bookings", "/app/production", "/app/notifications", "/app/reports", "/app/shops", "/app/staff", "/app/billing", "/app/settings", "/app/sign-in", "/app/signup", "/app/forgot-password", "/app/reset-password", "/app/business/branch", "/app/business/create", "/app/business/pair", "/stock/batches", "/stock/transfer", "/more/payments", "/app/store", "/shop/demo-duuka", "/discover", "/app/channels", "/app/alerts", "/offline", "/more/install", "/more/hardware", "/app/verticals", "/app/verticals/wave2", "/app/verticals/wave3", "/app/ai", "/app/assistant", "/app/banking", "/app/wallet", "/app/payments", "/support"]
routes.extend(["/settings/users", "/app/table-orders", "/app/laundry", "/app/fashion", "/app/serials"])
widths = [360, 375, 412, 1440]
failures = []
with sync_playwright() as p:
    options = {"headless": True, "args": ["--disable-features=BackForwardCache", "--renderer-process-limit=3"]}
    if os.environ.get("CHROME_PATH"):
        options["executable_path"] = os.environ["CHROME_PATH"]
    else:
        options["channel"] = "chrome"
    browser = p.chromium.launch(**options)
    try:
        context = browser.new_context(service_workers="block")
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        for width in widths:
            page.set_viewport_size({"width": width, "height": 800})
            for route in routes:
                errors.clear()
                try:
                    response = page.goto(args.base.rstrip("/") + route, wait_until="networkidle")
                    result = page.evaluate("({overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),text:document.body.innerText.slice(0,120)})")
                    if response.status != 200 or result["overflow"] or not result["text"] or errors:
                        failures.append({"width": width, "route": route, "status": response.status, **result, "errors": list(errors)})
                except Exception as error:
                    failures.append({"width": width, "route": route, "error": str(error)})
            print(f"Checked {len(routes)} routes at {width}px", flush=True)
        expect.set_options(timeout=20000)
        context.route("**/api/pair/create", lambda route: route.fulfill(status=503, json={"error": "isolated browser fixture"}))
        for width, label in [(360, "Open your till"), (1440, "Open till")]:
            page.set_viewport_size({"width": width, "height": 800})
            page.goto(args.base.rstrip("/") + "/", wait_until="networkidle")
            page.get_by_role("link", name=label, exact=True).first.click()
            page.wait_for_url("**/setup")
            expect(page.get_by_role("button", name="Join existing shop")).to_be_visible()
        page.get_by_role("button", name="Create new shop", exact=True).click()
        page.get_by_placeholder("Your name", exact=True).fill("Fixture owner")
        page.get_by_placeholder("Shop name (e.g. Entebbe Main)").fill("Vertical profile fixture")
        page.get_by_placeholder("Owner PIN (4-6 digits)").fill("5678")
        page.get_by_role("button", name="Create shop", exact=True).click()
        page.get_by_role("button", name="Continue to till", exact=True).click()
        page.wait_for_url("**/pin")
        page.wait_for_function("!localStorage.getItem('duuka_user_id')")
        page.goto(args.base.rstrip("/") + "/", wait_until="networkidle")
        page.get_by_role("link", name="Open till", exact=True).first.click()
        page.wait_for_url("**/pin")
        for digit in "5678":
            page.get_by_role("button", name=digit, exact=True).click()
        page.wait_for_url("**/shift/open")
        ticket_rows = []
        def laundry_fixture(route):
            if route.request.method == "GET":
                status = parse_qs(urlparse(route.request.url).query).get("status", ["open"])[0]
                route.fulfill(json={"tickets": [row for row in ticket_rows if (row["status"] == "collected") == (status == "collected")], "next": None})
                return
            command = route.request.post_data_json
            assert command["actor"]["pin"] == "5678"
            if command["action"] == "receive":
                ticket_rows.append({"id": command["requestId"], "number": len(ticket_rows) + 1,
                                    "customer_name": command["customerName"], "items": command["items"],
                                    "piece_count": command["pieceCount"], "status": "received"})
                ticket = ticket_rows[-1]
            else:
                ticket = next(row for row in ticket_rows if row["id"] == command["ticketId"])
                assert ticket["status"] == command["from"]
                ticket["status"] = {"received": "washing", "washing": "ready", "ready": "collected"}[ticket["status"]]
            route.fulfill(json={"id": ticket["id"], "replayed": False})

        context.route("**/api/platform/laundry*", laundry_fixture)
        fashion_jobs = []
        def fashion_fixture(route):
            if route.request.method == "GET":
                route.fulfill(json={"tickets": fashion_jobs, "next": None})
                return
            command = route.request.post_data_json
            assert command["action"] == "receive" and command["actor"]["pin"] == "5678"
            job = {"id": command["requestId"], "number": len(fashion_jobs) + 1,
                   "customer_name": command["customerName"], "items": command["items"],
                   "piece_count": command["pieceCount"], "status": "received",
                   "due_on": command["dueOn"], "measurements": command["measurements"]}
            fashion_jobs.append(job)
            route.fulfill(json={"id": job["id"], "replayed": False})

        context.route("**/api/platform/fashion*", fashion_fixture)
        serial_rows = []
        def serial_fixture(route):
            if route.request.method == "POST":
                command = route.request.post_data_json
                assert command["actor"]["pin"] == "5678" and command["productId"] == "device"
                serial_rows.append({"id": command["requestId"], "sale_id": command["saleId"], "serial": command["serial"],
                                    "product_name": "Test radio", "warranty_months": command["warrantyMonths"],
                                    "warranty_until": "2090-12-01", "status": "Within recorded term"})
                route.fulfill(json={"id": command["requestId"], "replayed": False})
                return
            query = parse_qs(urlparse(route.request.url).query)
            if "serial" in query:
                route.fulfill(json={"record": next(row for row in serial_rows if row["serial"] == query["serial"][0])})
            elif "sale" in query:
                sale_id = query["sale"][0]
                records = [row for row in serial_rows if row["sale_id"] == sale_id]
                route.fulfill(json={"sale": {"id": sale_id, "date": "2090-06-01T09:00:00Z", "total": 2500,
                    "status": "completed", "items": [{"id": "device", "name": "Test radio", "sold": 1,
                        "returned": 0, "available": 1 - len(records), "serials": records}]}})
            else:
                route.fulfill(json={"recent": []})

        context.route("**/api/platform/serials*", serial_fixture)
        page.evaluate("localStorage.setItem('duuka_device_token', 'render-fixture')")
        furniture_orders = {}
        def furniture_inbox(route):
            if route.request.method == "GET":
                route.fulfill(json={"orders": list(furniture_orders.values()), "next": None})
                return
            command = route.request.post_data_json
            order = furniture_orders[command["orderId"]]
            assert command["revision"] == order["revision"] and command["actor"]["pin"] == "5678"
            expected = {"pending": "confirmed", "confirmed": "preparing",
                        "preparing": "in_transit", "in_transit": "delivered"}
            assert command["to"] == expected[order["status"]]
            order["status"] = command["to"]
            order["revision"] += 1
            if order["status"] == "confirmed":
                order["reservations"] = [{"id": "chair-stock", "product_id": "chair", "quantity": 2, "batchCode": ""}]
            if order["status"] == "in_transit":
                assert command["tracking"] == "VAN-23"
                order["tracking_number"] = command["tracking"]
            if order["status"] == "delivered":
                assert command["cash"] == 205000 and command["handedOver"] and command["shiftId"] == "furniture-shift"
                order["sale"] = {"id": "furniture-till-sale", "status": "completed"}
            route.fulfill(json={"status": order["status"]})

        context.route("**/api/platform/storefront?*", lambda route: route.fulfill(
            json={"shopName": "Furniture fixture", "publication": None, "products": [], "moreProducts": False}))
        context.route("**/api/platform/store-orders?*", furniture_inbox)
        context.route("**/api/platform/store-orders", furniture_inbox)
        context.route("**/api/sync*", lambda route: route.fulfill(status=503, json={"error": "browser fixture"}))
        page.evaluate("""() => new Promise((resolve, reject) => {
            const open = indexedDB.open('duuka');
            open.onerror = () => reject(open.error);
            open.onsuccess = () => {
                const connection = open.result;
                const transaction = connection.transaction(['shifts', 'outbox'], 'readwrite');
                transaction.objectStore('outbox').clear();
                transaction.objectStore('shifts').put({
                    id: 'furniture-shift', status: 'open', opening_float: 10000,
                    user_id: localStorage.getItem('duuka_user_id'), shop_id: localStorage.getItem('duuka_shop_id')
                });
                transaction.oncomplete = () => { connection.close(); resolve(); };
                transaction.onerror = () => { connection.close(); reject(transaction.error); };
            };
        })""")
        factory = {"versions": [], "rows": []}
        def factory_recipes(route):
            products = [{"id": "frame", "name": "Steel frame", "unit": "pc", "active": True},
                        {"id": "steel", "name": "Steel bar", "unit": "pc", "active": True}]
            if route.request.method == "GET":
                route.fulfill(json={"products": products, "versions": factory["versions"],
                                    "stock": [{"id": "steel", "unit": "pc", "available": 12}]})
                return
            command = route.request.post_data_json
            assert command["outputId"] == "frame" and command["yieldQty"] == 3
            assert command["ingredients"] == [{"productId": "steel", "quantity": 1}]
            assert command["actor"]["pin"] == "5678"
            factory["shop"] = command["shopId"]
            factory["versions"] = [{"id": "frame-v1", "version": 1, "yield_qty": 3, "output_unit": "pc",
                                    "output_name": "Steel frame", "ingredients": [
                                        {"productId": "steel", "name": "Steel bar", "quantity": 1, "unit": "pc",
                                         "unitCost": 1017}
                                    ]}]
            route.fulfill(json={"id": "frame-v1"})

        def factory_runs(route):
            if route.request.method == "GET":
                route.fulfill(json={"rows": factory["rows"], "next": "", "warehouses": []})
                return
            command = route.request.post_data_json
            assert command["recipeId"] == "frame-v1" and command["shopId"] == factory["shop"]
            assert command["runs"] == 2 and command["usable"] == 5
            assert command["confirmed"] and command["actor"]["pin"] == "5678"
            factory["rows"] = [{"id": "run-frame", "batch_code": command["code"], "product_name": "Steel frame",
                                "unit": "pc", "qty_produced": 5, "cost_ugx": 2034, "notes": command["reason"],
                                "manifest": {"day": "2026-12-17", "recipeVersion": 1, "wasteQty": 1,
                                             "inputs": [{"name": "Steel bar", "quantity": 2, "unit": "pc",
                                                         "batchCode": "STEEL-1", "unitCost": 1017}],
                                             "outputs": [{"batchId": "frame-a", "quantity": 4, "unitCost": 407},
                                                         {"batchId": "frame-b", "quantity": 1, "unitCost": 406}]}}]
            route.fulfill(json={"id": "run-frame"})

        context.route("**/api/platform/recipes*", factory_recipes)
        context.route("**/api/platform/production*", factory_runs)
        for number, width in enumerate([360, 1440], start=1):
            page.set_viewport_size({"width": width, "height": 800})
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Bakeries", exact=True).click()
            page.get_by_role("link", name="Open bakery production", exact=True).click()
            expect(page.get_by_role("heading", name="Production & recipes", exact=True)).to_be_visible()
            print(f"Bakery production entry passed at {width}px", flush=True)
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Spas and salons", exact=True).click()
            page.get_by_role("link", name="Open spa and salon bookings", exact=True).click()
            expect(page.get_by_role("heading", name="Bookings & appointments", exact=True)).to_be_visible()
            print(f"Spa and salon bookings entry passed at {width}px", flush=True)
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Laundries", exact=True).click()
            page.get_by_role("link", name="Open laundry tickets", exact=True).click()
            expect(page.get_by_role("heading", name="Laundry tickets", exact=True)).to_be_visible()
            page.get_by_label("Customer name", exact=True).fill("Laundry customer")
            page.get_by_label("Item description", exact=True).fill("Three shirts")
            page.get_by_label("Piece count", exact=True).fill("3")
            page.get_by_label("Current owner PIN", exact=True).fill("5678")
            page.get_by_role("button", name="Record drop-off", exact=True).click()
            for button, current, following in [
                ("Start washing", "Received", "Washing"), ("Mark ready", "Washing", "Ready")
            ]:
                expect(page.get_by_role("heading", name=f"Ticket #{number} · {current}", exact=True)).to_be_visible()
                page.get_by_label("Current owner PIN", exact=True).fill("5678")
                page.get_by_role("button", name=button, exact=True).click()
                expect(page.get_by_role("heading", name=f"Ticket #{number} · {following}", exact=True)).to_be_visible()
            page.get_by_label("Current owner PIN", exact=True).fill("5678")
            page.get_by_role("button", name="Mark collected", exact=True).click()
            expect(page.get_by_text("Confirm that all 3 pieces were handed over.", exact=True)).to_be_visible()
            page.get_by_role("button", name="Confirm collection", exact=True).click()
            expect(page.get_by_role("heading", name=f"Ticket #{number} · Ready", exact=True)).to_have_count(0)
            page.get_by_role("combobox", name="Ticket list").select_option("collected")
            expect(page.get_by_role("heading", name=f"Ticket #{number} · Collected", exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            print(f"Laundry drop-off and collection passed at {width}px", flush=True)
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Fashion shops", exact=True).click()
            page.get_by_role("link", name="Open fashion jobs", exact=True).click()
            expect(page.get_by_role("heading", name="Fashion jobs", exact=True)).to_be_visible()
            page.get_by_label("Customer name", exact=True).fill("Tailoring customer")
            page.get_by_label("Job description", exact=True).fill("Tailored shirt")
            page.get_by_label("Due date", exact=True).fill("2090-06-12")
            page.get_by_label("Measurements with units", exact=True).fill(f"Chest {95 + number} cm")
            page.get_by_label("Current owner PIN", exact=True).fill("5678")
            page.get_by_role("button", name="Save job", exact=True).click()
            expect(page.get_by_role("heading", name=f"Job #{number} · Received", exact=True)).to_be_visible()
            expect(page.get_by_text(f"Chest {95 + number} cm", exact=True)).to_be_visible()
            expect(page.get_by_text("Due 2090-06-12", exact=True).first).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            print(f"Fashion job entry passed at {width}px", flush=True)
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Electrical & electronics", exact=True).click()
            page.get_by_role("link", name="Open serials and warranties", exact=True).click()
            expect(page.get_by_role("heading", name="Serials & warranties", exact=True)).to_be_visible()
            expect(page.get_by_label("Receipt sale ID", exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            page.get_by_label("Receipt sale ID", exact=True).fill(f"fixture-sale-{number}")
            page.get_by_role("button", name="Find sale", exact=True).click()
            page.get_by_label("Sold item", exact=True).select_option("device")
            code = f"RADIO00{number}"
            page.get_by_label("Serial number", exact=True).fill(code)
            page.get_by_label("Warranty months (0 for none)", exact=True).fill("6")
            page.get_by_label("Current owner PIN", exact=True).fill("5678")
            page.get_by_role("button", name="Register serial", exact=True).click()
            expect(page.get_by_text("Serial registered.", exact=True)).to_be_visible()
            expect(page.get_by_text(f"Test radio · {code}", exact=True)).to_be_visible()
            page.get_by_label("Serial to find", exact=True).fill(code)
            page.get_by_role("button", name="Find serial", exact=True).click()
            expect(page.get_by_text("Within recorded term · Ends 2090-12-01", exact=True)).to_have_count(2)
            print(f"Electrical registration and lookup passed at {width}px", flush=True)
            order_id = f"furniture-order-{number}"
            furniture_orders.clear()
            furniture_orders[order_id] = {
                "id": order_id, "created_at": "2026-12-17T09:00:00Z", "customer_phone": "0700000000",
                "delivery_band": "Entebbe", "subtotal": 200000, "delivery_fee": 5000, "total": 205000,
                "status": "pending", "revision": 0, "tracking_number": "", "trackingPath": f"/shop/track/{order_id}/private",
                "checkout_source": None, "sale": None, "reservations": [],
                "items": [{"id": "chairs", "product_id": "chair", "name": "Dining chair", "quantity": 2, "line_total": 200000}],
            }
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Furniture shops", exact=True).click()
            page.get_by_role("link", name="Open furniture deliveries", exact=True).click()
            page.wait_for_url("**/app/store#store-orders")
            inbox = page.get_by_role("region", name="Online order inbox")
            expect(inbox.get_by_role("heading", name="Online order inbox", exact=True)).to_be_visible()
            order = inbox.locator("details").filter(has_text=order_id)
            order.locator("summary").click()
            expect(order.get_by_text("Total UGX 205,000", exact=True)).to_be_visible()
            for action, label in [("Confirm and reserve stock", "Confirmed"), ("Mark preparing", "Preparing"),
                                  ("Dispatch shipment", "Out for delivery"), ("Record delivery and cash", "Delivered")]:
                order.get_by_role("button", name=action, exact=True).click()
                if action == "Dispatch shipment":
                    order.get_by_label("Tracking reference", exact=True).fill("VAN-23")
                if action == "Record delivery and cash":
                    expect(order.get_by_role("link", name="Open buyer tracking link")).to_have_attribute("href", f"/shop/track/{order_id}/private")
                    order.get_by_label("All goods handed over to the buyer").check()
                    order.get_by_label("Cash received into the till (UGX)", exact=True).fill("205000")
                order.get_by_label("Fulfilment owner PIN", exact=True).fill("5678")
                order.get_by_role("button", name=f"Save {label.lower()}", exact=True).click()
                expect(order.locator("summary")).to_contain_text(label)
            expect(order.get_by_text("Till sale furniture-till-sale · completed", exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            print(f"Furniture stock reservation, dispatch and cash delivery passed at {width}px", flush=True)
            factory.update(versions=[], rows=[])
            page.goto(args.base.rstrip("/") + "/app/verticals", wait_until="networkidle")
            page.get_by_role("button", name="Factories", exact=True).click()
            page.get_by_role("link", name="Open factory production", exact=True).click()
            page.wait_for_url("**/app/production")
            expect(page.get_by_role("heading", name="Recipes and bills of materials", exact=True)).to_be_visible()
            page.get_by_role("combobox", name="Output product", exact=True).select_option("frame")
            page.get_by_label("Batch yield (pc)", exact=True).fill("3")
            page.get_by_role("combobox", name="Ingredient product", exact=True).select_option("steel")
            page.get_by_role("button", name="Add ingredient", exact=True).click()
            page.get_by_label("Owner PIN", exact=True).fill("5678")
            page.get_by_role("button", name="Save recipe version", exact=True).click()
            expect(page.get_by_text("Recipe version saved.", exact=True)).to_be_visible()
            page.get_by_label("Number of batches", exact=True).fill("2")
            expect(page.get_by_text("Steel frame · Version 1 · Expected 6 pc", exact=True)).to_be_visible()
            code = f"FRAME-{number}"
            page.get_by_label("Production batch code", exact=True).fill(code)
            page.get_by_label("Usable output (pc)", exact=True).fill("5")
            page.get_by_label("Reason for waste or lost output", exact=True).fill("One frame failed inspection")
            page.get_by_role("checkbox", name="I confirm the ingredients were used and this usable output was counted").check()
            page.get_by_label("Owner PIN for production", exact=True).fill("5678")
            page.get_by_role("button", name="Post production run", exact=True).click()
            page.get_by_text(f"{code} · Steel frame · 5 pc · 2026-12-17", exact=True).click()
            expect(page.get_by_text("Recipe version 1 · Input cost UGX 2,034 · Waste 1 pc", exact=True)).to_be_visible()
            expect(page.get_by_text("Steel bar · 2 pc · STEEL-1 · UGX 1,017 per pc", exact=True)).to_be_visible()
            expect(page.get_by_text("frame-a · 4 pc at UGX 407 each", exact=True)).to_be_visible()
            expect(page.get_by_text("frame-b · 1 pc at UGX 406 each", exact=True)).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            print(f"Factory BOM, counted output and batch history passed at {width}px", flush=True)
            page.evaluate("""() => new Promise((resolve, reject) => {
                const open = indexedDB.open('duuka');
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const connection = open.result;
                    const tx = connection.transaction(['sales', 'sale_lines', 'tenders', 'stock_movements', 'products', 'batches', 'warehouses'], 'readwrite');
                    const shop = localStorage.getItem('duuka_shop_id');
                    const sales = tx.objectStore('sales');
                    for (const [id, branch, at, total, status] of [
                        ['report-before', shop, '2026-12-16T20:59:59Z', 9000, 'completed'],
                        ['report-sale', shop, '2026-12-16T21:00:00Z', 12000, 'completed'],
                        ['report-void', shop, '2026-12-17T11:00:00Z', 7000, 'voided'],
                        ['report-foreign', 'other-branch', '2026-12-17T12:00:00Z', 99000, 'completed'],
                        ['report-after', shop, '2026-12-17T21:00:00Z', 8000, 'completed'],
                    ]) sales.put({id, shop_id: branch, created_at: at, total, status,
                        user_id: status === 'voided' ? 'previous-staff' : localStorage.getItem('duuka_user_id')});
                    tx.objectStore('sale_lines').put({id: 'report-line', sale_id: 'report-sale',
                        product_id: 'fixture-item', qty: 3, unit_price: 4000, buying_price_snapshot: 1000, line_total: 12000});
                    tx.objectStore('tenders').put({id: 'report-tender', sale_id: 'report-sale', method: 'cash', amount: 12000});
                    tx.objectStore('stock_movements').put({id: 'ret:report:report-line', shop_id: shop,
                        product_id: 'fixture-item', ref_id: 'report-sale', type: 'sale_return',
                        created_at: '2026-12-17T20:59:59Z', qty_delta: 1});
                    const products = tx.objectStore('products');
                    products.put({id: 'inventory-fixture', shop_id: shop, name: 'Inventory fixture', unit: 'pc',
                        active: true, reorder_level: 1, buying_price: 1200, selling_price: 2000, stock_qty: 99});
                    products.put({id: 'inventory-short', shop_id: shop, name: 'Shortage fixture', unit: 'pc',
                        active: true, reorder_level: 0, buying_price: 500, selling_price: 800, stock_qty: -1});
                    products.put({id: 'inventory-foreign', shop_id: 'other-branch', name: 'Foreign inventory fixture',
                        unit: 'pc', buying_price: 20000, selling_price: 30000, stock_qty: 10});
                    tx.objectStore('warehouses').put({id: 'inventory-warehouse', shop_id: shop, name: 'Fixture store', active: true});
                    tx.objectStore('batches').put({id: 'inventory-lot', shop_id: shop, product_id: 'inventory-fixture',
                        warehouse_id: 'inventory-warehouse', ledger_tracked: true, unit_cost: 1017, quantity: 77});
                    const stock = tx.objectStore('stock_movements');
                    stock.put({id: 'posted-void', shop_id: shop, product_id: 'inventory-fixture', type: 'void',
                        ref_id: 'report-void', created_at: '2026-12-17T21:00:00Z', qty_delta: 1});

                    for (const [id, product_id, batch_id, created_at, qty_delta] of [
                        ['inventory-receive', 'inventory-fixture', 'inventory-lot', '2026-12-16T10:00:00Z', 3],
                        ['inventory-sale', 'inventory-fixture', 'inventory-lot', '2026-12-16T20:59:59Z', -1],
                        ['inventory-after', 'inventory-fixture', 'inventory-lot', '2026-12-16T21:00:00Z', -1],
                        ['inventory-short-move', 'inventory-short', null, '2026-12-16T20:59:59Z', -1],
                    ]) stock.put({id, shop_id: shop, product_id, batch_id, created_at, qty_delta});
                    tx.oncomplete = () => { connection.close(); resolve(); };
                    tx.onerror = () => { connection.close(); reject(tx.error); };
                };
            })""")
            page.evaluate("""() => new Promise((resolve, reject) => {
                const open = indexedDB.open('duuka');
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const connection = open.result;
                    const tx = connection.transaction(['customers', 'deni_ledger', 'expenses', 'cash_movements'], 'readwrite');
                    const shop = localStorage.getItem('duuka_shop_id');
                    tx.objectStore('customers').put({id: 'report-customer', shop_id: shop, name: 'Deni fixture', balance: 90000});
                    tx.objectStore('customers').put({id: 'foreign-customer', shop_id: 'other-branch', name: 'Foreign deni fixture'});
                    for (const [id, branch, created_at, type, amount] of [
                        ['before', shop, '2026-12-16T20:59:59Z', 'sale_credit', 12000],
                        ['credit', shop, '2026-12-16T21:00:00Z', 'sale_credit', 6000],
                        ['payment', shop, '2026-12-17T10:00:00Z', 'collection', -4000],
                        ['void', shop, '2026-12-17T12:00:00Z', 'void', -1000],
                        ['return', shop, '2026-12-17T20:59:59Z', 'sale_return', -2000],
                        ['after', shop, '2026-12-17T21:00:00Z', 'collection', -5000],
                        ['foreign', 'other-branch', '2026-12-17T10:00:00Z', 'sale_credit', 99000],
                    ]) tx.objectStore('deni_ledger').put({id: 'report-deni-' + id, shop_id: branch,
                        customer_id: 'report-customer', created_at, type, amount});
                    for (const [id, branch, incurred_at, category, amount] of [
                        ['expense-before', shop, '2026-12-16T20:59:59Z', 'Rent', 80000],
                        ['expense-mirrored', shop, '2026-12-16T21:00:00Z', 'Transport', 7000],
                        ['expense-day', shop, '2026-12-17T08:00:00Z', 'Transport', 3000],
                        ['expense-foreign', 'other-branch', '2026-12-17T10:00:00Z', 'Transport', 90000],
                    ]) tx.objectStore('expenses').put({id, shop_id: branch, incurred_at, category, amount});
                    for (const [id, type, amount] of [
                        ['expense-mirrored', 'expense', 7000],
                        ['expense-cash-only', 'expense', 2000],
                        ['cash-draw-excluded', 'draw', 8000],
                    ]) tx.objectStore('cash_movements').put({id, shop_id: shop, type, amount,
                        created_at: '2026-12-17T20:59:59Z', reason: 'Expense fixture'});
                    for (const [id, shop_id, type, amount, created_at] of [
                        ['statement-collection', shop, 'collection_cash', 6000, '2026-12-25T21:00:00Z'],
                        ['statement-refund', shop, 'refund', 2000, '2026-12-26T10:00:00Z'],
                        ['statement-previous', shop, 'draw', 9000, '2026-12-25T20:59:59Z'],
                        ['statement-foreign', 'other-branch', 'draw', 70000, '2026-12-26T10:00:00Z'],
                    ]) tx.objectStore('cash_movements').put({id, shop_id, type, amount, created_at});
                    tx.oncomplete = () => { connection.close(); resolve(); };
                    tx.onerror = () => { connection.close(); reject(tx.error); };
                };
            })""")
            page.goto(args.base.rstrip("/") + "/app/reports", wait_until="networkidle")
            report = page.get_by_role("region", name="Sales report", exact=True)
            page.get_by_label("From date", exact=True).fill("2026-12-17")
            page.get_by_label("To date", exact=True).fill("2026-12-17")
            daily = report.get_by_role("row").filter(has_text="UGX 8,000").filter(has_text="2026-12-17")
            expect(daily).to_contain_text("UGX 12,000")
            expect(daily).to_contain_text("UGX 4,000")
            expect(report.get_by_text("UGX 99,000", exact=True)).to_have_count(0)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert csv.splitlines()[1:] == [
                "2026-12-17,1,12000,4000,8000,Branch: Vertical profile fixture,2026-12-17,2026-12-17"
            ], csv
            page.evaluate("window.print = () => { window.reportPrinted = true; }")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(daily).to_be_visible()
                expect(page.get_by_label("From date", exact=True)).to_be_hidden()
                expect(page.get_by_role("navigation", name="Dashboard navigation").first).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            page.get_by_label("To date", exact=True).fill("2026-12-16")
            expect(report.get_by_role("alert")).to_contain_text("Choose a valid date range")
            expect(page.get_by_role("button", name="Export CSV", exact=True)).to_be_disabled()
            print(f"Branch sales ledger, Uganda dates, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Transactions", exact=True).click()
            transactions = page.get_by_role("region", name="Transactions", exact=True)
            expect(transactions.get_by_label("From date", exact=True)).to_have_value("")
            transactions.get_by_label("From date", exact=True).fill("2026-12-17")
            transactions.get_by_label("To date", exact=True).fill("2026-12-17")
            ledger_rows = transactions.get_by_role("row")
            expect(ledger_rows).to_have_count(4)
            expect(ledger_rows.filter(has_text="report-sale")).to_contain_text("2026-12-17 00:00:00")
            expect(ledger_rows.filter(has_text="report-void")).to_contain_text("Voided sale")
            expect(ledger_rows.filter(has_text="ret:report")).to_contain_text("Return")
            expect(ledger_rows.filter(has_text="report-foreign")).to_have_count(0)
            expect(transactions.get_by_text("UGX 8,000", exact=True)).to_be_visible()
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert [line.split(",")[:5] for line in csv.splitlines()[1:]] == [
                ["2026-12-17 23:59:59", "Ref: ret:report", "Return", "4000", "-4000"],
                ["2026-12-17 14:00:00", "Ref: report-void", "Voided sale", "7000", "0"],
                ["2026-12-17 00:00:00", "Ref: report-sale", "Completed sale", "12000", "12000"],
            ], csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(ledger_rows.filter(has_text="report-sale")).to_be_visible()
                expect(transactions.get_by_label("From date", exact=True)).to_be_hidden()
                expect(page.get_by_role("navigation", name="Dashboard navigation").first).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            transactions.get_by_label("To date", exact=True).fill("2026-12-16")
            expect(transactions.get_by_role("alert")).to_contain_text("Choose a valid date range")
            expect(page.get_by_role("button", name="Export CSV", exact=True)).to_be_disabled()
            print(f"Transactions ledger, Uganda dates, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Customers & deni", exact=True).click()
            customers = page.get_by_role("region", name="Customers & deni", exact=True)
            customers.get_by_label("From date", exact=True).fill("2026-12-17")
            customers.get_by_label("To date", exact=True).fill("2026-12-17")
            row = customers.get_by_role("row").filter(has_text="Deni fixture")
            expect(row.get_by_role("cell")).to_have_text([
                "Deni fixture", "UGX 12,000", "UGX 6,000", "UGX 4,000", "UGX 3,000", "UGX 11,000"
            ])
            expect(customers.get_by_text("Foreign deni fixture", exact=True)).to_have_count(0)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert "Customer: Deni fixture,12000,6000,4000,3000,11000,Branch: Vertical profile fixture,2026-12-17,2026-12-17" in csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(row).to_be_visible()
                expect(customers.get_by_label("From date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Customer deni ledger, branch scope, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Expenses", exact=True).click()
            expenses = page.get_by_role("region", name="Expenses", exact=True)
            expenses.get_by_label("From date", exact=True).fill("2026-12-17")
            expenses.get_by_label("To date", exact=True).fill("2026-12-17")
            transport = expenses.get_by_role("row").filter(has_text="Transport")
            expect(transport.get_by_role("cell")).to_have_text(["Transport", "2", "UGX 10,000"])
            expect(expenses.get_by_text("UGX 12,000", exact=True)).to_be_visible()
            expect(expenses.get_by_role("row")).to_have_count(3)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert csv.splitlines()[1:] == [
                "Category: Transport,2,10000,Branch: Vertical profile fixture,2026-12-17,2026-12-17",
                "Category: Cash drawer,1,2000,Branch: Vertical profile fixture,2026-12-17,2026-12-17",
            ], csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(transport).to_be_visible()
                expect(expenses.get_by_label("From date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Expenses deduplication, branch scope, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Inventory valuation", exact=True).click()
            inventory = page.get_by_role("region", name="Inventory valuation", exact=True)
            inventory.get_by_label("As of date", exact=True).fill("2026-12-16")
            lot_row = inventory.get_by_role("row").filter(has_text="Inventory fixture")
            expect(lot_row.get_by_role("cell")).to_have_text([
                "Inventory fixture", "2 pc", "UGX 2,034", "UGX 4,000", "Recorded lots"
            ])
            expect(inventory.get_by_role("row").filter(has_text="Shortage fixture")).to_contain_text("Includes estimates")
            expect(inventory.get_by_text("Foreign inventory fixture", exact=True)).to_have_count(0)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert "Product: Inventory fixture,pc,2,2034,4000,Recorded lots,Branch: Vertical profile fixture,2026-12-16" in csv
            assert "Product: Shortage fixture,pc,-1,-500,-800,Includes estimates" in csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(lot_row).to_be_visible()
                expect(inventory.get_by_label("As of date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Inventory ledger, lot costs, date cutoff, CSV and print passed at {width}px", flush=True)
            purchase_queries = []
            def purchase_report_fixture(route):
                query = parse_qs(urlparse(route.request.url).query)
                purchase_queries.append(query)
                assert query["report"] == ["purchases"] and query["shop"] == [report_shop]
                rows = [
                    {"id": "receipt-report", "day": "2026-12-17", "reference": "RECEIPT-1", "supplier": "Fixture supplier",
                     "kind": "Receipt", "amount": 12000},
                    {"id": "return-report", "day": "2026-12-17", "reference": "RETURN-1", "supplier": "Fixture supplier",
                     "kind": "Supplier return", "amount": -4000},
                    {"id": "other-day", "day": "2026-12-16", "reference": "EARLIER-1", "supplier": "Fixture supplier",
                     "kind": "Receipt", "amount": 9000},
                ]
                route.fulfill(json={"rows": [row for row in rows if
                    query.get("from", [""])[0] <= row["day"] <= query.get("to", ["9999-12-31"])[0]]})
            report_shop = page.evaluate("localStorage.getItem('duuka_shop_id')")
            context.route("**/api/platform/purchases?*", purchase_report_fixture)
            try:
                page.get_by_role("tab", name="Purchases", exact=True).click()
                purchases = page.get_by_role("region", name="Purchases", exact=True)
                purchases.get_by_label("From date", exact=True).fill("2026-12-17")
                purchases.get_by_label("To date", exact=True).fill("2026-12-17")
                expect(purchases.get_by_text("UGX 8,000", exact=True)).to_be_visible()
                expect(purchases.get_by_text("EARLIER-1", exact=True)).to_have_count(0)
                with page.expect_download() as download:
                    page.get_by_role("button", name="Export CSV", exact=True).click()
                csv = download.value.path().read_text(encoding="utf-8")
                assert "2026-12-17,Supplier: Fixture supplier,Ref: RECEIPT-1,Receipt,12000" in csv
                assert "2026-12-17,Supplier: Fixture supplier,Ref: RETURN-1,Supplier return,-4000" in csv
                assert "EARLIER-1" not in csv
                assert purchase_queries[-1]["from"] == purchase_queries[-1]["to"] == ["2026-12-17"]
                page.evaluate("window.reportPrinted = false")
                page.get_by_role("button", name="Print", exact=True).click()
                assert page.evaluate("window.reportPrinted")
                page.emulate_media(media="print")
                try:
                    expect(purchases.get_by_text("RETURN-1", exact=True)).to_be_visible()
                    expect(purchases.get_by_label("From date", exact=True)).to_be_hidden()
                finally:
                    page.emulate_media(media="screen")
            finally:
                context.unroute("**/api/platform/purchases?*", purchase_report_fixture)
            print(f"Purchases posted receipts, returns, date filters, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Refunds & voids", exact=True).click()
            refunds = page.get_by_role("region", name="Refunds & voids", exact=True)
            refunds.get_by_label("From date", exact=True).fill("2026-12-18")
            refunds.get_by_label("To date", exact=True).fill("2026-12-18")
            expect(refunds.get_by_role("row").filter(has_text="report-void")).to_contain_text("UGX 7,000")
            expect(refunds.get_by_text("ret:report", exact=True)).to_have_count(0)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert csv.splitlines()[1:] == ["2026-12-18,Ref: report-void,Void,7000,Branch: Vertical profile fixture"]
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(refunds.get_by_text("report-void", exact=True)).to_be_visible()
                expect(refunds.get_by_label("From date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            refunds.get_by_label("From date", exact=True).fill("2026-12-17")
            refunds.get_by_label("To date", exact=True).fill("2026-12-17")
            expect(refunds.get_by_role("row").filter(has_text="ret:report")).to_contain_text("UGX 4,000")
            expect(refunds.get_by_text("report-void", exact=True)).to_have_count(0)
            print(f"Refunds and voids posting dates, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Staff sales", exact=True).click()
            staff = page.get_by_role("region", name="Staff sales", exact=True)
            staff.get_by_label("From date", exact=True).fill("2026-12-17")
            staff.get_by_label("To date", exact=True).fill("2026-12-17")
            seller = staff.get_by_role("row").filter(has_text="Fixture owner")
            expect(seller.get_by_role("cell")).to_have_text(["Fixture owner", "1", "0", "UGX 12,000"])
            expect(staff.get_by_role("row").filter(has_text="Unattributed staff").get_by_role("cell")).to_have_text([
                "Unattributed staff", "0", "1", "UGX 0"
            ])
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert "Staff: Fixture owner,1,0,12000,Branch: Vertical profile fixture,2026-12-17,2026-12-17" in csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(seller).to_be_visible()
                expect(staff.get_by_label("From date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Staff sales attribution, branch scope, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Warehouses", exact=True).click()
            warehouse = page.get_by_role("region", name="Warehouses", exact=True)
            warehouse.get_by_label("As of date", exact=True).fill("2026-12-16")
            location = warehouse.get_by_role("row").filter(has_text="Fixture store")
            expect(location.get_by_role("cell")).to_have_text([
                "Fixture store", "Inventory fixture", "2 pc", "UGX 2,034", "Recorded lot"
            ])
            expect(warehouse.get_by_role("row").filter(has_text="Shortage fixture")).to_contain_text("Till / unassigned")
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert "Location: Fixture store,Product: Inventory fixture,pc,2,2034,Recorded lot,Branch: Vertical profile fixture,2026-12-16" in csv
            assert "Location: Till / unassigned,Product: Shortage fixture,pc,-1,-500,Estimate" in csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(location).to_be_visible()
                expect(warehouse.get_by_label("As of date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Warehouse location ledger, Uganda cutoff, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Restock queue", exact=True).click()
            restock = page.get_by_role("region", name="Restock queue", exact=True)
            restock.get_by_label("As of date", exact=True).fill("2026-12-16")
            shortage = restock.get_by_role("row").filter(has_text="Shortage fixture")
            expect(shortage.get_by_role("cell")).to_have_text(["Shortage fixture", "-1 pc", "0", "Out"])
            expect(restock.get_by_text("Inventory fixture", exact=True)).to_have_count(0)
            restock.get_by_label("As of date", exact=True).fill("2026-12-17")
            expect(restock.get_by_role("row").filter(has_text="Inventory fixture").get_by_role("cell")).to_have_text([
                "Inventory fixture", "1 pc", "1", "Low"
            ])
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert "Product: Inventory fixture,pc,1,1,Low,Branch: Vertical profile fixture,2026-12-17" in csv
            assert "Product: Shortage fixture,pc,-1,0,Out" in csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(shortage).to_be_visible()
                expect(restock.get_by_label("As of date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Restock ledger levels, Uganda cutoff, CSV and print passed at {width}px", flush=True)
            transfer_shop = page.evaluate("localStorage.getItem('duuka_shop_id')")
            def transfer_report_fixture(route):
                query = parse_qs(urlparse(route.request.url).query)
                assert query["shop"] == [transfer_shop] and query["report"] == ["transfers"]
                rows = [
                    {"id": "transfer-report", "day": "2026-12-17", "from": "Vertical profile fixture",
                     "to": "Fixture destination", "status": "Received", "items": 2},
                    {"id": "transfer-earlier", "day": "2026-12-16", "from": "Fixture source",
                     "to": "Vertical profile fixture", "status": "Cancelled", "items": 1},
                ]
                route.fulfill(json={"rows": [row for row in rows if
                    query.get("dateFrom", [""])[0] <= row["day"] <= query.get("dateTo", ["9999-12-31"])[0]]})
            context.route("**/api/platform/transfers?*", transfer_report_fixture)
            try:
                page.get_by_role("tab", name="Stock transfers", exact=True).click()
                transfers = page.get_by_role("region", name="Stock transfers", exact=True)
                transfers.get_by_label("From date", exact=True).fill("2026-12-17")
                transfers.get_by_label("To date", exact=True).fill("2026-12-17")
                transfer = transfers.get_by_role("row").filter(has_text="transfer-report")
                expect(transfer.get_by_role("cell")).to_have_text([
                    "2026-12-17", "transfer-report", "Vertical profile fixture", "Fixture destination", "Received", "2"
                ])
                expect(transfers.get_by_text("transfer-earlier", exact=True)).to_have_count(0)
                with page.expect_download() as download:
                    page.get_by_role("button", name="Export CSV", exact=True).click()
                csv = download.value.path().read_text(encoding="utf-8")
                assert csv.splitlines()[1:] == [
                    "2026-12-17,Ref: transfer-report,Source: Vertical profile fixture,Destination: Fixture destination,Received,2,Branch: Vertical profile fixture"
                ], csv
                page.evaluate("window.reportPrinted = false")
                page.get_by_role("button", name="Print", exact=True).click()
                assert page.evaluate("window.reportPrinted")
                page.emulate_media(media="print")
                try:
                    expect(transfer).to_be_visible()
                    expect(transfers.get_by_label("From date", exact=True)).to_be_hidden()
                finally:
                    page.emulate_media(media="screen")
            finally:
                context.unroute("**/api/platform/transfers?*", transfer_report_fixture)
            print(f"Branch transfers, Uganda date filters, CSV and print passed at {width}px", flush=True)
            page.get_by_role("tab", name="Account statement", exact=True).click()
            statement = page.get_by_role("region", name="Account statement", exact=True)
            statement.get_by_label("From date", exact=True).fill("2026-12-26")
            statement.get_by_label("To date", exact=True).fill("2026-12-26")
            expect(statement.get_by_text("UGX 4,000", exact=True)).to_be_visible()
            expect(statement.get_by_text("statement-previous", exact=True)).to_have_count(0)
            expect(statement.get_by_text("statement-foreign", exact=True)).to_have_count(0)
            with page.expect_download() as download:
                page.get_by_role("button", name="Export CSV", exact=True).click()
            csv = download.value.path().read_text(encoding="utf-8")
            assert ",,Total,6000,2000,4000,Branch: Vertical profile fixture,2026-12-26,2026-12-26," in csv, csv
            page.evaluate("window.reportPrinted = false")
            page.get_by_role("button", name="Print", exact=True).click()
            assert page.evaluate("window.reportPrinted")
            page.emulate_media(media="print")
            try:
                expect(statement.get_by_text("statement-collection", exact=True)).to_be_visible()
                expect(statement.get_by_label("From date", exact=True)).to_be_hidden()
            finally:
                page.emulate_media(media="screen")
            print(f"Branch cash statement, Uganda dates, CSV and print passed at {width}px", flush=True)
            shop_id = page.evaluate("localStorage.getItem('duuka_shop_id')")
            dashboard_branches = [
                {"id": shop_id, "name": "Vertical profile fixture"},
                {"id": "dashboard-branch", "name": "Fixture Annex"},
            ]

            def dashboard_fixture(route):
                query = parse_qs(urlparse(route.request.url).query)
                selected = query["shop"][0]
                assert query["business"][0]
                branch = next(item for item in dashboard_branches if item["id"] == selected)
                is_paired = selected == shop_id
                net = 8000 if is_paired else 5100
                route.fulfill(json={
                    "branches": dashboard_branches,
                    "branch": branch,
                    "channels": {"storefront": is_paired, "directory": False, "woo": "Not configured"},
                    "updatedAt": "2026-12-17T12:00:00Z",
                    "metrics": {
                        "dates": {"current": {"from": "2026-12-11", "to": "2026-12-17"}},
                        "daily": [{"day": "2026-12-17", "net": net}],
                        "net": net, "expenses": 2500, "count": 1, "deni": 900,
                        "delta": {"net": 300, "expenses": 0, "count": 1, "deni": -100},
                        "alerts": {"lowStock": [], "lowCount": 0, "expiryCount": 0},
                    },
                })

            context.route("**/api/platform/dashboard?*", dashboard_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/dashboard", wait_until="networkidle")
                expect(page.get_by_text("Synced branch ledger", exact=True)).to_be_visible()
                chart = page.get_by_role("region", name="Daily net sales")
                expect(chart.get_by_text("UGX 8,000", exact=True)).to_be_visible()
                expect(page.get_by_text("Online store · Published", exact=True)).to_be_visible()
                page.get_by_role("combobox", name="Branch").select_option("dashboard-branch")
                expect(chart.get_by_text("UGX 5,100", exact=True)).to_be_visible()
                expect(chart.get_by_text("UGX 8,000", exact=True)).to_have_count(0)
                expect(page.get_by_text("Online store · Unpublished", exact=True)).to_be_visible()
                assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            finally:
                context.unroute("**/api/platform/dashboard?*", dashboard_fixture)
            context.route("**/api/platform/dashboard?*", lambda route: route.fulfill(status=503, json={"error": "offline fixture"}))
            try:
                page.goto(args.base.rstrip("/") + "/app/dashboard", wait_until="networkidle")
                expect(page.get_by_text("Local till ledger on this device", exact=True)).to_be_visible()
                expect(page.get_by_text("Status unavailable offline", exact=False)).to_be_visible()
            finally:
                context.unroute("**/api/platform/dashboard?*")
            print(f"Live dashboard cloud branch selection, channels and paired offline fallback passed at {width}px", flush=True)
            order_reads = []
            def order_notification_fixture(route):
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                order_reads.append(True)
                if len(order_reads) == 1:
                    route.fulfill(status=503, json={"error": "fixture unavailable"})
                    return
                route.fulfill(json={"orders": [{
                    "id": "1029384756", "created_at": "2026-12-16T21:00:00Z", "total": 12000
                }]})
            context.route("**/api/platform/order-notifications?*", order_notification_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                feed = page.get_by_role("region", name="New store orders")
                feed.get_by_role("button", name="Retry", exact=True).click()
                order = feed.get_by_text("Order 10293847 · 2026-12-17", exact=True)
                expect(order).to_have_count(1)
                expect(feed.get_by_text("UGX 12,000", exact=True)).to_be_visible()
                preference = feed.get_by_role("checkbox", name="Show on this device")
                preference.uncheck()
                expect(order).to_have_count(0)
                page.reload(wait_until="networkidle")
                expect(preference).not_to_be_checked()
                preference.check()
                expect(order).to_have_count(1)
            finally:
                context.unroute("**/api/platform/order-notifications?*", order_notification_fixture)
            print(f"New-order notifications, retry and device preference passed at {width}px", flush=True)
            def staff_notification_fixture(route):
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                route.fulfill(json={"events": [
                    {"id": "staff-fixture-logout", "kind": "logout", "name": "Remote staff", "created_at": "2026-12-17T12:00:00Z"},
                    {"id": "staff-fixture-login", "kind": "login", "name": "Remote staff", "created_at": "2026-12-16T21:00:00Z"},
                ]})
            context.route("**/api/platform/staff-notifications?*", staff_notification_fixture)
            context.route("**/api/platform/stock-notifications?*", lambda route: route.fulfill(json={"events": [{
                "id": "fixture-stock", "productId": "stock-product", "name": "Fixture sugar", "unit": "kg",
                "after": -2, "posted": "2026-12-16T21:00:00Z",
            }]}))
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                staff_feed = page.get_by_role("region", name="Staff sign-ins and sign-outs")
                expect(staff_feed.get_by_text("Remote staff signed in", exact=True)).to_have_count(1)
                expect(staff_feed.get_by_text("Remote staff signed out", exact=True)).to_have_count(1)
                expect(staff_feed.get_by_text("2026-12-17 · Server verified", exact=True)).to_have_count(2)
                stock_feed = page.get_by_role("region", name="Stock exhaustion")
                expect(stock_feed.get_by_text("2026-12-17 · -2 kg when posted", exact=True)).to_be_visible()
                preference = stock_feed.get_by_role("checkbox", name="Show stock exhaustion on this device")
                preference.uncheck()
                expect(stock_feed.get_by_text("Fixture sugar", exact=True)).to_have_count(0)
                preference.check()
                expect(stock_feed.get_by_text("Fixture sugar", exact=True)).to_have_count(1)
            finally:
                context.unroute("**/api/platform/staff-notifications?*", staff_notification_fixture)
                context.unroute("**/api/platform/stock-notifications?*")
            print(f"Verified staff sign-in and sign-out notifications passed at {width}px", flush=True)
            def least_purchased_fixture(route):
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                route.fulfill(json={"from": "2026-12-10", "to": "2026-12-16", "products": [
                    {"id": "least-zero", "name": "Fixture zero sales", "unit": "kg", "net": 0},
                    {"id": "least-three", "name": "Fixture tea", "unit": "pc", "net": 3},
                ]})
            context.route("**/api/platform/least-purchased?*", least_purchased_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                least = page.get_by_role("region", name="Least purchased")
                expect(least.get_by_text("2026-12-10 to 2026-12-16", exact=False)).to_be_visible()
                expect(least.get_by_role("listitem")).to_have_text(["Fixture zero sales0 kg", "Fixture tea3 pc"])
                preference = least.get_by_role("checkbox", name="Show least purchased on this device")
                preference.uncheck()
                expect(least.get_by_role("listitem")).to_have_count(0)
                preference.check()
                expect(least.get_by_role("listitem")).to_have_count(2)
            finally:
                context.unroute("**/api/platform/least-purchased?*", least_purchased_fixture)
            print(f"Least-purchased alert and zero-sales entries passed at {width}px", flush=True)
            def shift_reports_fixture(route):
                query = parse_qs(urlparse(route.request.url).query)
                assert query["shop"] == [shop_id]
                assert query.get("shift", ["fixture-shift-report"]) == ["fixture-shift-report"]
                route.fulfill(json={"reports": [{
                    "id": "fixture-shift-report", "opened_at": "2026-12-17T06:00:00Z",
                    "closed_at": "2026-12-17T10:00:00Z", "opening_float": 2000,
                    "expected_cash": 2000, "counted_cash": 1750, "variance": -250
                }]})
            context.route("**/api/platform/shift-reports?*", shift_reports_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                close_feed = page.get_by_role("region", name="Till close reports")
                close_feed.get_by_role("link", name="View close report", exact=True).click()
                page.wait_for_url("**/app/shift-reports/fixture-shift-report")
                expect(page.get_by_role("heading", name="Till close report", exact=True)).to_be_visible()
                expect(page.get_by_text("UGX 1,750", exact=True)).to_be_visible()
                expect(page.get_by_text("UGX -250", exact=True)).to_be_visible()
                expect(page.get_by_text("Synced till close", exact=False)).to_be_visible()
            finally:
                context.unroute("**/api/platform/shift-reports?*", shift_reports_fixture)
            print(f"Till close notification and linked shift report passed at {width}px", flush=True)
            def expiry_notification_fixture(route):
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                route.fulfill(json={"events": [{
                    "id": "fixture-expiry", "name": "Expiry fixture", "unit": "pc",
                    "quantity": 2, "expiryDate": "2026-12-25", "batch": "LOT-TEST",
                }]})
            context.route("**/api/platform/expiry-notifications?*", expiry_notification_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                expiry = page.get_by_role("region", name="Near expiry")
                expect(expiry.get_by_text("LOT-TEST · 2026-12-25 · 2 pc remaining", exact=True)).to_be_visible()
                preference = expiry.get_by_role("checkbox", name="Show near-expiry lots on this device")
                preference.uncheck()
                expect(expiry.get_by_text("Expiry fixture", exact=True)).to_have_count(0)
                preference.check()
                expect(expiry.get_by_text("Expiry fixture", exact=True)).to_have_count(1)
            finally:
                context.unroute("**/api/platform/expiry-notifications?*", expiry_notification_fixture)
            print(f"Near-expiry lot balances and device preference passed at {width}px", flush=True)
            def most_purchased_fixture(route):
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                route.fulfill(json={"from": "2026-12-10", "to": "2026-12-16", "products": [
                    {"id": "top-12", "name": "Fixture best seller", "unit": "pc", "net": 12},
                    {"id": "top-3", "name": "Fixture tea", "unit": "pc", "net": 3},
                ]})
            context.route("**/api/platform/most-purchased?*", most_purchased_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/notifications", wait_until="networkidle")
                most = page.get_by_role("region", name="Most purchased")
                expect(most.get_by_text("2026-12-10 to 2026-12-16", exact=False)).to_be_visible()
                expect(most.get_by_role("listitem")).to_have_text(["Fixture best seller12 pc", "Fixture tea3 pc"])
                preference = most.get_by_role("checkbox", name="Show most purchased on this device")
                preference.uncheck()
                expect(most.get_by_role("listitem")).to_have_count(0)
                preference.check()
                expect(most.get_by_role("listitem")).to_have_count(2)
            finally:
                context.unroute("**/api/platform/most-purchased?*", most_purchased_fixture)
            print(f"Most-purchased alert and device preference passed at {width}px", flush=True)
            schedule_enabled = []
            def scheduled_sales_fixture(route):
                if route.request.method == "POST":
                    data = route.request.post_data_json
                    assert data == {"shop": shop_id, "enabled": True}
                    schedule_enabled.append(True)
                    route.fulfill(json={"enabled": True})
                    return
                assert parse_qs(urlparse(route.request.url).query)["shop"] == [shop_id]
                route.fulfill(json={"branch": "Vertical profile fixture", "enabled": bool(schedule_enabled), "reports": [
                    {"id": "saved-sales", "day": "2026-12-17", "status": "sent", "sentAt": "2026-12-18T06:15:00+03:00",
                     "totals": {"day": "2026-12-17", "count": 2, "gross": 12000, "refunds": 4000, "net": 8000}},
                    {"id": "failed-sales", "day": "2026-12-16", "status": "failed", "sentAt": None, "totals": None},
                ]})
            context.route("**/api/platform/scheduled-sales*", scheduled_sales_fixture)
            try:
                page.goto(args.base.rstrip("/") + "/app/reports", wait_until="networkidle")
                page.get_by_role("link", name="Scheduled reports", exact=True).click()
                page.wait_for_url("**/app/reports/scheduled")
                expect(page.get_by_role("heading", name="Scheduled reports", exact=True)).to_be_visible()
                inbox = page.get_by_role("region", name="Reports inbox")
                expect(inbox.get_by_text("2 completed sales · UGX 8,000 net", exact=True)).to_be_visible()
                schedule = page.get_by_role("checkbox", name="Schedule daily sales")
                schedule.click()
                expect(schedule).to_be_checked()
                expect(inbox.get_by_text("Generation failed. Another scheduled run will retry.", exact=True)).to_be_visible()
                with page.expect_download() as download:
                    inbox.get_by_role("button", name="Download CSV", exact=True).click()
                csv = download.value.path().read_text(encoding="utf-8")
                assert "2026-12-17,2,12000,4000,8000,Branch: Vertical profile fixture" in csv, csv
            finally:
                context.unroute("**/api/platform/scheduled-sales*", scheduled_sales_fixture)
            print(f"Scheduled sales opt-in, inbox, recovery status and CSV passed at {width}px", flush=True)
    finally:
        browser.close()
if failures:
    for failure in failures:
        print(f"FAIL {failure}")
    raise SystemExit(1)
print(f"Render gate OK: {len(routes) * len(widths)} cases, no HTTP/JS/overflow failures")
