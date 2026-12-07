export const MAX_REVIEW_LENGTH = 500;

export function validReviewOrderId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{32}$/.test(value);
}

export function validReviewProof(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function hasContactDetails(comment: string) {
  const normalized = comment.normalize("NFKC");
  return /[@]|\b(?:https?:\/\/|www\.|mailto:|tel:)/i.test(normalized) ||
    /\d(?:[\s().+\-]*\d){6}/.test(normalized) || /\b[a-f0-9]{32}\b/i.test(normalized);
}

export function parseFeedback(input: unknown) {
  const { rating, comment, publicConsent } = (input ?? {}) as Record<string, unknown>;
  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new Error("Choose a rating from 1 to 5.");
  }
  if (typeof comment !== "string" || comment.length > MAX_REVIEW_LENGTH || /[\x00-\x09\x0b-\x1f\x7f]/.test(comment)) {
    throw new Error("Use up to 500 characters of plain text.");
  }
  if (typeof publicConsent !== "boolean") throw new Error("Choose whether your feedback can be published.");
  if (publicConsent && hasContactDetails(comment)) {
    throw new Error("Remove phone numbers, email addresses and links before offering a public review.");
  }
  return { rating, comment: comment.trim(), publicConsent };
}
