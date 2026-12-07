import { validDocumentLogo } from "../commerce/customer-document";

export const STORE_ACCENTS = {
  kan: { label: "Kan teal", background: "bg-kan-soft", border: "border-kan" },
  blue: { label: "Sky blue", background: "bg-sky-50", border: "border-sky-700" },
  amber: { label: "Warm amber", background: "bg-amber-50", border: "border-amber-700" },
} as const;

export type StoreAccent = keyof typeof STORE_ACCENTS;
export type StoreBranding = {
  brand_name: string;
  description: string;
  logo: string;
  accent: StoreAccent;
  custom_slug: string | null;
};
export const DEFAULT_STORE_BRANDING: StoreBranding = {
  brand_name: "", description: "", logo: "", accent: "kan", custom_slug: null,
};

export function isStoreAccent(value: unknown): value is StoreAccent {
  return typeof value === "string" && Object.hasOwn(STORE_ACCENTS, value);
}

export function validCustomStoreSlug(value: string) {
  return value.length >= 3 && value.length <= 36 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    !["track", "demo-duuka", "admin", "setup", "support", "api", "kan"].includes(value);
}

function publicText(value: unknown, length: number, multiline = false) {
  if (typeof value !== "string" || value.length > length ||
      (multiline ? /[\x00-\x09\x0b-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(value)) {
    throw new Error("Check the shop name and description.");
  }
  return value.trim();
}

export function parseStoreBranding(value: unknown): StoreBranding {
  const { brand_name, description, logo, accent, custom_slug } = (value ?? {}) as Record<string, unknown>;
  if (typeof logo !== "string" || !validDocumentLogo(logo)) throw new Error("Choose a small PNG, JPEG or WebP logo.");
  if (!isStoreAccent(accent)) throw new Error("Choose a storefront accent.");
  if (custom_slug !== null && (typeof custom_slug !== "string" || !validCustomStoreSlug(custom_slug))) {
    throw new Error("Use 3–36 lowercase letters, numbers and single hyphens for the shop link.");
  }
  return { brand_name: publicText(brand_name, 80), description: publicText(description, 300, true), logo, accent, custom_slug };
}
