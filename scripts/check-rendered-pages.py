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
        page.goto(args.base.rstrip("/") + "/setup", wait_until="networkidle")
        page.get_by_role("button", name="Create new shop", exact=True).click()
        page.get_by_placeholder("Your name", exact=True).fill("Fixture owner")
        page.get_by_placeholder("Shop name (e.g. Entebbe Main)").fill("Vertical profile fixture")
        page.get_by_placeholder("Owner PIN (4-6 digits)").fill("5678")
        page.get_by_role("button", name="Create shop", exact=True).click()
        page.get_by_role("button", name="Continue to till", exact=True).click()
        page.goto(args.base.rstrip("/") + "/pin", wait_until="networkidle")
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
    finally:
        browser.close()
if failures:
    for failure in failures:
        print(f"FAIL {failure}")
    raise SystemExit(1)
print(f"Render gate OK: {len(routes) * len(widths)} cases, no HTTP/JS/overflow failures")
