"""Check the Sell header with synthetic local books and isolated sync responses."""
import argparse
import os

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--base", default="http://localhost:3100")
args = parser.parse_args()
shop_name = "Entebbe Central Market Fresh Foods and Household Supplies Branch"
widths = (360, 390, 1440)

with sync_playwright() as pw:
    options = {"headless": True}
    if os.environ.get("CHROME_PATH"):
        options["executable_path"] = os.environ["CHROME_PATH"]
    else:
        options["channel"] = "chrome"
    browser = pw.chromium.launch(**options)
    context = browser.new_context(viewport={"width": 360, "height": 800}, service_workers="block")
    # Local IndexedDB only. No real cloud shop, device, acknowledgement or transaction.
    context.route("**/api/pair/create", lambda route: route.fulfill(status=503, json={"error": "Cloud not configured"}))
    held = []
    hold = {"next": False}

    def sync_fixture(route):
        if hold["next"]:
            hold["next"] = False
            held.append(route)
        else:
            route.fulfill(status=503, json={"error": "Isolated sync fixture"})

    context.route("**/api/sync*", sync_fixture)
    page = context.new_page()
    page.goto(args.base + "/setup", wait_until="networkidle")
    page.get_by_role("button", name="Create new shop", exact=True).click()
    page.get_by_placeholder("Your name", exact=True).fill("Header test owner")
    page.get_by_placeholder("Shop name (e.g. Entebbe Main)").fill(shop_name)
    page.get_by_placeholder("Owner PIN (4-6 digits)").fill("5678")
    page.get_by_role("button", name="Create shop", exact=True).click()
    expect(page.get_by_text("Shop created", exact=True)).to_be_visible()
    page.get_by_role("button", name="Continue to till").click()
    for digit in "5678":
        page.get_by_role("button", name=digit, exact=True).click()
    page.wait_for_url("**/shift/open")
    page.get_by_placeholder("0", exact=True).fill("50000")
    page.get_by_role("button", name="Open till", exact=True).click()
    page.wait_for_url("**/sell")

    header = page.locator("header").first
    heading = header.get_by_role("heading", name=shop_name, exact=True)
    unlock = header.get_by_role("link", name="Unlock to sync", exact=True)
    sync = header.get_by_role("button", name="Sync now", exact=True)

    def layout(status, widths_to_check=widths, paired=False, locked=False):
        for width in widths_to_check:
            page.set_viewport_size({"width": width, "height": 800})
            expect(header.get_by_text(status, exact=True)).to_be_visible()
            expect(heading).to_be_visible()
            expect(header.get_by_role("img", name="Kan")).to_be_visible()
            expect(header.get_by_text("Till open", exact=True)).to_have_count(0)
            bounds = heading.evaluate("""h => {
              const r=h.getBoundingClientRect(), parent=h.closest('header');
              return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,
                      width:h.clientWidth,scrollWidth:h.scrollWidth,
                      height:h.clientHeight,scrollHeight:h.scrollHeight,
                      headerWidth:parent.clientWidth,headerScrollWidth:parent.scrollWidth,
                      headerBottom:parent.getBoundingClientRect().bottom,view:innerWidth};
            }""")
            assert bounds["left"] >= 0 and bounds["right"] <= width + 1 and bounds["bottom"] <= bounds["headerBottom"] + 1, bounds
            assert bounds["scrollWidth"] <= bounds["width"] + 1 and bounds["scrollHeight"] <= bounds["height"] + 1, bounds
            assert bounds["headerScrollWidth"] <= bounds["headerWidth"] + 1, bounds
            if paired:
                expect(sync).to_be_visible()
                controls = [sync]
                if locked:
                    expect(unlock).to_have_attribute("href", "/pin")
                    controls.append(unlock)
                else:
                    expect(unlock).to_have_count(0)
                for control in controls:
                    rect = control.bounding_box()
                    assert rect["width"] >= 44 and rect["height"] >= 44, rect
                    assert rect["x"] >= 0 and rect["x"] + rect["width"] <= width + 1, rect
            else:
                expect(sync).to_have_count(0)
                expect(unlock).to_have_count(0)
            print(f"Header {status} passed {width}px (full branch name, no overflow)", flush=True)

    layout("Local only")

    # A fake token is confined to this disposable test browser. Actual server calls return 503.
    page.evaluate("""() => {
      localStorage.setItem('duuka_device_token','header-synthetic-device-token');
      localStorage.setItem('duuka_paired_shop_id',localStorage.getItem('duuka_shop_id'));
    }""")
    page.reload(wait_until="networkidle")
    layout("Pending sync", paired=True, locked=True)

    page.set_viewport_size({"width": 360, "height": 800})
    unlock.click()
    page.wait_for_url("**/pin")
    for digit in "5678":
        page.get_by_role("button", name=digit, exact=True).click()
    page.wait_for_url("**/sell")
    layout("Pending sync", (360,), paired=True)

    context.set_offline(True)
    layout("Offline", paired=True)
    expect(sync).to_be_disabled()
    context.set_offline(False)
    expect(header.get_by_text("Pending sync", exact=True)).to_be_visible()
    # Let the automatic reconnect attempt settle; hold only the next manual request.
    page.wait_for_timeout(1000)
    hold["next"] = True
    sync.focus()
    sync.press("Enter")
    expect(header.get_by_text("Syncing", exact=True)).to_be_visible()
    expect(header.get_by_role("button", name="Syncing", exact=True)).to_be_disabled()
    for _ in range(20):
        if held:
            break
        page.wait_for_timeout(100)
    assert held, "Manual sync request was not observed"
    held.pop().fulfill(status=503, json={"error": "Isolated sync failure"})
    expect(header.get_by_text("Sync incomplete — changes kept on this device", exact=True)).to_be_visible()
    layout("Pending sync", (360,), paired=True)
    # Synthetic status fixture only: remove pending count by marking fixture outbox rows.
    # No test server sends acknowledgements and no real user's records are touched.
    page.evaluate("""async () => {
      const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('duuka');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
      await new Promise((resolve,reject)=>{
        const tx=db.transaction('outbox','readwrite'), r=tx.objectStore('outbox').openCursor();
        r.onsuccess=()=>{const c=r.result;if(c){
          if(c.value.synced_at===null)c.update({...c.value,synced_at:'2090-01-01T00:00:00.000Z'});
          c.continue();
        }};
        tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
      });
      db.close();
    }""")
    page.reload(wait_until="networkidle")
    layout("Online", paired=True, locked=True)
    context.close()
    browser.close()
