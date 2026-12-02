"""Verify the return form, same-command recovery and native refund cash close."""
from pathlib import Path
source = Path(__file__).with_name("check-purchasing.py").read_text(encoding="utf-8").split("def run():")[0]
exec(compile(source, "return_native_helpers", "exec"))


def check(page):
    page.context.route("**/api/pair/create",lambda route:route.fulfill(status=503,json={"error":"Isolated return fixture"}))
    model = prepare(page)
    at = "2026-12-02T08:00:00.000Z"
    sale = {"id":"original-sale","shop_id":f["shop"],"user_id":f["owner"],"shift_id":"refund-shift","customer_id":None,"created_at":at,"status":"completed","void_reason":"","total":10000,"note":""}
    line = {"id":"original-line","sale_id":sale["id"],"product_id":f["product"],"qty":2,"unit_price":5000,"line_total":10000,"buying_price_snapshot":2000,"batch_id":None}
    tender = {"id":"original-cash","sale_id":sale["id"],"amount":10000,"amount_tendered":10000,"change":0,"method":"cash"}
    shift = {"id":"refund-shift","shop_id":f["shop"],"user_id":f["owner"],"status":"open","opening_float":10000,"opened_at":at}
    initial = {"sales":[sale],"sale_lines":[line],"tenders":[tender],"shifts":[shift]}
    inject(page,initial)
    model["rows"].update(initial)
    history = []
    view = {**sale, "customer":None, "tenders":[tender], "sale_lines":[{**line,"product":{"name":"Batch milk"}}]}

    def return_api(route):
        if route.request.method == "GET":
            return route.fulfill(json={"sale":view,"returns":history})
        command = route.request.post_data_json
        assert command["saleId"] == sale["id"] and command["shiftId"] == shift["id"]
        assert command["received"] and command["refunds"]["cash"] == 5000
        if history:
            assert history[0]["id"] == command["id"]
            return route.fulfill(json={"id":command["id"],"total":5000,"replayed":True})
        prefix = "ret:" + command["id"]
        common = {"shop_id":f["shop"],"user_id":f["owner"],"created_at":at,"reason":command["reason"]}
        model["rows"]["stock_movements"].append({**common,"id":prefix+":original-line","type":"sale_return","product_id":f["product"],"qty_delta":1,"unit_cost":2000,"batch_id":None,"ref_id":sale["id"]})
        model["rows"]["cash_movements"].append({**common,"id":prefix+":cash","shift_id":shift["id"],"type":"refund","amount":5000})
        history.append({"id":command["id"],"reason":command["reason"],"createdAt":at,"total":5000,"lines":command["lines"],"refunds":command["refunds"]})
        return route.abort("failed")

    page.route("**/api/platform/sale-returns*",return_api)
    unlock(page)
    go(page,"/app/orders")
    page.get_by_role("button",name="Return / refund",exact=True).click()
    page.get_by_label("Return quantity for Batch milk line 1").fill("1")
    page.get_by_label(re.compile("Cash from original cash tender")).fill("5000")
    page.get_by_label("Reason",exact=True).fill("Sealed bottle returned")
    page.get_by_label("I have received these goods back into stock.").check()
    page.get_by_label("Current owner PIN").fill(f["ownerPin"])
    page.get_by_role("button",name="Record return and refund",exact=True).click()
    expect(page.get_by_role("button",name="Retry saved return",exact=True)).to_be_enabled()
    page.get_by_label("Current owner PIN").fill(f["ownerPin"])
    page.get_by_role("button",name="Retry saved return",exact=True).click()
    expect(page.get_by_role("status")).to_contain_text("Return recorded. Refunded value UGX 5,000")
    assert len(history) == 1
    assert len([move for move in books(page)["stock_movements"] if move["type"]=="sale_return"]) == 1
    go(page,"/shift/close")
    expect(page.get_by_text("Cash refunds",exact=True)).to_be_visible()
    expect(page.get_by_text("UGX 15,000",exact=True)).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")


expect.set_options(timeout=20000)
with sync_playwright() as playwright:
    chrome = {"executable_path":os.environ["CHROME_PATH"]} if os.environ.get("CHROME_PATH") else {"channel":"chrome"}
    browser = playwright.chromium.launch(**chrome,headless=True)
    for width in (360,1440):
        context = browser.new_context(viewport={"width":width,"height":900})
        try:
            check(context.new_page())
            print(json.dumps({"returnsWidthPassed":width,"sameCommandReplay":True,"cashClose":15000}),flush=True)
        finally:
            context.close()
    browser.close()
