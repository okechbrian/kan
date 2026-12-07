const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

async function main() {
  const [, , base, fixturePath, connectionPath] = process.argv;
  const fixture = JSON.parse(readFileSync(fixturePath, "utf8"));
  const connection = JSON.parse(readFileSync(connectionPath, "utf8"));
  const woo = async (path, method = "GET", data) => {
    const result = await fetch(connection.url + "/wp-json/wc/v3/" + path, {
      method, headers: {
        Authorization: "Basic " + Buffer.from(connection.key + ":" + connection.secret).toString("base64"),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data), signal: AbortSignal.timeout(60000),
    });
    assert.equal(result.ok, true, "WooCommerce HTTP " + result.status);
    return result.json();
  };
  const endpoint = base + "/api/platform/marketplace";
  const read = async (shop = fixture.shop, session = fixture.session) =>
    fetch(endpoint + "?" + new URLSearchParams({ shop }), {
      headers: { Cookie: "kan_session=" + session }, signal: AbortSignal.timeout(50000),
    });
  const sync = async (command, token = fixture.token) => {
    const result = await fetch(endpoint, {
      method: "POST", headers: {
        Cookie: "kan_session=" + fixture.session, Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ shopId: fixture.shop, actor: { id: fixture.owner, pin: fixture.pin }, ...command }),
      signal: AbortSignal.timeout(55000),
    });
    return { code: result.status, body: await result.json() };
  };
  assert.equal((await read(fixture.shop, "invalid")).status, 401);
  const products = await (await read()).json();
  assert.equal(products.connected, true);
  assert.equal((await sync({ action: "product", productId: fixture.item }, fixture.otherToken)).code, 403);
  assert.equal((await sync({ action: "product", productId: fixture.selectedLater })).body.status, "failed");
  assert.equal((await sync({ action: "product", productId: fixture.item })).body.status, "success");
  assert.equal((await sync({ action: "product", productId: fixture.item })).body.status, "success");
  const remoteId = connection.products[fixture.item];
  const product = await woo("products/" + remoteId);
  assert.equal(Number(product.regular_price), 2500);
  assert.equal(product.name, products.products.find(row => row.id === fixture.item).name);
  console.info("Mapped product update and retry verified.");
  const order = await woo("orders", "POST", {
    set_paid: false, status: "on-hold", payment_method: "cod", line_items: [{ product_id: remoteId, quantity: 2 }],
  });
  assert.equal((await sync({ action: "orders", page: 1 })).body.status, "success");
  console.info("External order created and imported.");
  await woo("orders/" + order.id, "PUT", { status: "processing" });
  assert.equal((await sync({ action: "orders", page: 1 })).body.status, "success");
  assert.equal((await sync({ action: "orders", page: 1 })).body.status, "success");
  const view = await (await read()).json();
  const imported = view.orders.filter(item => item.external_id === String(order.id));
  assert.equal(imported.length, 1);
  assert.equal(imported[0].total, 5000);
  assert.equal(imported[0].status, "processing");
  assert.equal(view.runs.find(run => run.task === "product:" + fixture.selectedLater)?.status, "failed");
  console.info("WooCommerce product update, order import, status refresh, replay, failure and branch isolation passed.");
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
