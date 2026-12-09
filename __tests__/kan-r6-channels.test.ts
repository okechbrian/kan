import { describe, it, expect } from "vitest";
import { buildShareLink, buildSocialPost, sharedStorePath, sharedStoreSource } from "../src/lib/channels/social";
import { parseCheckout } from "../src/lib/store/checkout";
import { DELIVERY_BANDS } from "../src/lib/store/cart";
import { syncPlan, unifiedOrders } from "../src/lib/channels/marketplace";
import { directoryFilters, directoryTown, searchMerchants, merchantHref, type DirectoryMerchant } from "../src/lib/channels/directory";
import type { PublicListing } from "../src/lib/store/catalogue";

const listings: PublicListing[] = [
  { id: "p1", name: "Sugar 1kg", price: 5000, inStock: true, photoUrl: "" },
  { id: "p2", name: "Soap", price: 3500, inStock: true, photoUrl: "" },
];

const merchants: DirectoryMerchant[] = [
  { id: "1", name: "Nateete Shop", slug: "nateete-shop", category: "groceries", town: "Kampala", active: true },
  { id: "2", name: "Kira Pharmacy", slug: "kira-pharmacy", category: "pharmacy", town: "Wakiso", active: true },
  { id: "3", name: "Closed Shop", slug: "closed-shop", category: "groceries", town: "Kampala", active: false },
];

describe("Kan R6 — social store", () => {
  it("round trips share links and labels only resolved product links", () => {
    const product = new URL(sharedStorePath("branch", "item:one"), "https://shop.example");
    expect(product.pathname).toBe("/shop/branch");
    expect(product.searchParams.get("product")).toBe("item:one");
    expect(sharedStoreSource(product.searchParams.get("via"), "item:one", true)).toBe("shared_product");
    expect(sharedStoreSource("share", "item:one", false)).toBeUndefined();
    expect(sharedStoreSource("share", undefined, false)).toBe("shared_catalogue");
    expect(sharedStoreSource(undefined, "item:one", true)).toBeUndefined();
  });

  it("preserves the original checkout fingerprint inputs and validates the optional share label", () => {
    const request = {
      slug: "branch", key: "11111111-1111-1111-1111-111111111111", phone: "+256791149592",
      band: DELIVERY_BANDS[0].name, lines: [{ productId: "item:one", quantity: 1, expectedPrice: 500 }],
    };
    expect(JSON.stringify(parseCheckout(request))).toBe(JSON.stringify(request));
    expect(parseCheckout({ ...request, source: "shared_catalogue" }).source).toBe("shared_catalogue");
    expect(() => parseCheckout({ ...request, source: "facebook" })).toThrow("Invalid order source");
  });

  it("builds share links without leaking a fake backend", () => {
    const base = "https://kan-sme.vercel.app/";
    expect(buildShareLink("demo-duuka", base, "link")).toBe(
      "https://kan-sme.vercel.app/shop/demo-duuka"
    );
    expect(buildShareLink("demo-duuka", base, "whatsapp")).toContain("wa.me");
    expect(buildShareLink("demo-duuka", base, "facebook")).toContain("facebook.com");
  });

  it("makes a post from selected products", () => {
    const post = buildSocialPost({
      slug: "demo-duuka",
      baseUrl: "https://kan-sme.vercel.app",
      listings,
      ids: ["p1", "p2"],
      note: "Fresh stock today",
    });
    expect(post?.caption).toContain("Sugar 1kg, Soap");
    expect(post?.caption).toContain("Fresh stock today");
    expect(post?.productIds).toEqual(["p1", "p2"]);
    expect(
      buildSocialPost({ slug: "demo-duuka", baseUrl: "x", listings, ids: [] })
    ).toBeNull();
  });
});

describe("Kan R6 — marketplace connector", () => {
  it("marks unavailable channels and out-of-stock products", () => {
    const items = syncPlan({
      productIds: ["p1", "p2"],
      channels: ["online_store", "social_store", "whatsapp"],
      inStock: (id) => id === "p1",
      allowedChannels: ["online_store", "whatsapp"],
    });
    expect(items).toHaveLength(6);
    expect(items.find((i) => i.channel === "social_store")?.status).toBe("unavailable");
    expect(items.find((i) => i.channel === "online_store" && i.productId === "p2")?.status).toBe(
      "out_of_stock"
    );
    expect(items.find((i) => i.channel === "whatsapp" && i.productId === "p1")?.status).toBe("pending");
  });

  it("unifies orders by source without changing them", () => {
    const orders = [
      { id: "1", source: "social_store" },
      { id: "2", source: "online_store" },
    ];
    expect(unifiedOrders(orders).map((order) => order.id)).toEqual(["2", "1"]);
  });
});

describe("Kan R6 — merchant directory", () => {
  it("normalizes public filters and rejects invalid categories and town markup", () => {
    expect(directoryFilters({ q: "  Soap ", town: " Nateete ", category: "groceries", page: "2" }))
      .toEqual({ q: "Soap", town: "Nateete", category: "groceries", page: 2 });
    expect(directoryFilters({ category: "constructor", town: ["Nateete", "Kira"], page: "0" }))
      .toEqual({ q: "", town: "", category: undefined, page: 1 });
    expect(directoryTown("  Hoima  City ")).toBe("Hoima City");
    expect(directoryTown("<Kampala>")).toBeNull();
    expect(directoryTown("0000000")).toBeNull();
  });

  it("filters by query, category and town", () => {
    expect(searchMerchants(merchants, { q: "kira" }).map((m) => m.id)).toEqual(["2"]);
    expect(searchMerchants(merchants, { category: "groceries" }).map((m) => m.id)).toEqual(["1"]);
    expect(searchMerchants(merchants, { town: "Kampala" }).map((m) => m.id)).toEqual(["1"]);
    expect(searchMerchants(merchants, {})).toHaveLength(2);
  });

  it("links to the path-based storefront", () => {
    expect(merchantHref(merchants[0])).toBe("/shop/nateete-shop");
  });
});
