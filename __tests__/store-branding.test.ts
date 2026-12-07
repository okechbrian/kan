import { describe, expect, it } from "vitest";
import { DEFAULT_STORE_BRANDING, parseStoreBranding, validCustomStoreSlug } from "../src/lib/store/branding";
import { slugifyShop } from "../src/lib/store/catalogue";

describe("storefront branding", () => {
  it("accepts a short shop link but keeps the canonical UUID namespace separate", () => {
    expect(validCustomStoreSlug("mango-and-beans")).toBe(true);
    for (const input of ["track", "demo-duuka", "admin", "my--shop", "Xyz", "shop/other",
      slugifyShop("Uganda shop") + "-06b7da83-21d1-408c-82fc-24800236d58f"]) {
      expect(validCustomStoreSlug(input)).toBe(false);
    }
  });

  it("normalizes public text and accepts only bounded raster logo data and defined accents", () => {
    expect(parseStoreBranding({ ...DEFAULT_STORE_BRANDING, brand_name: " Mango & Beans ", description: "Fresh today\nPick up nearby", accent: "amber" }))
      .toMatchObject({ brand_name: "Mango & Beans", description: "Fresh today\nPick up nearby", accent: "amber" });
    for (const settings of [
      { brand_name: "name\u0000" }, { description: "x".repeat(301) }, { accent: "__proto__" },
      { logo: "https://example.invalid/logo.png" }, { logo: "data:image/svg+xml;base64,AAAA" },
      { custom_slug: "https://example.invalid/" },
    ]) expect(() => parseStoreBranding({ ...DEFAULT_STORE_BRANDING, ...settings })).toThrow();
  });
});
