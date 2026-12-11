import { expect, it } from "vitest";
import { splitProductionCost } from "../src/lib/commerce/production";

it("preserves integer input value across output lots and records total loss without output", () => {
  const partial = splitProductionCost(1017, 4);
  expect(partial).toEqual({ lossUgx: 0, lots: [{ quantity: 3, unitCost: 254 }, { quantity: 1, unitCost: 255 }] });
  expect(partial.lots.reduce((sum, lot) => sum + lot.quantity * lot.unitCost, 0)).toBe(1017);
  expect(splitProductionCost(1017, 0)).toEqual({ lossUgx: 1017, lots: [] });
  expect(splitProductionCost(0, 4)).toEqual({ lossUgx: 0, lots: [{ quantity: 4, unitCost: 0 }] });
  expect(() => splitProductionCost(2_147_483_648, 1)).toThrow("supported range");
});
