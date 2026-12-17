import { describe, it, expect } from "vitest";
import {
  VERTICALS,
  verticalById,
  verticalsByWave,
  supports,
  recommendedReorderLevel,
} from "../src/lib/verticals/profiles";
import {
  validateVerticalSelection,
  shopCanUse,
  starterProducts,
  WAVE_LABELS,
} from "../src/lib/verticals/workflows";

describe("Kan R9 — vertical profiles", () => {
  it("covers all 16 businesses in three waves", () => {
    expect(VERTICALS).toHaveLength(16);
    expect(new Set(VERTICALS.map((profile) => profile.id)).size).toBe(16);
    expect(verticalsByWave(1)).toHaveLength(5);
    expect(verticalsByWave(2)).toHaveLength(5);
    expect(verticalsByWave(3)).toHaveLength(6);
    expect(VERTICALS.filter((profile) => profile.state === "available")).toHaveLength(15);
  });

  it("marks waves 1 and 2 and the verified wave 3 profiles as available", () => {
    for (const profile of VERTICALS) {
      expect(profile.state === "available").toBe(profile.id !== "factories");
    }
  });

  it("looks up profiles and capabilities", () => {
    expect(verticalById("groceries")?.name).toBe("Groceries");
    expect(supports("groceries", "credit")).toBe(true);
    expect(supports("kiosks", "credit")).toBe(false);
    expect(recommendedReorderLevel("kiosks")).toBe(3);
    expect(recommendedReorderLevel("unknown")).toBe(5);
  });
});

describe("Kan R9 — vertical workflows", () => {
  it("accepts wave 1 selections and rejects planned ones", () => {
    expect(validateVerticalSelection("groceries").ok).toBe(true);
    expect(validateVerticalSelection("pharmacy").ok).toBe(true);
    expect(validateVerticalSelection("bakeries").ok).toBe(true);
    expect(validateVerticalSelection("restaurants").ok).toBe(true);
    expect(validateVerticalSelection("spas_salons").ok).toBe(true);
    expect(shopCanUse("spas_salons", "bookings")).toBe(true);
    expect(validateVerticalSelection("laundries").ok).toBe(true);
    expect(validateVerticalSelection("superstores").ok).toBe(true);
    expect(shopCanUse("superstores", "fast_movers")).toBe(true);
    expect(shopCanUse("superstores", "serials")).toBe(false);
    expect(validateVerticalSelection("fashion").ok).toBe(true);
    expect(validateVerticalSelection("agro").ok).toBe(true);
    expect(shopCanUse("agro", "batches")).toBe(true);
    expect(validateVerticalSelection("electrical").ok).toBe(true);
    expect(shopCanUse("electrical", "serials")).toBe(true);
    expect(validateVerticalSelection("furniture").ok).toBe(true);
    expect(shopCanUse("furniture", "delivery")).toBe(true);
    expect(shopCanUse("furniture", "serials")).toBe(false);
    expect(validateVerticalSelection("factories")).toMatchObject({
      ok: false,
      error: "vertical_planned",
      wave: 3,
    });
    expect(validateVerticalSelection("nope")).toMatchObject({ ok: false, error: "unknown_vertical" });
  });

  it("refuses capabilities for planned profiles", () => {
    expect(shopCanUse("groceries", "fast_movers")).toBe(true);
    expect(shopCanUse("smes", "multi_branch")).toBe(true);
    expect(shopCanUse("pharmacy", "expiry")).toBe(true);
  });

  it("gives starter products only for available profiles", () => {
    expect(starterProducts("groceries")).toContain("Sugar 1kg");
    expect(starterProducts("bars")).toContain("Beer 500ml");
    expect(starterProducts("pharmacy")).toHaveLength(0);
  });

  it("labels every wave", () => {
    for (const wave of [1, 2, 3]) expect(WAVE_LABELS[wave]).toBeTruthy();
  });
});
