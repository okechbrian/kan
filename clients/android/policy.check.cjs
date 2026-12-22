const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isKanUrl, START, ORIGIN } = require("./policy");
const { expo } = require("./app.json");

test("only the production Kan HTTPS origin can open in the till", () => {
  assert.equal(START, "https://kan-sme.vercel.app/pos");
  for (const path of ["/pin", "/sell", "/app/business/pair?shop=demo", "/more/install"]) {
    assert.ok(isKanUrl(ORIGIN + path));
  }
  for (const url of [null, "http://kan-sme.vercel.app/", ORIGIN + "@other.test/", ORIGIN + ".other.test/",
    "file:///data/", "content://files/", "javascript:alert(1)", "intent://shop/", "data:text/html,hi",
    ORIGIN + ":1234/sell", "https://other.test/" + ORIGIN]) assert.equal(isKanUrl(url), false);
});

test("iOS preview restricts WebKit to the HTTPS till host", () => {
  assert.ok(expo.platforms.includes("ios"));
  assert.equal(expo.ios.bundleIdentifier, "com.pwata.kan.preview");
  assert.deepEqual(expo.ios.infoPlist.WKAppBoundDomains, [new URL(START).hostname]);
  assert.deepEqual(expo.ios.infoPlist.NSAppTransportSecurity, { NSAllowsArbitraryLoads: false });
});

test("Android preview disables device backup", () => {
  assert.equal(expo.android.allowBackup, false);
  assert.equal(expo.android.package, "com.pwata.kan.preview");
  assert.equal(expo.updates.enabled, false);
});
