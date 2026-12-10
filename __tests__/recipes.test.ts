import { expect, it } from "vitest";
import { estimateRecipe, recipeQuantity } from "../src/lib/commerce/recipes";

it("scales yield, estimates whole UGX costs, and detects shortages or changed units", () => {
  const ingredients = [
    { productId: "flour", name: "Flour", unit: "g", quantity: 250, unitCost: 5 },
    { productId: "eggs", name: "Eggs", unit: "pc", quantity: 2, unitCost: 600 },
  ];
  const stock = new Map([["flour", { unit: "g", available: 600 }], ["eggs", { unit: "tray", available: 30 }]]);
  const estimate = estimateRecipe(8, ingredients, 3, stock);
  expect(estimate.yield).toBe(24);
  expect(estimate.total).toBe(7350);
  expect(estimate.lines.map(line => line.shortage)).toEqual([150, 6]);
  expect(recipeQuantity(1.5)).toBe(false);
  expect(() => estimateRecipe(8, ingredients, 0, stock)).toThrow();
  expect(() => estimateRecipe(8, [{ ...ingredients[0], quantity: 1000000, unitCost: 2_147_483_647 }], 1000000, stock))
    .toThrow("outside the supported range");
});
