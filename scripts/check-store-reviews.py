"""Verify delivered-order feedback, publication consent and withdrawal against Neon."""
import argparse
import json
import os
from pathlib import Path
import socket
import ssl
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPSHandler, ProxyHandler, Request, build_opener
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base", required=True)
parser.add_argument("--fixture", required=True, type=Path)
parser.add_argument("--resolve", help="Optional public edge IP for the test host. TLS verification stays enabled.")
parser.add_argument("--api-moderation", action="store_true", help="Use the owner API for the approval in a hosted smoke test.")
args = parser.parse_args()
base = args.base.rstrip("/")
host = urlsplit(base).hostname
fixture = json.loads(args.fixture.read_text())
if args.resolve:
    resolve = socket.getaddrinfo
    def scoped_lookup(name, port, *extra, **options):
        return resolve(args.resolve if name == host else name, port, *extra, **options)
    socket.getaddrinfo = scoped_lookup
opener = build_opener(ProxyHandler({}), HTTPSHandler(context=ssl.create_default_context()))
actor = {"id": fixture["owner"], "pin": fixture["pin"]}


def request(path, data=None, *, owner=False, other=False):
    headers = {"Content-Type": "application/json"}
    if owner:
        headers.update({"Cookie": "kan_session=" + fixture["session"],
                        "Authorization": "Bearer " + fixture["otherToken" if other else "token"]})
    query = Request(base + path, data=json.dumps(data).encode() if data is not None else None, headers=headers)
    try:
        with opener.open(query, timeout=65) as response:
            return response.status, json.load(response)
    except HTTPError as error:
        return error.code, json.load(error)


def ok(result):
    code, body = result
    assert 200 <= code < 300, (code, body)
    return body


def checkout(slug, item):
    return {"slug": slug, "key": str(uuid4()), "phone": "0791149592", "band": "Within the trading centre",
            "lines": [{"productId": fixture[item], "quantity": 1, "expectedPrice": 2500}]}


def deliver(order_id):
    for revision, status in enumerate(["confirmed", "preparing", "in_transit", "delivered"]):
        update = {"shopId": fixture["shop"], "orderId": order_id, "key": str(uuid4()), "revision": revision,
                  "to": status, "actor": actor}
        if status == "in_transit":
            update["tracking"] = "REVIEW-SMOKE"
        if status == "delivered":
            update.update(cash=2500, shiftId=fixture["shift"], handedOver=True)
        ok(request("/api/platform/store-orders", update, owner=True))


def feedback(receipt, **fields):
    return {"orderId": receipt["orderId"], "proof": receipt["reviewPath"].rsplit("/", 1)[1], "action": "submit", **fields}


def moderation(review, action, **fields):
    return {"shopId": fixture["shop"], "reviewId": review["id"], "revision": review["revision"],
            "action": action, "actor": actor, **fields}


publication = ok(request("/api/platform/storefront", {
    "shopId": fixture["shop"], "productIds": [fixture["item"], fixture["selectedLater"]],
    "active": True, "revision": 0, "actor": actor,
}, owner=True))
slug = publication["slug"]
storefront = base + "/shop/" + slug
checkout_request = checkout(slug, "item")
public_order = ok(request("/api/store/orders", checkout_request))
assert ok(request("/api/store/orders", checkout_request))["reviewPath"] == public_order["reviewPath"]
private_order = ok(request("/api/store/orders", checkout(slug, "selectedLater")))
public_comment = "Good packing and prompt delivery."
private_comment = "Please improve the delivery updates."
review_api = "/api/store/reviews"
owner_api = "/api/platform/store-reviews"
query = "?" + urlencode({"shop": fixture["shop"]})
public_submission = feedback(public_order, rating=5, comment=public_comment, publicConsent=True)
assert request(review_api, public_submission)[0] == 409
assert request(review_api, {**public_submission, "proof": public_order["trackingPath"].rsplit("/", 1)[1]})[0] == 404
assert request(review_api, {**public_submission, "orderId": private_order["orderId"]})[0] == 404
assert request(owner_api + query)[0] == 401

with sync_playwright() as p:
    chrome = {"executable_path": os.environ["CHROME_PATH"]} if os.getenv("CHROME_PATH") else {"channel": "chrome"}
    if args.resolve:
        chrome["args"] = [f"--host-resolver-rules=MAP {host} {args.resolve}"]
    browser = p.chromium.launch(headless=True, **chrome)
    buyer = browser.new_context(viewport={"width": 360, "height": 800})
    review = buyer.new_page()
    review.goto(base + public_order["reviewPath"], wait_until="domcontentloaded")
    expect(review.get_by_text("Feedback opens after", exact=False)).to_be_visible()
    deliver(public_order["orderId"])
    deliver(private_order["orderId"])
    print("Verified delivery and private capability checks passed.", flush=True)

    assert request(review_api, {**public_submission, "comment": "Call my number 0791149592"})[0] == 400
    review.reload(wait_until="domcontentloaded")
    consent = review.get_by_label("Allow the shop to publish this review anonymously")
    expect(consent).not_to_be_checked()
    review.get_by_role("radio", name="5 out of 5").check()
    review.get_by_label("Comment").fill(public_comment)
    consent.check()
    review.get_by_role("button", name="Send feedback").click()
    expect(review.get_by_text("Your feedback was received.")).to_be_visible(timeout=60000)
    assert ok(request(review_api, public_submission))["state"] == "received"
    assert request(review_api, {**public_submission, "rating": 4})[0] == 409
    ok(request(review_api, feedback(private_order, rating=3, comment=private_comment, publicConsent=False)))

    rows = ok(request(owner_api + query, owner=True))["reviews"]
    assert len(rows) == 2 and all(row["approved"] is False for row in rows)
    public_row = next(row for row in rows if row["order_id"] == public_order["orderId"])
    private_row = next(row for row in rows if row["order_id"] == private_order["orderId"])
    assert request(owner_api, moderation(private_row, "approve"), owner=True)[0] == 409
    assert request(owner_api, moderation(public_row, "approve", actor={"id": fixture["attendant"],
                   "pin": fixture["attendantPin"]}), owner=True)[0] == 403
    assert request(owner_api, moderation(public_row, "approve", shopId=fixture["otherShop"]), owner=True, other=True)[0] == 404
    assert ok(request(owner_api + "?" + urlencode({"shop": fixture["otherShop"]}), owner=True, other=True))["reviews"] == []
    public_page = buyer.new_page()
    public_page.goto(storefront, wait_until="domcontentloaded")
    expect(public_page.get_by_text(public_comment, exact=True)).to_have_count(0)

    if args.api_moderation:
        ok(request(owner_api, moderation(public_row, "approve"), owner=True))
    else:
        keeper = browser.new_context(viewport={"width": 360, "height": 800})
        keeper.add_cookies([{"name": "kan_session", "value": fixture["session"], "url": base, "httpOnly": True}])
        merchant = keeper.new_page()
        merchant.goto(base + "/app/business/pair?" + urlencode({"shop": fixture["shop"]}))
        for label in ["Owner PIN", "Repeat owner PIN"]:
            merchant.get_by_label(label, exact=True).fill(fixture["pin"])
        merchant.get_by_role("button", name="Connect till", exact=True).click()
        expect(merchant.get_by_role("heading", name="Till connected")).to_be_visible(timeout=60000)
        merchant.goto(base + "/pin", wait_until="networkidle")
        if merchant.get_by_label("Till user", exact=True).count():
            merchant.get_by_label("Till user", exact=True).select_option(fixture["owner"])
        for digit in fixture["pin"]:
            merchant.get_by_role("button", name=digit, exact=True).click()
        merchant.wait_for_url(lambda url: url.split("?")[0].endswith(("/sell", "/shift/open")), wait_until="domcontentloaded", timeout=60000)
        merchant.goto(base + "/app/store")
        merchant.get_by_role("button", name="Load feedback", exact=True).click()
        merchant.get_by_role("button", name="Approve public review").click()
        merchant.get_by_label("Review moderation PIN").fill(fixture["pin"])
        merchant.get_by_role("button", name="Publish review").click()
        expect(merchant.get_by_text("Review published.", exact=True)).to_be_visible(timeout=60000)
        keeper.close()
    response = public_page.reload(wait_until="domcontentloaded")
    expect(public_page.get_by_text(public_comment, exact=True)).to_be_visible()
    assert all(secret not in response.text() for secret in [private_comment, "+256791149592", public_order["orderId"]])
    assert public_page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    print("Moderation and anonymous publication checks passed.", flush=True)

    ok(request(owner_api, moderation({**public_row, "revision": 1}, "hide"), owner=True))
    public_page.reload(wait_until="domcontentloaded")
    expect(public_page.get_by_text(public_comment, exact=True)).to_have_count(0)
    ok(request(owner_api, moderation({**public_row, "revision": 2}, "approve"), owner=True))
    review.get_by_role("button", name="Withdraw feedback", exact=True).click()
    review.get_by_role("button", name="Confirm withdrawal", exact=True).click()
    expect(review.get_by_text("Your feedback was withdrawn.", exact=True)).to_be_visible(timeout=60000)
    public_page.reload(wait_until="domcontentloaded")
    expect(public_page.get_by_text(public_comment, exact=True)).to_have_count(0)
    withdrawn = next(row for row in ok(request(owner_api + query, owner=True))["reviews"] if row["id"] == public_row["id"])
    assert withdrawn["withdrawn_at"] and withdrawn["comment"] == "" and withdrawn["rating"] == 0
    assert request(owner_api, moderation(withdrawn, "approve"), owner=True)[0] == 409
    browser.close()

print("Verified reviews acceptance passed, including buyer withdrawal and private feedback.")
