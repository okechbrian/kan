"""Run against the production build on localhost. No cloud writes or real shop data."""
import argparse
import os
import re
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--port", type=int, default=3100)
parser.add_argument("--windows", action="store_true")
args = parser.parse_args()
release = "initial"
offline = False


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def respond(self, code, content, mime):
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(content)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            # Navigating away cancels speculative Next.js prefetches.
            pass

    def do_POST(self):
        self.respond(503, b'{"error":"isolated offline shop"}', "application/json")

    def do_GET(self):
        path = urlsplit(self.path).path
        if args.windows and offline:
            self.close_connection = True
            return
        if offline or path.startswith("/api/") or (release == "broken" and path == "/sell"):
            return self.respond(503, b"unavailable", "text/plain")
        if path == "/kan-release.js" and release != "initial":
            return self.respond(200, f'self.KAN_RELEASE = "{release}";'.encode(), "application/javascript")
        upstream = HTTPConnection("127.0.0.1", args.port, timeout=60)
        try:
            upstream.request("GET", self.path, headers={k: v for k, v in self.headers.items()
                             if k.lower() in ("rsc", "next-url", "next-router-state-tree", "next-router-prefetch")})
            response = upstream.getresponse()
            self.respond(response.status, response.read(), response.getheader("Content-Type", "text/plain"))
        finally:
            upstream.close()


def books():
    return page.evaluate("""async () => {
      const db = await new Promise((resolve,reject) => {
        const req = indexedDB.open('duuka');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const result = {};
      for (const name of ['shops','users','products','sales','shifts','sale_lines','tenders','stock_movements','outbox']) {
        result[name] = await new Promise((resolve,reject) => {
          const req = db.transaction(name).objectStore(name).getAll();
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      }
      db.close();
      return result;
    }""")


def click(name):
    page.get_by_role("button", name=name, exact=True).click()


def visit(path):
    page.goto(base + path, wait_until="networkidle")


def unlock_windows(page):
    page.wait_for_url(re.compile(r"/(sell|pin)$"), timeout=60000)
    if page.url.endswith("/pin"):
        for digit in "5678":
            click(digit)
    page.wait_for_url("**/sell", timeout=60000)
    expect(page.get_by_role("button", name=re.compile("PWA sugar")).first).to_be_visible()


def restart():
    global page, offline
    page.close()
    offline = True
    context.set_offline(True)
    page = context.new_page()
    visit("/pos")
    page.wait_for_url("**/sell")
    expect(page.get_by_role("button", name=re.compile("PWA sugar")).first).to_be_visible()


with ThreadingHTTPServer(("127.0.0.1", 3119 if args.windows else 0), Fixture) as server, TemporaryDirectory() as profile, sync_playwright() as p:
    Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    if args.windows:
        from windows_fixture import launch, close
        browser, context, page = launch(p, "1.0.0.0")
        expect(page.get_by_text("Join existing shop", exact=True).first).to_be_visible(timeout=60000)
    else:
        options = {"executable_path": os.environ["CHROME_PATH"]} if os.getenv("CHROME_PATH") else {"channel": "chrome"}
        context = p.chromium.launch_persistent_context(profile, headless=True, **options, viewport={"width": 360, "height": 800})
    context.set_default_timeout(60000)
    expect.set_options(timeout=60000)
    if not args.windows:
        page = context.pages[0]
    page.on("pageerror", lambda error: print("Browser error:",error,flush=True))
    visit("/more/install")
    expect(page.get_by_role("status").filter(has_text="Till pages ready offline")).to_be_visible()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.evaluate("() => caches.open('unrelated-cache').then(() => true)")
    if not args.windows:
        devtools = context.new_cdp_session(page)
        manifest = devtools.send("Page.getAppManifest")
        assert not manifest["errors"], manifest["errors"]
        install = devtools.send("Page.getInstallabilityErrors")
        assert not install["installabilityErrors"], install
        print("Manifest and browser installability checks passed", flush=True)
    visit("/setup")
    print("Setup loaded",flush=True)
    click("Create new shop")
    page.get_by_placeholder("Your name").fill("PWA owner")
    page.get_by_placeholder("Shop name (e.g. Entebbe Main)").fill("PWA branch")
    page.get_by_placeholder("Owner PIN (4-6 digits)").fill("5678")
    click("Create shop")
    click("Continue to till")
    for digit in "5678":
        click(digit)
    page.wait_for_url("**/shift/open")
    page.get_by_placeholder("0", exact=True).fill("50000")
    click("Open till")
    page.wait_for_url("**/sell")
    visit("/app/products")
    for name, value in [("Product name", "PWA sugar"), ("Buy (UGX)", "4000"),
                        ("Sell (UGX)", "5000"), ("Opening qty", "10")]:
        page.get_by_label(name, exact=True).fill(value)
    click("Save product")
    expect(page.get_by_text("Product added.", exact=True)).to_be_visible()
    if args.windows:
        close(browser)
        offline = True
        browser, context, page = launch(p, "1.0.0.0", install=False)
        unlock_windows(page)
    else:
        restart()
    page.get_by_role("button", name=re.compile("PWA sugar")).first.click()
    click("Charge UGX 5,000")
    click("Record cash sale")
    expect(page.get_by_role("button", name="Receipt", exact=True)).to_be_visible()
    before = books()
    assert len(before["sales"]) == 1 and before["sales"][0]["total"] == 5000
    assert before["products"][0]["stock_qty"] == 9
    assert any(row["table"] == "sales" and row["synced_at"] is None for row in before["outbox"])
    print("Cold offline start and queued cash sale passed", flush=True)

    if args.windows:
        close(browser)
        browser, context, page = launch(p, "1.1.0.0")
        unlock_windows(page)
        assert books() == before, "MSIX upgrade changed the ledger or pending outbox"
        print("MSIX upgrade retained offline stock, sale, tenders and outbox", flush=True)
        close(browser)
        server.shutdown()
        raise SystemExit(0)

    offline = False
    context.set_offline(False)
    visit("/more/install")
    expect(page.get_by_text(re.compile("Till pages ready offline"))).to_be_visible()
    for release, message in [("broken", "Update failed"), ("replacement", "Update ready")]:
        click("Check for updates")
        expect(page.get_by_text(re.compile(message))).to_be_visible()
        assert books() == before
        if release == "broken":
            restart()
            assert books() == before
            offline = False
            context.set_offline(False)
            release = "initial"
            visit("/more/install")
            expect(page.get_by_text(re.compile("Till pages ready offline"))).to_be_visible()
        else:
            assert page.evaluate("async () => Boolean((await navigator.serviceWorker.ready).waiting)")
        print("Verified state:", message, flush=True)

    page.close()
    offline = True
    context.set_offline(True)
    page = context.new_page()
    visit("/more/install")
    page.wait_for_function("async () => (await caches.keys()).filter(k=>k.startsWith('kan-till-')).join() === 'kan-till-replacement'")
    assert page.evaluate("async () => (await caches.keys()).includes('unrelated-cache')")
    restart()
    assert books() == before
    visit("/pin")
    for digit in "5678":
        click(digit)
    page.wait_for_url("**/sell")
    assert books()["outbox"] == before["outbox"]
    print("Upgrade, offline PIN, ledger and outbox preservation passed")
    context.close()
    server.shutdown()
