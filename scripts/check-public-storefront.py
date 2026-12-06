"""Exercise the real owner API and a fresh 360px buyer browser with an isolated fixture."""
import argparse
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import urlencode
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("--base", required=True)
parser.add_argument("--fixture", required=True, type=Path)
args = parser.parse_args()
f = json.loads(args.fixture.read_text(encoding="utf-8"))

with sync_playwright() as p:
    api = p.request.new_context(base_url=args.base, timeout=60000, extra_http_headers={
        "Cookie": "kan_session=" + f["session"],
        "Authorization": "Bearer " + f["token"],
    })
    root = "/api/platform/storefront"
    settings = api.get(root + "?" + urlencode({"shop": f["shop"]}))
    assert settings.ok, settings.status
    assert not settings.json()["publication"]
    assert "Fixture other branch" not in settings.text()

    initial_ids = [f["item"], f["expired"], f["outOfStock"]]

    def save(ids, revision, active=True, actor=None):
        return api.post(root, data={
            "shopId": f["shop"], "active": active, "revision": revision,
            "productIds": ids, "actor": actor or {"id": f["owner"], "pin": f["pin"]},
        })

    assert p.request.new_context(base_url=args.base).post(root, data={}).status == 401
    assert save(initial_ids, 0, actor={"id": f["attendant"], "pin": f["attendantPin"]}).status == 403
    assert save([f["foreign"], f["item"]], 0).status == 400
    print("Owner API and branch checks passed.", flush=True)
    chrome = {"executable_path": os.environ["CHROME_PATH"]} if os.getenv("CHROME_PATH") else {"channel": "chrome"}
    browser = p.chromium.launch(headless=True, **chrome)
    owner = browser.new_context(viewport={"width": 360, "height": 800})
    owner.add_cookies([{"name": "kan_session", "value": f["session"], "url": args.base, "httpOnly": True}])
    merchant = owner.new_page()
    merchant.goto(args.base + "/app/business/pair?" + urlencode({"shop": f["shop"]}))
    for label in ["Owner PIN", "Repeat owner PIN"]:
        merchant.get_by_label(label, exact=True).fill(f["pin"])
    merchant.get_by_role("button", name="Connect till", exact=True).click()
    expect(merchant.get_by_role("heading", name="Till connected")).to_be_visible(timeout=60000)
    merchant.goto(args.base + "/pin")
    if merchant.get_by_label("Till user", exact=True).count():
        merchant.get_by_label("Till user", exact=True).select_option(f["owner"])
    for digit in f["pin"]:
        merchant.get_by_role("button", name=digit, exact=True).click()
    merchant.wait_for_url(lambda url: url.endswith(("/sell", "/shift/open")))
    merchant.goto(args.base + "/app/store")
    for name in ["Fixture ripe mango", "Fixture expired milk", "Fixture sold out flour"]:
        merchant.get_by_role("checkbox", name=name + " · UGX 2,500 per pc", exact=True).check()
    merchant.get_by_label("Current owner PIN").fill(f["pin"])
    merchant.get_by_role("button", name="Publish catalogue", exact=True).click()
    expect(merchant.get_by_role("link", name="Open buyer catalogue")).to_be_visible(timeout=60000)
    assert merchant.evaluate("document.documentElement.scrollWidth <= innerWidth")
    published = api.get(root + "?" + urlencode({"shop": f["shop"]})).json()["publication"]
    assert set(published["product_ids"]) == set(initial_ids)
    assert save([f["selectedLater"]], 0).status == 409

    buyer = browser.new_context(viewport={"width": 360, "height": 800}, is_mobile=True, has_touch=True)
    page = buyer.new_page()
    url = args.base + "/shop/" + published["slug"]
    response = page.goto(url, wait_until="domcontentloaded")
    assert response.status == 200
    assert "no-store" in (response.header_value("cache-control") or "")
    expect(page.get_by_role("heading", name="Catalogue acceptance shop")).to_be_visible()
    expect(page.get_by_role("heading", name="Fixture ripe mango")).to_be_visible()
    expect(page.get_by_text("UGX 2,500", exact=True)).to_be_visible()
    for hidden in ["Fixture expired milk", "Fixture sold out flour", "Fixture private product",
                   "Fixture other branch", "Fixture beans", "buying_price"]:
        assert hidden not in response.text(), hidden
    expect(page.get_by_role("button", name="Add Fixture ripe mango")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert all(cookie["name"] != "kan_session" for cookie in buyer.cookies())
    print("Owner publication and anonymous buyer checks passed.", flush=True)

    orders_path = "/api/store/orders"
    inbox_path = "/api/platform/store-orders?"
    def order_for(product, quantity, price):
        return {
            "slug": published["slug"], "key": str(uuid4()), "phone": "0791149592",
            "band": "Within Kampala",
            "lines": [{"productId": product, "quantity": quantity, "expectedPrice": price}],
        }

    assert buyer.request.get(args.base + inbox_path + urlencode({"shop": f["shop"]})).status == 401
    for product, quantity in [(f["foreign"], 1), (f["expired"], 1), (f["item"], 3)]:
        assert buyer.request.post(args.base + orders_path, data=order_for(product, quantity, 2500)).status == 409

    committed = []

    def lose_response(route):
        payload = route.request.post_data_json
        payload["total"] = 1
        payload["deliveryFee"] = 0
        result = route.fetch(post_data=payload, timeout=60000)
        assert result.status == 201, result.status
        committed.append(result.json())
        route.abort("failed")

    page.route("**" + orders_path, lose_response, times=1)
    page.get_by_role("button", name="Add Fixture ripe mango").click()
    page.get_by_label("Delivery area").select_option("Within Kampala")
    page.get_by_label("Uganda mobile number").fill("0791149592")
    page.get_by_role("button", name="Send order request").click()
    retry = page.get_by_role("button", name="Retry same request")
    expect(retry).to_be_visible(timeout=60000)
    retry.click()
    expect(page.get_by_role("heading", name="Order request received")).to_be_visible(timeout=60000)
    assert len(committed) == 1
    expect(page.get_by_text("Reference " + committed[0]["orderId"])).to_be_visible()
    assert committed[0]["total"] == 7500 and committed[0]["delivery"] == 5000
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    merchant.get_by_role("button", name="Refresh orders").click()
    merchant.get_by_text("UGX 7,500 ·", exact=False).click(timeout=60000)
    expect(merchant.get_by_role("link", name="+256791149592")).to_be_visible()
    expect(merchant.get_by_text("Reference " + committed[0]["orderId"])).to_be_visible()
    inbox = api.get(inbox_path + urlencode({"shop": f["shop"]})).json()
    assert len(inbox["orders"]) == 1 and inbox["orders"][0]["items"][0]["line_total"] == 2500
    assert api.get(inbox_path + urlencode({"shop": f["otherShop"]})).json()["orders"] == []
    assert api.get(inbox_path + urlencode({"shop": f["otherShop"], "cursor": committed[0]["orderId"]})).status == 404
    subprocess.run(["node", "scripts/step25-fixture.cjs", "verify-checkout-books", str(args.fixture)], check=True)
    print("Checkout checks passed: server pricing, quantity, expiry, retry and owner inbox.", flush=True)

    subprocess.run(["node", "scripts/step25-fixture.cjs", "change-price", str(args.fixture)], check=True)
    assert buyer.request.post(args.base + orders_path, data=order_for(f["item"], 1, 2500)).status == 409
    page.reload(wait_until="domcontentloaded")
    expect(page.get_by_text("UGX 3,100", exact=True)).to_be_visible()
    updated = save([f["selectedLater"]], published["revision"])
    assert updated.ok, updated.status
    assert updated.json()["slug"] == published["slug"]
    page.reload(wait_until="domcontentloaded")
    expect(page.get_by_role("heading", name="Fixture beans")).to_be_visible()
    expect(page.get_by_role("heading", name="Fixture ripe mango")).to_have_count(0)
    unpublished = save([], updated.json()["revision"], active=False)
    assert unpublished.ok, unpublished.status
    assert page.reload(wait_until="domcontentloaded").status == 404
    assert buyer.request.post(args.base + orders_path, data=order_for(f["selectedLater"], 1, 2500)).status == 404
    assert buyer.request.post(args.base + "/api/store/orders", data={"slug": "demo-duuka"}).status == 503
    browser.close()
    api.dispose()

print("Storefront acceptance passed: anonymous branch isolation, expiry, availability, price refresh, selection changes and unpublish.")
