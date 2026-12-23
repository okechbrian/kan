"""Isolated owner fixture provided on stdin by assistant.integration.test.ts."""
import json
import sys
from playwright.sync_api import sync_playwright, expect

fixture = json.load(sys.stdin)
base = "http://localhost:3151"
with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 360, "height": 800})
    page = ctx.new_page()
    page.set_default_timeout(120000)
    page.goto(base + "/app/assistant")
    expect(page.get_by_text("Owner access required", exact=True)).to_be_visible()
    page.goto(base + "/pin", wait_until="networkidle")
    ctx.add_cookies([{"name": "kan_session", "value": fixture.pop("token"), "url": base, "httpOnly": True}])
    page.evaluate("""async ({id,shop,business}) => {
        const db = await new Promise((resolve,reject) => {
            const req = indexedDB.open("duuka");
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        await new Promise((resolve,reject) => {
            const tx = db.transaction(["users","shops"],"readwrite");
            tx.objectStore("users").add({id,role:"owner",name:"Synthetic",business_id:business,active:true});
            tx.objectStore("shops").add({id:shop,name:"Test",business_id:business,active:true});
            tx.oncomplete = resolve;
            tx.onerror = reject;
        });
        db.close();
        localStorage.setItem("duuka_user_id",id);
        localStorage.setItem("duuka_shop_id",shop);
    }""", fixture)
    page.goto(base + "/app/assistant")
    page.get_by_role("button", name="How much did we sell today?").click()
    page.get_by_label("Owner PIN", exact=True).fill("5678")
    with page.expect_response("**/api/ai/assist") as response:
        page.get_by_role("button", name="Ask", exact=True).click()
    assert response.value.ok, (response.value.status, response.value.json().get("error"))
    result = page.get_by_role("status").filter(has_text="net sales were UGX 12,345")
    expect(result).to_be_visible(timeout=120000)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.get_by_role("button", name="View reports").click()
    page.get_by_role("button", name="Cancel", exact=True).click()
    assert page.url.endswith("/app/assistant")
    page.set_viewport_size({"width": 1440, "height": 900})
    page.get_by_role("button", name="View reports").click()
    page.get_by_role("button", name="Confirm opening Reports").click()
    page.wait_for_url("**/app/reports")
    browser.close()
    print("Live assistant UI, scoped result and report confirmation passed")
