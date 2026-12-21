// The import changes on each production build, even when this script does not.
importScripts("/kan-release.js");
const PREFIX = "kan-till-";
const CACHE = PREFIX + self.KAN_RELEASE;
const CORE = new Set([
  "/offline", "/pos", "/pin", "/setup", "/home", "/shift/open", "/sell",
  "/shift/close", "/more", "/more/install", "/customers", "/stock",
]);
// Pre-rendered screens only. Their client-side role checks still run on every open.
// Never cache account endpoints, authenticated API responses or arbitrary dashboard URLs.
const LOCAL = new Set([
  "/settings", "/settings/users", "/app/products", "/app/products/pricing",
  "/app/products/bulk-csv", "/app/products/copy-branch", "/app/orders",
  "/app/expenses", "/app/reports", "/app/staff", "/app/billing", "/app/shops",
  "/app/warehouse", "/app/verticals", "/app/reserved-orders", "/app/table-orders",
  "/app/purchases", "/app/purchases/orders",
]);

async function prepare() {
  const cache = await caches.open(CACHE);
  const assets = new Set(["/icon.svg", "/kan-192.png", "/kan-512.png", "/manifest.webmanifest"]);
  async function save(path) {
    const response = await fetch(path, { cache: "reload" });
    if (!response.ok || response.redirected) throw new Error("Unavailable till resource");
    const type = response.headers.get("content-type") || "";
    if (CORE.has(path)) {
      if (!type.includes("text/html")) throw new Error("Invalid till page");
      const html = await response.clone().text();
      // Only load same-origin Next build assets, never arbitrary links or API data.
      const links = html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g);
      let script = false;
      for (const [, url] of links) {
        if (/\.js(\?|$)/.test(url)) script = true;
        assets.add(url.replaceAll("&amp;", "&"));
      }
      if (!script) throw new Error("Incomplete till page");
    } else if (type.includes("text/html")) throw new Error("Invalid till asset");
    await cache.put(path, response);
  }
  for (const path of CORE) await save(path);
  const files = Array.from(assets);
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map(save));
  }
}

// Let the browser keep the previous worker until the last till tab closes.
self.addEventListener("install", event => event.waitUntil(prepare()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key === "kan-v1" || (key.startsWith(PREFIX) && key !== CACHE)) await caches.delete(key);
  }
  await self.clients.claim();
})()));

async function serve(request, url, asset) {
  const cache = await caches.open(CACHE);
  const key = asset ? request : url.pathname;
  const saved = await cache.match(key);
  if (saved && (asset || CORE.has(url.pathname))) return saved;
  try {
    const response = await fetch(request);
    if (response.ok && !response.redirected && (asset || LOCAL.has(url.pathname) ||
      /^\/(customers|stock|more)\/[^/]+$/.test(url.pathname))) {
      // These routes render local IndexedDB data only after hydration.
      await cache.put(key, response.clone()).catch(() => {});
    }
    if (response.status >= 500 && saved) return saved;
    return response;
  } catch {
    return saved || (await cache.match("/offline")) || Response.error();
  }
}

self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin ||
      url.pathname.startsWith("/api/") || url.pathname.startsWith("/shop/")) return;
  const asset = url.pathname.startsWith("/_next/static/");
  if (asset || request.mode === "navigate") {
    event.respondWith(serve(request, url, asset));
  } else if (request.headers.get("RSC") === "1" && CORE.has(url.pathname)) {
    // Next falls back to a document navigation for a non-flight response.
    event.respondWith(fetch(request).catch(() => new Response("", {
      headers: { "Content-Type": "text/html" },
    })));
  }
});
