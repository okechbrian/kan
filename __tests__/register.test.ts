import { expect, it } from "vitest";
import { registerAmount } from "../src/lib/hardware/register";

it("replaces preset cash on the first tap and appends whole digits", () => {
  let amount = registerAmount(10000, "1", true);
  for (const digit of "5000") amount = registerAmount(amount, digit);
  expect(amount).toBe(15000);
  expect(registerAmount(amount, "Delete")).toBe(1500);
  expect(registerAmount(amount, "Clear")).toBe(0);
  expect(registerAmount(0, "Delete")).toBe(0);
});

it("never rounds an overflowing UGX entry or accepts a fraction", () => {
  expect(registerAmount(Number.MAX_SAFE_INTEGER, "0")).toBe(Number.MAX_SAFE_INTEGER);
  expect(registerAmount(1200, ".5")).toBe(1200);
  expect(registerAmount(0, "0")).toBe(0);
});
