"""Check shared catalogue and product links against an isolated storefront fixture."""
import argparse
import json
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base", required=True)
parser.add_argument("--fixture", type=Path, required=True)
args = parser.parse_args()
fixture = json.loads(args.fixture.read_text())
base = args.base.rstrip("/")

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    owner = playwright.request.new_context(base_url=base, extra_http_headers={
        "Cookie": "kan_session=" + fixture["session"],
        "Authorization": "Bearer " + fixture["token"],
    })
    publication = owner.post("/api/platform/storefront", data={
        "shopId": fixture["shop"], "productIds": [fixture["item"], fixture["selectedLater"]],
        "active": True, "revision": 0, "actor": {"id": fixture["owner"], "pin": fixture["pin"]},
    })
    assert publication.ok, publication.status
    catalogue = base + "/shop/" + publication.json()["slug"]
    context = browser.new_context(viewport={"width": 360, "height": 800},
                                  permissions=["clipboard-read", "clipboard-write"])
    buyer = context.new_page()
    buyer.goto(catalogue, wait_until="networkidle")
    buyer.get_by_role("button", name="Copy catalogue link").click()
    expect(buyer.get_by_text("Link copied.", exact=True)).to_be_visible()
    catalogue_link = buyer.evaluate("navigator.clipboard.readText()")
    buyer.get_by_role("button", name="Copy product link").last.click()
    expect(buyer.get_by_text("Link copied.", exact=True)).to_have_count(2)
    product_link = buyer.evaluate("navigator.clipboard.readText()")
    shared_name = buyer.locator("li").filter(has=buyer.get_by_role("button", name="Copy product link")).last.locator("h2").text_content()

    order_ids = {}
    for url, source in [(product_link, "shared_product"), (catalogue_link, "shared_catalogue"), (catalogue, None)]:
        buyer.goto(url, wait_until="networkidle")
        if source == "shared_product":
            expect(buyer.locator("h2").first).to_have_text(shared_name)
        buyer.get_by_role("button", name="Add ", exact=False).first.click()
        buyer.locator("input[type=tel]").fill("0791149592")
        with buyer.expect_response(lambda response: response.url.endswith("/api/store/orders"), timeout=65000) as checkout:
            buyer.get_by_role("button", name="Send order request").click()
        assert checkout.value.ok, checkout.value.status
        order_ids[checkout.value.json()["orderId"]] = source
        expect(buyer.get_by_text("Order request received")).to_be_visible()

    inbox = owner.get("/api/platform/store-orders?" + urlencode({"shop": fixture["shop"]}))
    assert inbox.ok, inbox.status
    assert {row["id"]: row["checkout_source"] for row in inbox.json()["orders"]} == order_ids
    buyer.goto(catalogue + "?via=share&product=unavailable-product", wait_until="networkidle")
    expect(buyer.get_by_text("The shared product is currently unavailable.")).to_be_visible()
    expect(buyer.get_by_role("button", name="Copy product link")).to_have_count(2)
    browser.close()
    print("Shared product and catalogue links opened real buyer checkout. Branch inbox retained both labels.")
