import { describe, expect, it } from "vitest";
import { hasContactDetails, parseFeedback } from "../src/lib/store/reviews";
import { buyerReviewHash, buyerReviewProof, matchesBuyerReview } from "../src/lib/platform/review-key";

describe("verified store feedback", () => {
  it("keeps approval consent explicit and validates ratings and plain text", () => {
    expect(parseFeedback({ rating: 5, comment: " Good service. ", publicConsent: false }))
      .toEqual({ rating: 5, comment: "Good service.", publicConsent: false });
    for (const rating of [0, 5.5, 6, "5"]) {
      expect(() => parseFeedback({ rating, comment: "", publicConsent: false })).toThrow();
    }
    expect(() => parseFeedback({ rating: 5, comment: "x".repeat(501), publicConsent: true })).toThrow();
    expect(() => parseFeedback({ rating: 5, comment: "Great", publicConsent: "true" })).toThrow();
  });

  it("blocks recognizable contact details and order references in public text", () => {
    for (const comment of ["Call +256 (791) 149 592", "hi@example.invalid", "https://shop.invalid", "Order 6412a77531cf63027d4472aa41b47192"]) {
      expect(hasContactDetails(comment)).toBe(true);
      expect(() => parseFeedback({ rating: 5, comment, publicConsent: true })).toThrow();
    }
    expect(hasContactDetails("Arrived in 30 minutes.")).toBe(false);
  });

  it("binds the proof to both the private checkout key and order", () => {
    const key = "04ae99c4-b09b-41a6-a2cb-4ada2696ed3b";
    const proof = buyerReviewProof("order-a", key);
    const saved = buyerReviewHash(proof);
    expect(matchesBuyerReview(proof, saved)).toBe(true);
    expect(matchesBuyerReview(buyerReviewProof("order-b", key), saved)).toBe(false);
    expect(matchesBuyerReview(buyerReviewProof("order-a", "another-key"), saved)).toBe(false);
    expect(matchesBuyerReview(saved, saved)).toBe(false);
    expect(matchesBuyerReview(proof, null)).toBe(false);
  });
});
