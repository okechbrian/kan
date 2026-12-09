"""Verify owner publishing and anonymous cross-browser merchant discovery."""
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
shop = fixture["shop"]
actor = {"id": fixture["owner"], "pin": fixture["pin"]}
name = "Directory Shop " + fixture["business"][-10:]
town = "Nateete " + fixture["shop"][-8:]
lookup = "/discover?" + urlencode({"q": name, "town": town, "category": "groceries"})
settings = {"shopId": shop, "category": "groceries", "town": town, "active": True, "revision": 0, "actor": actor}

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    merchant_context = browser.new_context(viewport={"width": 360, "height": 800})
    merchant_context.add_cookies([{"name": "kan_session", "value": fixture["session"], "url": base, "httpOnly": True}])
    owner = playwright.request.new_context(base_url=base, extra_http_headers={
        "Cookie": "kan_session=" + fixture["session"],
        "Authorization": "Bearer " + fixture["token"],
    }, timeout=60000)
    api = "/api/platform/merchant-directory"
    ecommerce = "/api/platform/storefront"
    assert owner.post(api, data=settings).status == 409
    storefront = owner.post(ecommerce, data={
        "shopId": shop, "active": True, "productIds": [fixture["item"]], "revision": 0,
        "branding": {"brand_name": name, "description": "", "logo": "", "accent": "kan", "custom_slug": None},
        "actor": actor,
    })
    assert storefront.ok, storefront.status
    storefront_path = "/shop/" + storefront.json()["slug"]
    assert owner.post(api, data=settings, headers={"Authorization": "Bearer " + fixture["otherToken"]}).status == 403
    assert owner.post(api, data={**settings, "actor": {"id": fixture["attendant"], "pin": fixture["attendantPin"]}}).status == 403

    mobile = browser.new_context(viewport={"width": 360, "height": 800}).new_page()
    desktop = browser.new_context(viewport={"width": 1440, "height": 900}).new_page()
    mobile.goto(base + lookup)
    expect(mobile.get_by_role("heading", name=name)).to_have_count(0)
    assert mobile.request.get(base + api + "?" + urlencode({"shop": shop})).status == 401

    merchant = merchant_context.new_page()
    merchant.goto(base + "/app/business/pair?" + urlencode({"shop": shop}), wait_until="networkidle")
    merchant.get_by_label("Owner PIN", exact=True).fill(fixture["pin"])
    merchant.get_by_label("Repeat owner PIN", exact=True).fill(fixture["pin"])
    merchant.get_by_role("button", name="Connect till", exact=True).click()
    expect(merchant.get_by_role("heading", name="Till connected")).to_be_visible(timeout=60000)
    merchant.goto(base + "/pin", wait_until="networkidle")
    if merchant.get_by_label("Till user", exact=True).count():
        merchant.get_by_label("Till user", exact=True).select_option(fixture["owner"])
    for digit in fixture["pin"]:
        merchant.get_by_role("button", name=digit, exact=True).click()
    merchant.wait_for_url(lambda url: url.split("?")[0].endswith(("/sell", "/shift/open")), timeout=60000)
    merchant.goto(base + "/app/store#merchant-directory", wait_until="domcontentloaded")
    merchant.locator("#merchant-directory select").select_option("groceries", timeout=60000)
    merchant.get_by_label("Public town", exact=True).fill(town)
    merchant.get_by_label("Owner PIN for directory listing").fill(fixture["pin"])
    merchant.get_by_role("button", name="Publish listing").click()
    expect(merchant.get_by_text("This shop is listed in Discover merchants.")).to_be_visible(timeout=60000)
    assert owner.post(api, data=settings).status == 409

    mobile.reload(wait_until="domcontentloaded")
    expect(mobile.get_by_role("heading", name=name)).to_be_visible()
    assert mobile.evaluate("document.documentElement.scrollWidth <= innerWidth")
    private_lookup = "/discover?" + urlencode({"q": "Catalogue acceptance shop", "town": town})
    desktop.goto(base + private_lookup)
    expect(desktop.get_by_role("heading", name=name)).to_have_count(0)
    desktop.goto(base + "/discover")
    desktop.get_by_label("Shop name", exact=True).fill(name.lower())
    desktop.locator('select[name="category"]').select_option("pharmacy")
    desktop.get_by_label("Town", exact=True).fill(town.lower())
    desktop.get_by_role("button", name="Search shops").click()
    expect(desktop.get_by_text("No published shops match.", exact=False)).to_be_visible()
    desktop.locator('select[name="category"]').select_option("groceries")
    desktop.get_by_role("button", name="Search shops").click()
    card = desktop.get_by_role("listitem").filter(has=desktop.get_by_role("heading", name=name))
    expect(card.get_by_role("link", name="View storefront")).to_have_attribute("href", storefront_path)
    card.get_by_role("link", name="View storefront").click()
    expect(desktop.get_by_role("heading", name=name)).to_be_visible()

    assert owner.post(ecommerce, data={"shopId": shop, "active": False, "productIds": [fixture["item"]],
                      "revision": 1, "actor": actor}).ok
    mobile.reload(wait_until="domcontentloaded")
    expect(mobile.get_by_role("heading", name=name)).to_have_count(0)
    assert owner.post(api, data={**settings, "active": False, "revision": 1}).ok
    assert owner.post(ecommerce, data={"shopId": shop, "active": True, "productIds": [fixture["item"]],
                      "revision": 2, "actor": actor}).ok
    response = desktop.goto(base + lookup)
    expect(desktop.get_by_role("heading", name=name)).to_have_count(0)
    assert fixture["owner"] not in response.text() and fixture["token"] not in response.text()
    browser.close()

print("Merchant directory acceptance passed for owner opt-in, independent browser filters, storefront links, and unpublishing.")
